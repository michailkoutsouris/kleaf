// The mutation boundary on a business file: the SQLite counterpart of
// ../lib/mutation-executor.ts and the lock helpers in ../lib/mutation-races.ts.
// SQLite has one writer at a time (the transaction wrapper's mutex), so the
// Postgres serializable retries, advisory locks and row locks are dropped.
// Idempotency receipts and version-conditional writes stay.
import { and, eq, sql, type SQLWrapper } from "drizzle-orm";

import {
  validatePolicy,
  type MutationExecutionContext,
  type MutationResult,
  type OrgMutationArgs,
} from "../lib/mutation-executor";
import { sortMutationLocks, type MutationLock } from "../lib/mutation-races";
import { canonicalRequestHash } from "../lib/request-hash";
import { RpcError } from "../lib/rpc-error";
import { normalizeReceiptIdentity, receiptReplay, type MutationReceiptClaim } from "../lib/sync";
import type { LocalDb, LocalPool } from "./database";
import { mutationReceipts } from "./schema";

export type LocalMutationExecutionContext = Omit<MutationExecutionContext, "tx"> & { tx: LocalDb };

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
  args: Omit<OrgMutationArgs, "pool"> & { pool: LocalPool },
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
