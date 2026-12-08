// The mutation boundary on a business file. SQLite has one writer at a time
// (the transaction wrapper's mutex), so there are no serializable retries,
// advisory locks or row locks: idempotency receipts and version-conditional
// writes are what keep a mutation exactly-once.
import { and, eq, sql, type SQLWrapper } from "drizzle-orm";

import { requireExpectedVersion } from "../lib/mutation-races";
import { canonicalRequestHash } from "../lib/request-hash";
import { RpcError } from "../lib/rpc-error";
import { normalizeReceiptIdentity, receiptReplay, type MutationReceiptClaim } from "../lib/sync";
import type { LocalDb, LocalPool } from "./database";
import { mutationReceipts } from "./schema";

export type MutationVersionPolicy = "not-applicable" | "optional" | "required";

export type MutationResult<T> = { result: T };

export type LocalMutationExecutionContext = {
  tx: LocalDb;
  operationName: string;
  clientMutationId: string;
  requestHash: string;
  expectedVersion?: number;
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
  clientMutationId: string;
  request: unknown;
  expectedVersion?: number | null;
  versionPolicy: MutationVersionPolicy;
  /** Test-only fault hook. Throwing before `after_commit` rolls back the tx. */
  faultInjector?: MutationFaultInjector;
};

export type MutationArgs = CommonMutationArgs & { pool: LocalPool };

export function validatePolicy(args: CommonMutationArgs & { operationName: string }) {
  const operationName = args.operationName.trim();
  const clientMutationId = args.clientMutationId.trim();
  if (!operationName || !clientMutationId) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_IDENTITY_REQUIRED",
      message: "operationName and clientMutationId are required.",
    });
  }

  if (args.versionPolicy === "required") {
    requireExpectedVersion(args.expectedVersion);
  } else if (
    args.versionPolicy === "optional" &&
    args.expectedVersion != null
  ) {
    requireExpectedVersion(args.expectedVersion);
  } else if (
    args.versionPolicy === "not-applicable" &&
    args.expectedVersion != null
  ) {
    throw new RpcError({
      status: 400,
      code: "UNEXPECTED_VERSION_PRECONDITION",
      message: "This operation does not accept expectedVersion.",
    });
  }

  return { operationName, clientMutationId };
}

/** Version derived inside the UPDATE, never from a stale read. */
export function atomicVersionIncrement(column: SQLWrapper) {
  return sql<number>`max(coalesce(${column}, 0), 1) + 1`;
}

async function claimMutationReceipt<T>(
  tx: LocalDb,
  args: {
    operationName: string;
    clientMutationId: string;
    requestHash: string;
  },
): Promise<MutationReceiptClaim<T>> {
  const { operation, mutationId } = normalizeReceiptIdentity(args.operationName, args.clientMutationId);
  const now = Date.now();
  const inserted = await tx
    .insert(mutationReceipts)
    .values({
      operationName: operation,
      clientMutationId: mutationId,
      requestHash: args.requestHash,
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
  return receiptReplay<T>(existing, args.requestHash);
}

/**
 * A mutation boundary: receipt claim, domain writes and receipt completion
 * share one write transaction on the business file, so a failure leaves nothing.
 */
export async function runMutation<T>(
  args: MutationArgs,
  mutate: (context: LocalMutationExecutionContext) => Promise<MutationResult<T>>,
): Promise<T> {
  const identity = validatePolicy({ ...args, operationName: args.pool.operation ?? "" });
  const requestHash = await canonicalRequestHash(args.request);

  const result = await args.pool.transaction(async (tx) => {
    const claim = await claimMutationReceipt<T>(tx, {
      operationName: identity.operationName,
      clientMutationId: identity.clientMutationId,
      requestHash,
    });
    if (claim.kind === "replay") return claim.result;
    await args.faultInjector?.("after_receipt_claim");

    const outcome = await mutate({
      tx,
      operationName: identity.operationName,
      clientMutationId: identity.clientMutationId,
      requestHash,
      expectedVersion: args.expectedVersion ?? undefined,
    });
    await args.faultInjector?.("after_domain_writes");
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
    await args.faultInjector?.("after_receipt_completion");
    return outcome.result;
  });
  await args.faultInjector?.("after_commit");
  return result;
}
