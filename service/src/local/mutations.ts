// The mutation boundary on a business file. SQLite has one writer at a time
// (the transaction wrapper's mutex), so idempotency receipts and
// version-conditional writes are what keep a mutation exactly-once.
import { and, eq, gte, lt, sql } from "drizzle-orm";

import { RpcError } from "../lib/rpc-error";
import type { LocalDb, LocalPool } from "./database";
import { activityLog, mutationReceipts } from "./schema";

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

/** The receipt of a call of `operationName` whose clientMutationId starts with `start`, or null: how an agent's repeated call finds its first answer. `logged` is whether that call wrote in History. */
export async function findReceipt(db: LocalDb, operationName: string, start: string) {
  const [receipt] = await db
    .select({ clientMutationId: mutationReceipts.clientMutationId, result: mutationReceipts.result })
    .from(mutationReceipts)
    // A range, not LIKE, so the index on both columns finds it.
    .where(and(eq(mutationReceipts.operationName, operationName), gte(mutationReceipts.clientMutationId, start), lt(mutationReceipts.clientMutationId, `${start}\uffff`)))
    .limit(1);
  if (!receipt) return null;
  const [entry] = await db.select({ id: activityLog.id }).from(activityLog).where(eq(activityLog.clientMutationId, receipt.clientMutationId)).limit(1);
  return { ...receipt, logged: entry !== undefined };
}

// A receipt keeps the hash of its request, so a replay with other arguments under the
// same clientMutationId is refused: the canonical JSON sorts keys and refuses what
// JSON cannot hold.
const textEncoder = new TextEncoder();

function canonicalize(value: unknown, seen: Set<object>): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Mutation requests cannot contain non-finite numbers");
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (
    typeof value === "undefined" ||
    typeof value === "bigint" ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    throw new TypeError(`Mutation requests cannot contain ${typeof value} values`);
  }

  if (typeof value !== "object") return value;
  if (seen.has(value)) {
    throw new TypeError("Mutation requests cannot contain circular references");
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalize(item, seen));
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Mutation requests must contain only JSON objects");
    }

    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      result[key] = canonicalize(source[key], seen);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

export function canonicalRequestJson(value: unknown): string {
  return JSON.stringify(canonicalize(value, new Set()));
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function canonicalRequestHash(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(canonicalRequestJson(value)),
  );
  return toHex(new Uint8Array(digest));
}
