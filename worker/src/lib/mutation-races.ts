import { RpcError } from "./rpc-error";

export type MutationLock = {
  table: string;
  publicId: string;
};

export function sortMutationLocks(locks: readonly MutationLock[]): MutationLock[] {
  return [...locks].sort(
    (left, right) =>
      left.table.localeCompare(right.table) ||
      left.publicId.localeCompare(right.publicId),
  );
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

// SQLite constraint errors (better-sqlite3 extended codes) as the standard
// SQLSTATEs handlers check: 23505 unique violation, 23503 foreign-key violation.
const SQLITE_SQLSTATES: Record<string, string> = {
  SQLITE_CONSTRAINT_UNIQUE: "23505",
  SQLITE_CONSTRAINT_PRIMARYKEY: "23505",
  SQLITE_CONSTRAINT_FOREIGNKEY: "23503",
};

/**
 * The SQLSTATE of a SQLite constraint error, found anywhere on
 * its cause chain (Drizzle and RpcError wrap the driver's error).
 */
export function sqlState(error: unknown): string | undefined {
  let current = error;
  const visited = new Set<unknown>();
  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const record = current as { code?: unknown; cause?: unknown };
    if (typeof record.code === "string") {
      if (SQLITE_SQLSTATES[record.code]) return SQLITE_SQLSTATES[record.code];
      if (/^[0-9A-Z]{5}$/.test(record.code)) return record.code;
    }
    current = record.cause;
  }
  return undefined;
}
