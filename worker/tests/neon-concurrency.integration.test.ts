import { Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  runOrgMutation,
  runOrgRawMutation,
} from "../src/lib/mutation-executor";
import { lockMutationResources } from "../src/lib/mutation-races";
import { RpcError } from "../src/lib/rpc-error";

const connectionString = process.env.NEON_TEST_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
const pool = connectionString ? new Pool({ connectionString }) : null;
const organizationId = `test-realtime-${crypto.randomUUID()}`;
const secondOrganizationId = `test-realtime-${crypto.randomUUID()}`;
const testSchema = `codex_concurrency_${crypto.randomUUID().replaceAll("-", "")}`;
const qualifiedCounter = `"${testSchema}"."counter"`;
const qualifiedVersioned = `"${testSchema}"."versioned_records"`;
const organizationIds = [organizationId, secondOrganizationId];

beforeAll(async () => {
  if (!pool) return;
  await pool.query(`CREATE SCHEMA "${testSchema}"`);
  await pool.query(
    `CREATE TABLE ${qualifiedCounter} (
      id text PRIMARY KEY,
      value integer NOT NULL
    )`,
  );
  await pool.query(
    `CREATE TABLE ${qualifiedVersioned} (
      organization_id text NOT NULL,
      public_id text NOT NULL,
      version integer NOT NULL DEFAULT 1,
      deleted_at bigint,
      value text NOT NULL,
      PRIMARY KEY (organization_id, public_id)
    )`,
  );
  await pool.query(
    `INSERT INTO ${qualifiedCounter} (id, value) VALUES ('shared', 0)`,
  );
});

afterAll(async () => {
  if (!pool) return;
  try {
    await pool.query(
      "DELETE FROM mutation_receipts WHERE organization_id = ANY($1::text[])",
      [organizationIds],
    );
    await pool.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
  } finally {
    await pool.end();
  }
});

integration("isolated Neon mutation concurrency", () => {
  it("executes concurrent requests with one mutation ID exactly once", async () => {
    const clientMutationId = crypto.randomUUID();
    let executions = 0;
    const mutate = () =>
      runOrgRawMutation(
        {
          pool: pool!,
          organizationId,
          operationName: "test.concurrentReplay",
          clientMutationId,
          request: { value: 1 },
          policy: {
            isolation: "serializable",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async ({ client }) => {
          executions += 1;
          await client.query("SELECT pg_sleep(0.05)");
          return { result: { applied: true } };
        },
      );

    const [left, right] = await Promise.all([mutate(), mutate()]);
    expect(left).toEqual({ applied: true });
    expect(right).toEqual({ applied: true });
    expect(executions).toBe(1);
  });

  it("rejects one mutation ID reused with different arguments", async () => {
    const clientMutationId = crypto.randomUUID();
    const run = (value: number) =>
      runOrgRawMutation(
        {
          pool: pool!,
          organizationId,
          operationName: "test.mismatchedReplay",
          clientMutationId,
          request: { value },
          policy: {
            isolation: "serializable",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async () => ({ result: { value } }),
      );

    await expect(run(1)).resolves.toEqual({ value: 1 });
    await expect(run(2)).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
  });

  it("isolates the same operation and mutation ID across organizations", async () => {
    const clientMutationId = crypto.randomUUID();
    let executions = 0;
    const run = (scopeId: string) =>
      runOrgRawMutation(
        {
          pool: pool!,
          organizationId: scopeId,
          operationName: "test.crossOrganizationReplay",
          clientMutationId,
          request: { value: 1 },
          policy: {
            isolation: "serializable",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async () => {
          executions += 1;
          return { result: { organizationId: scopeId } };
        },
      );

    const [first, second] = await Promise.all([
      run(organizationId),
      run(secondOrganizationId),
    ]);
    expect(first).toEqual({ organizationId });
    expect(second).toEqual({ organizationId: secondOrganizationId });
    expect(executions).toBe(2);

    const receipts = await pool!.query(
      `SELECT organization_id
         FROM mutation_receipts
        WHERE organization_id = ANY($1::text[])
          AND operation_name = $2 AND client_mutation_id = $3
        ORDER BY organization_id`,
      [organizationIds, "test.crossOrganizationReplay", clientMutationId],
    );
    expect(receipts.rows.map((row) => row.organization_id)).toEqual(
      [...organizationIds].sort(),
    );
  });

  it("retries a serializable counter increment after predicate contention", async () => {
    await pool!.query(`UPDATE ${qualifiedCounter} SET value = 0 WHERE id = 'shared'`);
    let executions = 0;
    let initialReaders = 0;
    let releaseInitialReaders!: () => void;
    const bothInitialReaders = new Promise<void>((resolve) => {
      releaseInitialReaders = resolve;
    });
    const increment = (label: string) =>
      runOrgRawMutation(
        {
          pool: pool!,
          organizationId,
          operationName: "test.serializableCounter",
          clientMutationId: crypto.randomUUID(),
          request: { label },
          policy: {
            isolation: "serializable",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async ({ client }) => {
          executions += 1;
          const current = await client.query(
            `SELECT value FROM ${qualifiedCounter} WHERE id = 'shared'`,
          );
          const value = Number(current.rows[0]?.value ?? 0);
          if (value === 0) {
            initialReaders += 1;
            if (initialReaders === 2) releaseInitialReaders();
            await bothInitialReaders;
          }
          await client.query(
            `UPDATE ${qualifiedCounter} SET value = $1 WHERE id = 'shared'`,
            [value + 1],
          );
          return { result: { value: value + 1 } };
        },
      );

    await Promise.all([increment("left"), increment("right")]);
    const final = await pool!.query(
      `SELECT value FROM ${qualifiedCounter} WHERE id = 'shared'`,
    );
    expect(Number(final.rows[0]?.value)).toBe(2);
    expect(executions).toBeGreaterThan(2);
  });

  it("acquires reversed resource requests in one deterministic lock order", async () => {
    const invoke = (requested: Array<{ table: string; publicId: string }>) =>
      runOrgMutation(
        {
          pool: pool!,
          organizationId,
          operationName: "test.deterministicLocks",
          clientMutationId: crypto.randomUUID(),
          request: { requested },
          policy: {
            isolation: "serializable",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async ({ tx }) => {
          const ordered = await lockMutationResources(tx, requested);
          await tx.execute(sql`select pg_sleep(0.03)`);
          return { result: ordered };
        },
      );
    const ascending = [
      { table: "inventory_items", publicId: "ITM-AAAAAAAA" },
      { table: "inventory_items", publicId: "ITM-BBBBBBBB" },
    ];
    const [first, second] = await Promise.all([
      invoke(ascending),
      invoke([...ascending].reverse()),
    ]);
    expect(first).toEqual(ascending);
    expect(second).toEqual(ascending);
  });

  it("allows one edit/delete winner and makes tombstones dominate stale edits", async () => {
    const publicId = `ROW-${crypto.randomUUID()}`;
    await pool!.query(
      `INSERT INTO ${qualifiedVersioned}
        (organization_id, public_id, version, deleted_at, value)
       VALUES ($1, $2, 1, NULL, 'initial')`,
      [organizationId, publicId],
    );

    const mutate = (kind: "edit" | "delete", expectedVersion: number) =>
      runOrgRawMutation(
        {
          pool: pool!,
          organizationId,
          operationName: `test.versioned.${kind}`,
          clientMutationId: crypto.randomUUID(),
          request: { publicId, kind, expectedVersion },
          expectedVersion,
          policy: {
            isolation: "read-committed",
            versionPolicy: "required",
            externalEffects: "none",
          },
        },
        async ({ client }) => {
          const updated = kind === "edit"
            ? await client.query(
                `UPDATE ${qualifiedVersioned}
                    SET value = 'edited', version = version + 1
                  WHERE organization_id = $1 AND public_id = $2
                    AND version = $3 AND deleted_at IS NULL
                  RETURNING version, deleted_at, value`,
                [organizationId, publicId, expectedVersion],
              )
            : await client.query(
                `UPDATE ${qualifiedVersioned}
                    SET deleted_at = $4, version = version + 1
                  WHERE organization_id = $1 AND public_id = $2
                    AND version = $3 AND deleted_at IS NULL
                  RETURNING version, deleted_at, value`,
                [organizationId, publicId, expectedVersion, Date.now()],
              );
          if (updated.rowCount === 1) {
            return { result: updated.rows[0] };
          }
          const current = await client.query(
            `SELECT version, deleted_at, value
               FROM ${qualifiedVersioned}
              WHERE organization_id = $1 AND public_id = $2`,
            [organizationId, publicId],
          );
          const row = current.rows[0] ?? null;
          throw new RpcError({
            status: 409,
            code: "VERSION_CONFLICT",
            message: row?.deleted_at
              ? "The record was deleted by another change."
              : "The record changed since it was loaded.",
            details: {
              expectedVersion,
              currentVersion: row?.version ?? null,
              tombstone: Boolean(row?.deleted_at),
            },
          });
        },
      );

    const contenders = await Promise.allSettled([
      mutate("edit", 1),
      mutate("delete", 1),
    ]);
    expect(contenders.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = contenders.find((result) => result.status === "rejected");
    expect(rejected && rejected.status === "rejected" ? rejected.reason : null)
      .toMatchObject({ status: 409, code: "VERSION_CONFLICT" });

    let current = (
      await pool!.query(
        `SELECT version, deleted_at, value
           FROM ${qualifiedVersioned}
          WHERE organization_id = $1 AND public_id = $2`,
        [organizationId, publicId],
      )
    ).rows[0];
    expect(Number(current.version)).toBe(2);
    if (current.deleted_at == null) {
      await expect(mutate("delete", 2)).resolves.toMatchObject({ version: 3 });
      current = (
        await pool!.query(
          `SELECT version, deleted_at, value
             FROM ${qualifiedVersioned}
            WHERE organization_id = $1 AND public_id = $2`,
          [organizationId, publicId],
        )
      ).rows[0];
    }
    await expect(mutate("edit", Number(current.version))).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      details: { tombstone: true },
    });
  });

  it("rolls back a claimed receipt when the domain work fails", async () => {
    const clientMutationId = crypto.randomUUID();
    await expect(
      runOrgRawMutation(
        {
          pool: pool!,
          organizationId,
          operationName: "test.rollback",
          clientMutationId,
          request: {},
          policy: {
            isolation: "read-committed",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async () => {
          throw new Error("domain failure");
        },
      ),
    ).rejects.toThrow("domain failure");

    const receipt = await pool!.query(
      `SELECT id FROM mutation_receipts
        WHERE organization_id = $1 AND operation_name = $2
          AND client_mutation_id = $3`,
      [organizationId, "test.rollback", clientMutationId],
    );
    expect(receipt.rows).toHaveLength(0);
  });
});
