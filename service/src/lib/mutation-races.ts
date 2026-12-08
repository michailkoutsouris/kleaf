import { RpcError } from "./rpc-error";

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
