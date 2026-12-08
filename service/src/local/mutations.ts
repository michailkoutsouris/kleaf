// The mutation boundary on a business file. SQLite has one writer at a time
// (the transaction wrapper's mutex), so there are no serializable retries,
// advisory locks or row locks: idempotency receipts and version-conditional
// writes are what keep a mutation exactly-once.
import { and, eq, sql } from "drizzle-orm";

import { canonicalRequestHash } from "../lib/request-hash";
import { RpcError } from "../lib/rpc-error";
import { receiptReplay, type MutationReceiptClaim } from "../lib/sync";
import type { LocalDb, LocalPool } from "./database";
import { mutationReceipts } from "./schema";

export type MutationResult<T> = { result: T };

export type LocalMutationExecutionContext = {
  tx: LocalDb;
  /** The version the caller last read, when it sent one: a versioned write refuses any other. */
  expectedVersion?: number;
};

/** What a write handler hands the mutation boundary: its write pool and its arguments. */
export type MutationCtx = { pool: LocalPool; args: Record<string, any> };

/**
 * The one version bump, for Drizzle `.set()` and hand-written UPDATEs alike:
 * derived inside the UPDATE from the row's own column, never from a stale read.
 */
export const NEXT_VERSION = sql<number>`"version" + 1`;

async function claimMutationReceipt<T>(
  tx: LocalDb,
  { operation, mutationId, requestHash }: { operation: string; mutationId: string; requestHash: string },
): Promise<MutationReceiptClaim<T>> {
  const now = Date.now();
  const inserted = await tx
    .insert(mutationReceipts)
    .values({
      operationName: operation,
      clientMutationId: mutationId,
      requestHash,
      status: "claimed",
      claimedAt: now,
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
    });
  }
  return receiptReplay<T>(existing, requestHash);
}

/**
 * A mutation boundary: receipt claim, domain writes and receipt completion
 * share one write transaction on the business file, so a failure leaves
 * nothing. The receipt is kept under the RPC's name and the call's
 * clientMutationId (dispatch refuses a write without one), keyed to a hash
 * of its arguments.
 */
export async function runMutation<T>(
  { pool, args }: MutationCtx,
  mutate: (context: LocalMutationExecutionContext) => Promise<MutationResult<T>>,
): Promise<T> {
  const operation = pool.operation ?? "";
  const mutationId = String(args.clientMutationId ?? "").trim();
  const requestHash = await canonicalRequestHash(args);

  return pool.transaction(async (tx) => {
    const claim = await claimMutationReceipt<T>(tx, { operation, mutationId, requestHash });
    if (claim.kind === "replay") return claim.result;

    const outcome = await mutate({ tx, expectedVersion: args.expectedVersion ?? undefined });
    const completedAt = Date.now();
    const completed = await tx
      .update(mutationReceipts)
      .set({
        status: "completed",
        result: outcome.result ?? null,
        completedAt,
      })
      .where(and(eq(mutationReceipts.id, claim.receiptId), eq(mutationReceipts.status, "claimed")))
      .returning({ id: mutationReceipts.id });
    if (!completed[0]) {
      throw new RpcError({
        status: 409,
        code: "RECEIPT_STATE_CONFLICT",
        message: "The mutation receipt is no longer claimable.",
      });
    }
    return outcome.result;
  });
}
