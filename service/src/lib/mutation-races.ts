import { RpcError } from "./rpc-error";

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
      });
    }
    return undefined;
  }

  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new RpcError({
      status: 400,
      code: "INVALID_EXPECTED_VERSION",
      message: "expectedVersion must be a positive integer.",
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
    details: {
      expectedVersion: args.expectedVersion,
      currentVersion: current?.version ?? null,
      current: current ? args.safeCurrent(current) : null,
    },
  });
}
