// Server-authoritative row metadata and transactional idempotency receipts.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { mutationReceipts, userMutationReceipts } from "../db/schema";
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
      retryable: false,
    });
  }
  if (receipt.status !== "completed") {
    throw new RpcError({
      status: 409,
      code: "MUTATION_IN_PROGRESS",
      message: "This mutation is already being processed.",
      retryable: true,
    });
  }
  return { kind: "replay", result: receipt.result as T };
}

export function createSyncId(provided?: string | null) {
  const next = provided?.trim();
  if (next) return next;
  return crypto.randomUUID();
}

export function buildCreateSyncFields(args: {
  now: number;
  userId?: string | null;
  syncId?: string | null;
}) {
  return {
    syncId: createSyncId(args.syncId),
    version: 1,
    updatedByUserId: args.userId || undefined,
    updatedAt: args.now,
  };
}

export function buildUpdateSyncFields(args: {
  now: number;
  currentVersion?: number | null;
  userId?: string | null;
}) {
  return {
    version: Math.max(1, Number(args.currentVersion ?? 0)) + 1,
    updatedByUserId: args.userId || undefined,
    updatedAt: args.now,
  };
}

export function buildDeleteSyncFields(args: {
  now: number;
  currentVersion?: number | null;
  userId?: string | null;
}) {
  return {
    deletedAt: args.now,
    deletedByUserId: args.userId || undefined,
    version: Math.max(1, Number(args.currentVersion ?? 0)) + 1,
    updatedByUserId: args.userId || undefined,
    updatedAt: args.now,
  };
}

export async function getMutationReceipt(
  db: Db,
  organizationId: string,
  clientMutationId?: string | null,
) {
  const next = clientMutationId?.trim();
  if (!next) return null;
  const rows = await db
    .select()
    .from(mutationReceipts)
    .where(
      and(
        eq(mutationReceipts.organizationId, organizationId),
        eq(mutationReceipts.operationName, "legacy"),
        eq(mutationReceipts.clientMutationId, next),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function writeMutationReceipt(
  db: Db,
  args: {
    organizationId: string;
    clientMutationId?: string | null;
    deviceId?: string | null;
    result: unknown;
    touchedSyncIds?: string[];
    entityKinds?: string[];
  },
) {
  const next = args.clientMutationId?.trim();
  if (!next) return null;
  // onConflictDoNothing keeps retries idempotent even under a race.
  await db
    .insert(mutationReceipts)
    .values({
      organizationId: args.organizationId,
      clientMutationId: next,
      operationName: "legacy",
      status: "completed",
      completedAt: Date.now(),
      deviceId: args.deviceId || undefined,
      result: args.result ?? null,
      touchedSyncIds: args.touchedSyncIds ?? [],
      entityKinds: args.entityKinds ?? [],
      appliedAt: Date.now(),
    })
    .onConflictDoNothing({
      target: [
        mutationReceipts.organizationId,
        mutationReceipts.operationName,
        mutationReceipts.clientMutationId,
      ],
    });
  return next;
}

export async function getUserMutationReceipt(
  db: Db,
  userId: string,
  clientMutationId?: string | null,
) {
  const next = clientMutationId?.trim();
  if (!next) return null;
  const rows = await db
    .select()
    .from(userMutationReceipts)
    .where(
      and(
        eq(userMutationReceipts.userId, userId),
        eq(userMutationReceipts.operationName, "legacy"),
        eq(userMutationReceipts.clientMutationId, next),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function writeUserMutationReceipt(
  db: Db,
  args: {
    userId: string;
    clientMutationId?: string | null;
    deviceId?: string | null;
    result: unknown;
  },
) {
  const next = args.clientMutationId?.trim();
  if (!next) return null;
  await db
    .insert(userMutationReceipts)
    .values({
      userId: args.userId,
      clientMutationId: next,
      operationName: "legacy",
      status: "completed",
      completedAt: Date.now(),
      deviceId: args.deviceId || undefined,
      result: args.result ?? null,
      appliedAt: Date.now(),
    })
    .onConflictDoNothing({
      target: [
        userMutationReceipts.userId,
        userMutationReceipts.operationName,
        userMutationReceipts.clientMutationId,
      ],
    });
  return next;
}

export function isTombstoned(
  row: { deletedAt?: number | null } | null | undefined,
) {
  return typeof row?.deletedAt === "number";
}

/**
 * Atomically claims an organization mutation receipt. This must run in the
 * same WebSocket transaction as the business mutation and completion update.
 * INSERT ... ON CONFLICT serializes concurrent requests on the unique receipt
 * identity; this intentionally does not perform a check-before-insert.
 */
export async function claimMutationReceipt<T = unknown>(
  tx: Db,
  args: {
    organizationId: string;
    operationName: string;
    clientMutationId: string;
    requestHash: string;
    deviceId?: string | null;
    now?: number;
  },
): Promise<MutationReceiptClaim<T>> {
  const { operation, mutationId } = normalizeReceiptIdentity(
    args.operationName,
    args.clientMutationId,
  );
  const now = args.now ?? Date.now();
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
    .onConflictDoNothing({
      target: [
        mutationReceipts.organizationId,
        mutationReceipts.operationName,
        mutationReceipts.clientMutationId,
      ],
    })
    .returning({ id: mutationReceipts.id });

  if (inserted[0]) return { kind: "claimed", receiptId: inserted[0].id };

  const rows = await tx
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

  const existing = rows[0];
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

export async function completeMutationReceipt(
  tx: Db,
  args: {
    receiptId: string;
    result: unknown;
    touchedSyncIds?: string[];
    entityKinds?: string[];
    now?: number;
  },
) {
  const now = args.now ?? Date.now();
  const completed = await tx
    .update(mutationReceipts)
    .set({
      status: "completed",
      result: args.result ?? null,
      touchedSyncIds: args.touchedSyncIds ?? [],
      entityKinds: args.entityKinds ?? [],
      completedAt: now,
      appliedAt: now,
    })
    .where(
      and(
        eq(mutationReceipts.id, args.receiptId),
        eq(mutationReceipts.status, "claimed"),
      ),
    )
    .returning({ id: mutationReceipts.id });
  if (!completed[0]) {
    throw new RpcError({
      status: 409,
      code: "RECEIPT_STATE_CONFLICT",
      message: "The mutation receipt is no longer claimable.",
      retryable: true,
    });
  }
}

export async function claimUserMutationReceipt<T = unknown>(
  tx: Db,
  args: {
    userId: string;
    operationName: string;
    clientMutationId: string;
    requestHash: string;
    deviceId?: string | null;
    now?: number;
  },
): Promise<MutationReceiptClaim<T>> {
  const { operation, mutationId } = normalizeReceiptIdentity(
    args.operationName,
    args.clientMutationId,
  );
  const now = args.now ?? Date.now();
  const inserted = await tx
    .insert(userMutationReceipts)
    .values({
      userId: args.userId,
      operationName: operation,
      clientMutationId: mutationId,
      requestHash: args.requestHash,
      status: "claimed",
      claimedAt: now,
      appliedAt: now,
      deviceId: args.deviceId || undefined,
    })
    .onConflictDoNothing({
      target: [
        userMutationReceipts.userId,
        userMutationReceipts.operationName,
        userMutationReceipts.clientMutationId,
      ],
    })
    .returning({ id: userMutationReceipts.id });

  if (inserted[0]) return { kind: "claimed", receiptId: inserted[0].id };

  const rows = await tx
    .select({
      requestHash: userMutationReceipts.requestHash,
      status: userMutationReceipts.status,
      result: userMutationReceipts.result,
    })
    .from(userMutationReceipts)
    .where(
      and(
        eq(userMutationReceipts.userId, args.userId),
        eq(userMutationReceipts.operationName, operation),
        eq(userMutationReceipts.clientMutationId, mutationId),
      ),
    )
    .limit(1);

  const existing = rows[0];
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

export async function completeUserMutationReceipt(
  tx: Db,
  args: { receiptId: string; result: unknown; now?: number },
) {
  const now = args.now ?? Date.now();
  const completed = await tx
    .update(userMutationReceipts)
    .set({
      status: "completed",
      result: args.result ?? null,
      completedAt: now,
      appliedAt: now,
    })
    .where(
      and(
        eq(userMutationReceipts.id, args.receiptId),
        eq(userMutationReceipts.status, "claimed"),
      ),
    )
    .returning({ id: userMutationReceipts.id });
  if (!completed[0]) {
    throw new RpcError({
      status: 409,
      code: "RECEIPT_STATE_CONFLICT",
      message: "The mutation receipt is no longer claimable.",
      retryable: true,
    });
  }
}
