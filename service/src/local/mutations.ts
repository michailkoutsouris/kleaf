// The mutation boundary on a business file. SQLite has one writer at a time
// (the transaction wrapper's mutex), so idempotency receipts and
// version-conditional writes are what keep a mutation exactly-once.
import { and, eq, sql } from "drizzle-orm";

import { canonicalRequestHash } from "../lib/request-hash";
import { RpcError } from "../lib/rpc-error";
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

/**
 * A mutation boundary: the receipt lookup, the domain writes and the receipt
 * share one write transaction on the business file, so a failure leaves
 * nothing. The receipt is kept under the RPC's name and the call's
 * clientMutationId (dispatch refuses a write without one), keyed to a hash of
 * its arguments: the same call again returns the first result, the same id
 * with other arguments is refused. With one writer at a time no other call
 * runs between the lookup and the insert.
 */
export async function runMutation<T>(
  { pool, args }: MutationCtx,
  mutate: (context: LocalMutationExecutionContext) => Promise<MutationResult<T>>,
): Promise<T> {
  const operationName = pool.operation ?? "";
  const clientMutationId = String(args.clientMutationId ?? "").trim();
  const requestHash = await canonicalRequestHash(args);

  return pool.transaction(async (tx) => {
    const [receipt] = await tx
      .select({ requestHash: mutationReceipts.requestHash, result: mutationReceipts.result })
      .from(mutationReceipts)
      .where(and(eq(mutationReceipts.operationName, operationName), eq(mutationReceipts.clientMutationId, clientMutationId)))
      .limit(1);
    if (receipt) {
      if (receipt.requestHash !== requestHash) {
        throw new RpcError({
          status: 409,
          code: "IDEMPOTENCY_KEY_REUSED",
          message: "This mutation ID was already used with different arguments.",
        });
      }
      return receipt.result as T;
    }

    const outcome = await mutate({ tx, expectedVersion: args.expectedVersion ?? undefined });
    await tx.insert(mutationReceipts).values({
      operationName,
      clientMutationId,
      requestHash,
      result: outcome.result ?? null,
      completedAt: Date.now(),
    });
    return outcome.result;
  });
}
