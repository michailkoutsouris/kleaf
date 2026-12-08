// Server-authoritative row metadata and the idempotency receipt rules
// (../local/mutations.ts stores the receipts in the business file).
import { RpcError } from "./rpc-error";

export type MutationReceiptClaim<T = unknown> =
  | { kind: "claimed"; receiptId: string }
  | { kind: "replay"; result: T };

export function normalizeReceiptIdentity(operationName: string, clientMutationId: string) {
  const operation = operationName.trim();
  const mutationId = clientMutationId.trim();
  if (!operation || !mutationId) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_IDENTITY_REQUIRED",
      message: "operationName and clientMutationId are required.",
    });
  }
  return { operation, mutationId };
}

export function receiptReplay<T>(receipt: {
  requestHash: string | null;
  status: string;
  result: unknown;
}, requestHash: string): MutationReceiptClaim<T> {
  if (receipt.requestHash !== requestHash) {
    throw new RpcError({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED",
      message: "This mutation ID was already used with different arguments.",
    });
  }
  if (receipt.status !== "completed") {
    throw new RpcError({
      status: 409,
      code: "MUTATION_IN_PROGRESS",
      message: "This mutation is already being processed.",
    });
  }
  return { kind: "replay", result: receipt.result as T };
}

/** A new row's version and update stamp. */
export function buildCreateSyncFields(args: { now: number }) {
  return { version: 1, updatedAt: args.now };
}

export function buildUpdateSyncFields(args: { now: number; currentVersion?: number | null }) {
  return {
    version: Math.max(1, Number(args.currentVersion ?? 0)) + 1,
    updatedAt: args.now,
  };
}

export function buildDeleteSyncFields(args: { now: number; currentVersion?: number | null }) {
  return {
    deletedAt: args.now,
    version: Math.max(1, Number(args.currentVersion ?? 0)) + 1,
    updatedAt: args.now,
  };
}
