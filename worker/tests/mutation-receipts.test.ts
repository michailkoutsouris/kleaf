import { describe, expect, it } from "vitest";

import type { Db } from "../src/db/client";
import {
  runOrgMutation,
  runOrgRawMutation,
} from "../src/lib/mutation-executor";
import { RpcError } from "../src/lib/rpc-error";
import { claimMutationReceipt } from "../src/lib/sync";

function receiptDb(args: {
  insertedId?: string;
  existing?: {
    requestHash: string | null;
    status: string;
    result: unknown;
  };
  onSelect?: () => void;
}) {
  return {
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          returning: async () => args.insertedId ? [{ id: args.insertedId }] : [],
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            args.onSelect?.();
            return args.existing ? [args.existing] : [];
          },
        }),
      }),
    }),
  } as unknown as Db;
}

describe("transactional mutation receipts", () => {
  it("claims with insert-first semantics", async () => {
    let selected = false;
    const claim = await claimMutationReceipt(
      receiptDb({
        insertedId: "receipt-1",
        onSelect: () => {
          selected = true;
        },
      }),
      {
        organizationId: "org-1",
        operationName: "customers.update",
        clientMutationId: "cmid-1",
        requestHash: "hash-1",
      },
    );

    expect(claim).toEqual({ kind: "claimed", receiptId: "receipt-1" });
    expect(selected).toBe(false);
  });

  it("replays a completed concurrent winner", async () => {
    const claim = await claimMutationReceipt<{ id: string }>(
      receiptDb({
        existing: {
          requestHash: "hash-1",
          status: "completed",
          result: { id: "CUS-1" },
        },
      }),
      {
        organizationId: "org-1",
        operationName: "customers.update",
        clientMutationId: "cmid-1",
        requestHash: "hash-1",
      },
    );

    expect(claim).toEqual({ kind: "replay", result: { id: "CUS-1" } });
  });

  it("rejects reuse of a mutation ID with different arguments", async () => {
    try {
      await claimMutationReceipt(
        receiptDb({
          existing: {
            requestHash: "different-hash",
            status: "completed",
            result: { id: "CUS-1" },
          },
        }),
        {
          organizationId: "org-1",
          operationName: "customers.update",
          clientMutationId: "cmid-1",
          requestHash: "hash-1",
        },
      );
      throw new Error("expected idempotency error");
    } catch (error) {
      expect(error).toBeInstanceOf(RpcError);
      expect((error as RpcError).status).toBe(409);
      expect((error as RpcError).code).toBe("IDEMPOTENCY_KEY_REUSED");
    }
  });

  it("fails closed before opening a transaction when metadata is missing", async () => {
    await expect(
      runOrgMutation(
        {
          pool: null as never,
          organizationId: "org-1",
          operationName: "customers.update",
          clientMutationId: "",
          request: {},
          expectedVersion: 1,
          policy: {
            isolation: "read-committed",
            versionPolicy: "required",
            externalEffects: "none",
          },
        },
        async () => ({ result: null }),
      ),
    ).rejects.toMatchObject({ code: "MUTATION_IDENTITY_REQUIRED" });

    await expect(
      runOrgMutation(
        {
          pool: null as never,
          organizationId: "org-1",
          operationName: "customers.update",
          clientMutationId: "cmid-1",
          request: {},
          policy: {
            isolation: "read-committed",
            versionPolicy: "required",
            externalEffects: "none",
          },
        },
        async () => ({ result: null }),
      ),
    ).rejects.toMatchObject({ code: "PRECONDITION_REQUIRED", status: 428 });
  });

  it("keeps raw bulk writes and receipt completion in one transaction", async () => {
    const queries: string[] = [];
    const client = {
      query: async (query: string) => {
        queries.push(query.replace(/\s+/g, " ").trim());
        if (query.includes("INSERT INTO mutation_receipts")) {
          return { rowCount: 1, rows: [{ id: "receipt-raw" }] };
        }
        if (query.includes("UPDATE mutation_receipts")) {
          return { rowCount: 1, rows: [{ id: "receipt-raw" }] };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => undefined,
    };
    const pool = { connect: async () => client } as never;

    const result = await runOrgRawMutation(
      {
        pool,
        organizationId: "org-1",
        operationName: "organization.importApply",
        clientMutationId: "cmid-raw",
        request: { version: 2 },
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ client: transactionClient }) => {
        await transactionClient.query("DELETE FROM customers WHERE organization_id = $1", ["org-1"]);
        return { result: { success: true } };
      },
    );

    expect(result).toEqual({ success: true });
    expect(queries[0]).toBe("BEGIN ISOLATION LEVEL SERIALIZABLE");
    expect(queries.findIndex((query) => query.startsWith("DELETE FROM customers")))
      .toBeLessThan(
        queries.findIndex((query) => query.startsWith("UPDATE mutation_receipts")),
      );
    expect(queries.at(-1)).toBe("COMMIT");
  });

  it("rolls back raw bulk writes when a fault is injected before commit", async () => {
    const queries: string[] = [];
    const client = {
      query: async (query: string) => {
        queries.push(query.replace(/\s+/g, " ").trim());
        if (query.includes("INSERT INTO mutation_receipts")) {
          return { rowCount: 1, rows: [{ id: "receipt-raw" }] };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => undefined,
    };
    const pool = { connect: async () => client } as never;

    await expect(
      runOrgRawMutation(
        {
          pool,
          organizationId: "org-1",
          operationName: "organization.clearData",
          clientMutationId: "cmid-fault",
          request: {},
          faultInjector: (checkpoint) => {
            if (checkpoint === "after_domain_writes") {
              throw new Error("injected fault");
            }
          },
          policy: {
            isolation: "read-committed",
            versionPolicy: "not-applicable",
            externalEffects: "none",
          },
        },
        async () => ({ result: { success: true } }),
      ),
    ).rejects.toThrow("injected fault");
    expect(queries).toContain("ROLLBACK");
    expect(queries).not.toContain("COMMIT");
  });
});
