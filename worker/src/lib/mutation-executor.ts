import type { Pool, PoolClient } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";

import { withTxDb, type Db } from "../db/client";
import {
  claimMutationReceipt,
  claimUserMutationReceipt,
  completeMutationReceipt,
  completeUserMutationReceipt,
} from "./sync";
import {
  requireExpectedVersion,
  withSerializableRetry,
} from "./mutation-races";
import { canonicalRequestHash } from "./request-hash";
import { RpcError } from "./rpc-error";

export type MutationIsolation = "read-committed" | "serializable";
export type MutationVersionPolicy = "not-applicable" | "optional" | "required";

export type ExternalEffectDeclaration = {
  kind: string;
  delivery: "transactional-outbox";
};

export type MutationPolicy = {
  isolation: MutationIsolation;
  versionPolicy: MutationVersionPolicy;
  externalEffects: "none" | readonly ExternalEffectDeclaration[];
};

export type MutationResult<T> = {
  result: T;
  touchedSyncIds?: string[];
  entityKinds?: string[];
};

export type MutationExecutionContext = {
  tx: Db;
  operationName: string;
  clientMutationId: string;
  requestHash: string;
  expectedVersion?: number;
  policy: MutationPolicy;
};

export type MutationFaultCheckpoint =
  | "after_receipt_claim"
  | "after_domain_writes"
  | "after_receipt_completion"
  | "after_commit";

export type MutationFaultInjector = (
  checkpoint: MutationFaultCheckpoint,
) => void | Promise<void>;

type CommonMutationArgs = {
  pool: Pool;
  operationName: string;
  clientMutationId: string;
  request: unknown;
  expectedVersion?: number | null;
  deviceId?: string | null;
  actorUserId?: string | null;
  policy: MutationPolicy;
  /** Test-only fault hook. Throwing before `after_commit` rolls back the tx. */
  faultInjector?: MutationFaultInjector;
};

export type OrgMutationArgs = CommonMutationArgs & { organizationId: string };
type UserMutationArgs = CommonMutationArgs & { userId: string };

export type RawMutationExecutionContext = Omit<
  MutationExecutionContext,
  "tx"
> & { client: PoolClient };

export function validatePolicy(args: Omit<CommonMutationArgs, "pool">) {
  const operationName = args.operationName.trim();
  const clientMutationId = args.clientMutationId.trim();
  if (!operationName || !clientMutationId) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_IDENTITY_REQUIRED",
      message: "operationName and clientMutationId are required.",
    });
  }

  if (
    args.policy.isolation !== "read-committed" &&
    args.policy.isolation !== "serializable"
  ) {
    throw new RpcError({
      status: 500,
      code: "INVALID_MUTATION_POLICY",
      message: "Every mutation must declare a supported isolation policy.",
    });
  }
  if (
    args.policy.versionPolicy !== "required" &&
    args.policy.versionPolicy !== "optional" &&
    args.policy.versionPolicy !== "not-applicable"
  ) {
    throw new RpcError({
      status: 500,
      code: "INVALID_MUTATION_POLICY",
      message: "Every mutation must declare a version policy.",
    });
  }

  if (args.policy.versionPolicy === "required") {
    requireExpectedVersion(args.expectedVersion);
  } else if (
    args.policy.versionPolicy === "optional" &&
    args.expectedVersion != null
  ) {
    requireExpectedVersion(args.expectedVersion);
  } else if (
    args.policy.versionPolicy === "not-applicable" &&
    args.expectedVersion != null
  ) {
    throw new RpcError({
      status: 400,
      code: "UNEXPECTED_VERSION_PRECONDITION",
      message: "This operation does not accept expectedVersion.",
    });
  }

  if (args.policy.externalEffects !== "none") {
    if (
      !Array.isArray(args.policy.externalEffects) ||
      args.policy.externalEffects.length === 0
    ) {
      throw new RpcError({
        status: 500,
        code: "INVALID_MUTATION_POLICY",
        message: "External-effect mutations must declare at least one outbox effect.",
      });
    }
    const effects = args.policy.externalEffects as readonly ExternalEffectDeclaration[];
    for (const effect of effects) {
      if (!effect.kind.trim() || effect.delivery !== "transactional-outbox") {
        throw new RpcError({
          status: 500,
          code: "INVALID_MUTATION_POLICY",
          message: "External effects must use the transactional outbox.",
        });
      }
    }
  }

  return { operationName, clientMutationId };
}

async function runTransaction<T>(
  pool: Pool,
  isolation: MutationIsolation,
  work: (tx: Db) => Promise<T>,
) {
  const attempt = () => withTxDb(pool, async (tx) => {
    if (isolation === "serializable") {
      await tx.execute(sql`set transaction isolation level serializable`);
    }
    return work(tx);
  });

  if (isolation === "serializable") {
    return withSerializableRetry({ run: attempt });
  }
  return attempt();
}

async function runRawTransaction<T>(
  pool: Pool,
  isolation: MutationIsolation,
  work: (client: PoolClient) => Promise<T>,
) {
  const attempt = async () => {
    const client = await pool.connect();
    try {
      await client.query(
        isolation === "serializable"
          ? "BEGIN ISOLATION LEVEL SERIALIZABLE"
          : "BEGIN",
      );
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };
  return isolation === "serializable"
    ? withSerializableRetry({ run: attempt })
    : attempt();
}

async function setMutationFeedContext(
  tx: Db,
  args: { actorUserId?: string | null; clientMutationId: string },
) {
  await tx.execute(
    sql`select set_config('korvin.actor_user_id', ${args.actorUserId ?? ""}, true)`,
  );
  await tx.execute(
    sql`select set_config('korvin.client_mutation_id', ${args.clientMutationId}, true)`,
  );
}

/**
 * Fail-closed organization mutation boundary. Claim, domain writes, feed
 * trigger writes, and receipt completion all share one interactive Neon
 * WebSocket transaction; one-shot reads elsewhere remain on Neon HTTP.
 */
export async function runOrgMutation<T>(
  args: OrgMutationArgs,
  mutate: (context: MutationExecutionContext) => Promise<MutationResult<T>>,
): Promise<T> {
  if (!args.organizationId.trim()) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_SCOPE_REQUIRED",
      message: "organizationId is required.",
    });
  }
  const identity = validatePolicy(args);
  const requestHash = await canonicalRequestHash(args.request);

  const result = await runTransaction(args.pool, args.policy.isolation, async (tx) => {
    await setMutationFeedContext(tx, {
      actorUserId: args.actorUserId,
      clientMutationId: identity.clientMutationId,
    });
    const claim = await claimMutationReceipt<T>(tx, {
      organizationId: args.organizationId,
      operationName: identity.operationName,
      clientMutationId: identity.clientMutationId,
      requestHash,
      deviceId: args.deviceId,
    });
    if (claim.kind === "replay") return claim.result;
    await args.faultInjector?.("after_receipt_claim");

    const outcome = await mutate({
      tx,
      operationName: identity.operationName,
      clientMutationId: identity.clientMutationId,
      requestHash,
      expectedVersion: args.expectedVersion ?? undefined,
      policy: args.policy,
    });
    await args.faultInjector?.("after_domain_writes");
    await completeMutationReceipt(tx, {
      receiptId: claim.receiptId,
      result: outcome.result,
      touchedSyncIds: outcome.touchedSyncIds,
      entityKinds: outcome.entityKinds,
    });
    await args.faultInjector?.("after_receipt_completion");
    return outcome.result;
  });
  await args.faultInjector?.("after_commit");
  return result;
}

/**
 * Raw PoolClient form of the organization executor for fixed allow-list bulk
 * SQL (imports, guarded cascades, org wipes). It preserves the same receipt,
 * feed-context, retry, and fault boundaries without opening a nested tx.
 */
export async function runOrgRawMutation<T>(
  args: OrgMutationArgs,
  mutate: (
    context: RawMutationExecutionContext,
  ) => Promise<MutationResult<T>>,
): Promise<T> {
  if (!args.organizationId.trim()) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_SCOPE_REQUIRED",
      message: "organizationId is required.",
    });
  }
  const identity = validatePolicy(args);
  const requestHash = await canonicalRequestHash(args.request);
  const result = await runRawTransaction(
    args.pool,
    args.policy.isolation,
    async (client) => {
      await client.query(
        "SELECT set_config('korvin.actor_user_id', $1, true)",
        [args.actorUserId ?? ""],
      );
      await client.query(
        "SELECT set_config('korvin.client_mutation_id', $1, true)",
        [identity.clientMutationId],
      );
      const now = Date.now();
      const receiptId = crypto.randomUUID();
      const inserted = await client.query(
        `INSERT INTO mutation_receipts
          (id, organization_id, operation_name, client_mutation_id,
           request_hash, status, claimed_at, applied_at, device_id)
         VALUES ($1, $2, $3, $4, $5, 'claimed', $6, $6, $7)
         ON CONFLICT (organization_id, operation_name, client_mutation_id)
         DO NOTHING RETURNING id`,
        [
          receiptId,
          args.organizationId,
          identity.operationName,
          identity.clientMutationId,
          requestHash,
          now,
          args.deviceId ?? null,
        ],
      );
      if (inserted.rowCount === 0) {
        const existing = await client.query(
          `SELECT request_hash, status, result
             FROM mutation_receipts
            WHERE organization_id = $1 AND operation_name = $2
              AND client_mutation_id = $3
            LIMIT 1`,
          [
            args.organizationId,
            identity.operationName,
            identity.clientMutationId,
          ],
        );
        const row = existing.rows[0] as
          | { request_hash?: string | null; status?: string; result?: T }
          | undefined;
        if (!row) {
          throw new RpcError({
            status: 503,
            code: "RECEIPT_CLAIM_FAILED",
            message: "The mutation receipt could not be claimed.",
            retryable: true,
          });
        }
        if (row.request_hash !== requestHash) {
          throw new RpcError({
            status: 409,
            code: "IDEMPOTENCY_KEY_REUSED",
            message: "This mutation ID was already used with different arguments.",
            retryable: false,
          });
        }
        if (row.status !== "completed") {
          throw new RpcError({
            status: 409,
            code: "MUTATION_IN_PROGRESS",
            message: "The same mutation is already in progress.",
            retryable: true,
          });
        }
        return row.result as T;
      }

      await args.faultInjector?.("after_receipt_claim");
      const outcome = await mutate({
        client,
        operationName: identity.operationName,
        clientMutationId: identity.clientMutationId,
        requestHash,
        expectedVersion: args.expectedVersion ?? undefined,
        policy: args.policy,
      });
      await args.faultInjector?.("after_domain_writes");
      const completedAt = Date.now();
      const completed = await client.query(
        `UPDATE mutation_receipts
            SET status = 'completed', result = $1::jsonb,
                touched_sync_ids = $2::jsonb, entity_kinds = $3::jsonb,
                completed_at = $4, applied_at = $4
          WHERE id = $5 AND status = 'claimed'
          RETURNING id`,
        [
          JSON.stringify(outcome.result ?? null),
          JSON.stringify(outcome.touchedSyncIds ?? []),
          JSON.stringify(outcome.entityKinds ?? []),
          completedAt,
          receiptId,
        ],
      );
      if (completed.rowCount !== 1) {
        throw new RpcError({
          status: 409,
          code: "RECEIPT_STATE_CONFLICT",
          message: "The mutation receipt is no longer claimable.",
          retryable: true,
        });
      }
      await args.faultInjector?.("after_receipt_completion");
      return outcome.result;
    },
  );
  await args.faultInjector?.("after_commit");
  return result;
}

/** User-scoped equivalent of runOrgMutation for preferences and user events. */
export async function runUserMutation<T>(
  args: UserMutationArgs,
  mutate: (context: MutationExecutionContext) => Promise<MutationResult<T>>,
): Promise<T> {
  if (!args.userId.trim()) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_SCOPE_REQUIRED",
      message: "userId is required.",
    });
  }
  const identity = validatePolicy(args);
  const requestHash = await canonicalRequestHash(args.request);

  const result = await runTransaction(args.pool, args.policy.isolation, async (tx) => {
    await setMutationFeedContext(tx, {
      actorUserId: args.actorUserId ?? args.userId,
      clientMutationId: identity.clientMutationId,
    });
    const claim = await claimUserMutationReceipt<T>(tx, {
      userId: args.userId,
      operationName: identity.operationName,
      clientMutationId: identity.clientMutationId,
      requestHash,
      deviceId: args.deviceId,
    });
    if (claim.kind === "replay") return claim.result;
    await args.faultInjector?.("after_receipt_claim");

    const outcome = await mutate({
      tx,
      operationName: identity.operationName,
      clientMutationId: identity.clientMutationId,
      requestHash,
      expectedVersion: args.expectedVersion ?? undefined,
      policy: args.policy,
    });
    await args.faultInjector?.("after_domain_writes");
    await completeUserMutationReceipt(tx, {
      receiptId: claim.receiptId,
      result: outcome.result,
    });
    await args.faultInjector?.("after_receipt_completion");
    return outcome.result;
  });
  await args.faultInjector?.("after_commit");
  return result;
}
