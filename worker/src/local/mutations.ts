// The mutation boundary on a business file. SQLite has one writer at a time
// (the transaction wrapper's mutex), so there are no serializable retries,
// advisory locks or row locks: idempotency receipts and version-conditional
// writes are what keep a mutation exactly-once.
import { and, eq, sql, type SQLWrapper } from "drizzle-orm";

import { requireExpectedVersion, sortMutationLocks, type MutationLock } from "../lib/mutation-races";
import { canonicalRequestHash } from "../lib/request-hash";
import { RpcError } from "../lib/rpc-error";
import { normalizeReceiptIdentity, receiptReplay, type MutationReceiptClaim } from "../lib/sync";
import type { LocalDb, LocalPool } from "./database";
import { mutationReceipts } from "./schema";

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

export type LocalMutationExecutionContext = {
  tx: LocalDb;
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

export type OrgMutationArgs = CommonMutationArgs & { organizationId: string; pool: LocalPool };

export function validatePolicy(args: CommonMutationArgs) {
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

/** Version derived inside the UPDATE, never from a stale read. */
export function atomicVersionIncrement(column: SQLWrapper) {
  return sql<number>`max(coalesce(${column}, 0), 1) + 1`;
}

/** Kept so handlers run unchanged: with a single writer there is nothing to lock. */
export async function lockMutationResources(_tx: LocalDb, locks: readonly MutationLock[]) {
  return sortMutationLocks(locks);
}

async function claimMutationReceipt<T>(
  tx: LocalDb,
  args: {
    organizationId: string;
    operationName: string;
    clientMutationId: string;
    requestHash: string;
    deviceId?: string | null;
  },
): Promise<MutationReceiptClaim<T>> {
  const { operation, mutationId } = normalizeReceiptIdentity(args.operationName, args.clientMutationId);
  const now = Date.now();
  const inserted = await tx
    .insert(mutationReceipts)
    .values({
      organizationId: args.organizationId,
      operationName: operation,
      clientMutationId: mutationId,
      requestHash: args.requestHash,
      status: "claimed",
      claimedAt: now,
      appliedAt: now,
      deviceId: args.deviceId || undefined,
    })
    .onConflictDoNothing()
    .returning({ id: mutationReceipts.id });
  if (inserted[0]) return { kind: "claimed", receiptId: inserted[0].id };

  const [existing] = await tx
    .select({
      requestHash: mutationReceipts.requestHash,
      status: mutationReceipts.status,
      result: mutationReceipts.result,
    })
    .from(mutationReceipts)
    .where(
      and(
        eq(mutationReceipts.organizationId, args.organizationId),
        eq(mutationReceipts.operationName, operation),
        eq(mutationReceipts.clientMutationId, mutationId),
      ),
    )
    .limit(1);
  if (!existing) {
    throw new RpcError({
      status: 503,
      code: "RECEIPT_CLAIM_FAILED",
      message: "The mutation receipt could not be claimed.",
      retryable: true,
    });
  }
  return receiptReplay<T>(existing, args.requestHash);
}

/**
 * Fail-closed organization mutation boundary: receipt claim, domain writes and
 * receipt completion share one write transaction on the business file.
 */
export async function runOrgMutation<T>(
  args: OrgMutationArgs,
  mutate: (context: LocalMutationExecutionContext) => Promise<MutationResult<T>>,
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

  const result = await args.pool.transaction(async (tx) => {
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
    const completedAt = Date.now();
    const completed = await tx
      .update(mutationReceipts)
      .set({
        status: "completed",
        result: outcome.result ?? null,
        touchedSyncIds: outcome.touchedSyncIds ?? [],
        entityKinds: outcome.entityKinds ?? [],
        completedAt,
        appliedAt: completedAt,
      })
      .where(and(eq(mutationReceipts.id, claim.receiptId), eq(mutationReceipts.status, "claimed")))
      .returning({ id: mutationReceipts.id });
    if (!completed[0]) {
      throw new RpcError({
        status: 409,
        code: "RECEIPT_STATE_CONFLICT",
        message: "The mutation receipt is no longer claimable.",
        retryable: true,
      });
    }
    await args.faultInjector?.("after_receipt_completion");
    return outcome.result;
  });
  await args.faultInjector?.("after_commit");
  return result;
}
