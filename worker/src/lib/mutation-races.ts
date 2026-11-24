import { sql, type SQLWrapper } from "drizzle-orm";

import type { Db } from "../db/client";
import { RpcError } from "./rpc-error";

export type MutationLock = {
  table: string;
  publicId: string;
};

/** Use in an UPDATE set clause so version is derived by Postgres, not a stale read. */
export function atomicVersionIncrement(column: SQLWrapper) {
  return sql<number>`greatest(coalesce(${column}, 0), 1) + 1`;
}

export function sortMutationLocks(locks: readonly MutationLock[]): MutationLock[] {
  return [...locks].sort(
    (left, right) =>
      left.table.localeCompare(right.table) ||
      left.publicId.localeCompare(right.publicId),
  );
}

/**
 * Coordinate aggregate mutations in a stable order. Advisory locks complement
 * (and do not replace) SELECT ... FOR UPDATE on the concrete rows a workflow
 * reads. They also cover "row does not exist yet" predicates.
 */
export async function lockMutationResources(
  tx: Db,
  locks: readonly MutationLock[],
) {
  const ordered = sortMutationLocks(locks);
  for (const lock of ordered) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`${lock.table}:${lock.publicId}`}, 0))`,
    );
  }
  return ordered;
}

export function requireExpectedVersion(
  expectedVersion: number | null | undefined,
  options: { required?: boolean } = {},
): number | undefined {
  if (expectedVersion == null) {
    if (options.required ?? true) {
      throw new RpcError({
        status: 428,
        code: "PRECONDITION_REQUIRED",
        message: "This change requires the latest record version.",
        retryable: false,
      });
    }
    return undefined;
  }

  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new RpcError({
      status: 400,
      code: "INVALID_EXPECTED_VERSION",
      message: "expectedVersion must be a positive integer.",
      retryable: false,
    });
  }
  return expectedVersion;
}

export type VersionedRecord = {
  version?: number | null;
  deletedAt?: number | null;
};

export async function resolveConditionalWrite<T extends VersionedRecord>(args: {
  updated: readonly T[];
  expectedVersion: number;
  loadCurrent: () => Promise<T | null>;
  safeCurrent: (record: T) => unknown;
}): Promise<T> {
  const updated = args.updated[0];
  if (updated) return updated;

  const current = await args.loadCurrent();
  throw new RpcError({
    status: 409,
    code: "VERSION_CONFLICT",
    message: current?.deletedAt
      ? "The record was deleted by another change."
      : "The record changed since it was loaded.",
    retryable: false,
    details: {
      expectedVersion: args.expectedVersion,
      currentVersion: current?.version ?? null,
      tombstone: Boolean(current?.deletedAt),
      current: current ? args.safeCurrent(current) : null,
    },
  });
}

function readPostgresErrorCode(error: unknown): string | undefined {
  let current = error;
  const visited = new Set<unknown>();
  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const record = current as { code?: unknown; cause?: unknown };
    if (typeof record.code === "string") return record.code;
    current = record.cause;
  }
  return undefined;
}

export function isRetryableTransactionError(error: unknown) {
  const code = readPostgresErrorCode(error);
  return code === "40001" || code === "40P01";
}

export async function withSerializableRetry<T>(args: {
  run: (attempt: number) => Promise<T>;
  maxAttempts?: number;
  jitterMs?: (attempt: number) => number;
  wait?: (milliseconds: number) => Promise<void>;
}): Promise<T> {
  const maxAttempts = Math.min(3, Math.max(1, args.maxAttempts ?? 3));
  const wait = args.wait ?? ((milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  }));

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await args.run(attempt);
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === maxAttempts) {
        throw error;
      }
      const defaultJitter = Math.floor(Math.random() * (10 * 2 ** (attempt - 1) + 1));
      await wait(Math.max(0, args.jitterMs?.(attempt) ?? defaultJitter));
    }
  }

  throw new Error("Serializable transaction retry loop exited unexpectedly");
}
