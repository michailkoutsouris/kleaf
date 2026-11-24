import { and, eq, isNull, lte, or, sql } from "drizzle-orm";

import type { Db } from "../db/client";
import { externalIntents } from "../db/schema";
import { RpcError } from "./rpc-error";

export type ExternalIntentStatus =
  | "requested"
  | "pending"
  | "confirmed"
  | "failed"
  | "unknown_reconcile";

export type ExternalIntentScope = {
  scopeType: "organization" | "user";
  scopeId: string;
};

function required(value: string, field: string) {
  const next = value.trim();
  if (!next) {
    throw new RpcError({
      status: 400,
      code: "EXTERNAL_INTENT_IDENTITY_REQUIRED",
      message: `${field} is required for an external intent.`,
    });
  }
  return next;
}

export async function enqueueExternalIntent(
  tx: Db,
  args: ExternalIntentScope & {
    operation: string;
    provider: string;
    idempotencyKey: string;
    requestHash: string;
    providerIdempotencyKey: string;
    providerRequestId?: string | null;
    actorUserId?: string | null;
    now?: number;
  },
) {
  const operation = required(args.operation, "operation");
  const provider = required(args.provider, "provider");
  const idempotencyKey = required(args.idempotencyKey, "idempotencyKey");
  const requestHash = required(args.requestHash, "requestHash");
  const providerIdempotencyKey = required(
    args.providerIdempotencyKey,
    "providerIdempotencyKey",
  );
  const now = args.now ?? Date.now();
  const values = {
    scopeType: args.scopeType,
    scopeId: required(args.scopeId, "scopeId"),
    operation,
    provider,
    idempotencyKey,
    status: "requested" as const,
    requestHash,
    providerIdempotencyKey,
    providerRequestId: args.providerRequestId || undefined,
    actorUserId: args.actorUserId || undefined,
    createdAt: now,
    updatedAt: now,
  };

  const inserted = await tx
    .insert(externalIntents)
    .values(values)
    .onConflictDoNothing({
      target: [
        externalIntents.scopeType,
        externalIntents.scopeId,
        externalIntents.provider,
        externalIntents.operation,
        externalIntents.idempotencyKey,
      ],
    })
    .returning();
  if (inserted[0]) return inserted[0];

  const existing = await tx
    .select()
    .from(externalIntents)
    .where(
      and(
        eq(externalIntents.scopeType, values.scopeType),
        eq(externalIntents.scopeId, values.scopeId),
        eq(externalIntents.provider, provider),
        eq(externalIntents.operation, operation),
        eq(externalIntents.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1);
  const intent = existing[0];
  if (!intent) {
    throw new RpcError({
      status: 503,
      code: "EXTERNAL_INTENT_ENQUEUE_FAILED",
      message: "The external request could not be queued.",
      retryable: true,
    });
  }
  if (
    intent.requestHash !== requestHash ||
    intent.providerIdempotencyKey !== providerIdempotencyKey
  ) {
    throw new RpcError({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED",
      message: "This external intent key was already used with different arguments.",
      retryable: false,
    });
  }
  return intent;
}

async function loadIntentState(tx: Db, id: string) {
  const rows = await tx
    .select({
      id: externalIntents.id,
      status: externalIntents.status,
      version: externalIntents.version,
      leaseExpiresAt: externalIntents.leaseExpiresAt,
    })
    .from(externalIntents)
    .where(eq(externalIntents.id, id))
    .limit(1);
  return rows[0] ?? null;
}

async function notClaimable(tx: Db, id: string): Promise<never> {
  const current = await loadIntentState(tx, id);
  throw new RpcError({
    status: 409,
    code: "EXTERNAL_INTENT_NOT_CLAIMABLE",
    message: "The external request is not available for this transition.",
    retryable: current?.status === "pending",
    details: {
      id,
      status: current?.status ?? null,
      version: current?.version ?? null,
      leaseExpiresAt: current?.leaseExpiresAt ?? null,
    },
  });
}

/** Claim delivery. Unknown outcomes are deliberately excluded from resend. */
export async function claimExternalIntent(
  tx: Db,
  args: { id: string; leaseOwner: string; leaseMs?: number; now?: number },
) {
  const now = args.now ?? Date.now();
  const leaseOwner = required(args.leaseOwner, "leaseOwner");
  const leaseMs = Math.max(1_000, Math.min(args.leaseMs ?? 60_000, 15 * 60_000));
  const claimed = await tx
    .update(externalIntents)
    .set({
      status: "pending",
      leaseOwner,
      leaseExpiresAt: now + leaseMs,
      attempts: sql`${externalIntents.attempts} + 1`,
      version: sql`${externalIntents.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(externalIntents.id, args.id),
        or(
          eq(externalIntents.status, "requested"),
          and(
            eq(externalIntents.status, "pending"),
            or(
              isNull(externalIntents.leaseExpiresAt),
              lte(externalIntents.leaseExpiresAt, now),
            ),
          ),
        ),
      ),
    )
    .returning();
  return claimed[0] ?? notClaimable(tx, args.id);
}

async function settleExternalIntent(
  tx: Db,
  args: {
    id: string;
    leaseOwner: string;
    status: "confirmed" | "failed" | "unknown_reconcile";
    providerRequestId?: string | null;
    providerResultId?: string | null;
    lastErrorCode?: string | null;
    now?: number;
  },
) {
  const now = args.now ?? Date.now();
  const settled = await tx
    .update(externalIntents)
    .set({
      status: args.status,
      providerRequestId: args.providerRequestId || undefined,
      providerResultId: args.providerResultId || undefined,
      lastErrorCode: args.lastErrorCode || undefined,
      leaseOwner: null,
      leaseExpiresAt: null,
      version: sql`${externalIntents.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(externalIntents.id, args.id),
        eq(externalIntents.status, "pending"),
        eq(externalIntents.leaseOwner, required(args.leaseOwner, "leaseOwner")),
      ),
    )
    .returning();
  return settled[0] ?? notClaimable(tx, args.id);
}

export function confirmExternalIntent(
  tx: Db,
  args: {
    id: string;
    leaseOwner: string;
    providerRequestId?: string | null;
    providerResultId?: string | null;
    now?: number;
  },
) {
  return settleExternalIntent(tx, { ...args, status: "confirmed" });
}

export function failExternalIntent(
  tx: Db,
  args: {
    id: string;
    leaseOwner: string;
    lastErrorCode: string;
    providerRequestId?: string | null;
    now?: number;
  },
) {
  return settleExternalIntent(tx, { ...args, status: "failed" });
}

/** Ambiguous provider timeout: persist unknown and reconcile; never auto-resend. */
export function markExternalIntentUnknown(
  tx: Db,
  args: {
    id: string;
    leaseOwner: string;
    lastErrorCode: string;
    providerRequestId?: string | null;
    now?: number;
  },
) {
  return settleExternalIntent(tx, { ...args, status: "unknown_reconcile" });
}

/**
 * Release a claimed inbound/internal delivery after a definite local failure.
 * This is intentionally not used for provider calls: once bytes may have left
 * the Worker, a timeout is ambiguous and must become unknown_reconcile.
 */
export async function releaseExternalIntent(
  tx: Db,
  args: {
    id: string;
    leaseOwner: string;
    lastErrorCode: string;
    now?: number;
  },
) {
  const now = args.now ?? Date.now();
  const released = await tx
    .update(externalIntents)
    .set({
      status: "requested",
      lastErrorCode: required(args.lastErrorCode, "lastErrorCode"),
      leaseOwner: null,
      leaseExpiresAt: null,
      version: sql`${externalIntents.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(externalIntents.id, args.id),
        eq(externalIntents.status, "pending"),
        eq(externalIntents.leaseOwner, required(args.leaseOwner, "leaseOwner")),
      ),
    )
    .returning();
  return released[0] ?? notClaimable(tx, args.id);
}

/** Lease an unknown outcome for provider-status lookup without changing status. */
export async function claimExternalIntentReconciliation(
  tx: Db,
  args: { id: string; leaseOwner: string; leaseMs?: number; now?: number },
) {
  const now = args.now ?? Date.now();
  const leaseMs = Math.max(1_000, Math.min(args.leaseMs ?? 60_000, 15 * 60_000));
  const claimed = await tx
    .update(externalIntents)
    .set({
      leaseOwner: required(args.leaseOwner, "leaseOwner"),
      leaseExpiresAt: now + leaseMs,
      attempts: sql`${externalIntents.attempts} + 1`,
      version: sql`${externalIntents.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(externalIntents.id, args.id),
        eq(externalIntents.status, "unknown_reconcile"),
        or(
          isNull(externalIntents.leaseExpiresAt),
          lte(externalIntents.leaseExpiresAt, now),
        ),
      ),
    )
    .returning();
  return claimed[0] ?? notClaimable(tx, args.id);
}

export async function reconcileExternalIntent(
  tx: Db,
  args: {
    id: string;
    leaseOwner: string;
    outcome: "confirmed" | "failed";
    providerRequestId?: string | null;
    providerResultId?: string | null;
    lastErrorCode?: string | null;
    now?: number;
  },
) {
  const now = args.now ?? Date.now();
  const reconciled = await tx
    .update(externalIntents)
    .set({
      status: args.outcome,
      providerRequestId: args.providerRequestId || undefined,
      providerResultId: args.providerResultId || undefined,
      lastErrorCode: args.outcome === "failed"
        ? required(args.lastErrorCode ?? "", "lastErrorCode")
        : null,
      leaseOwner: null,
      leaseExpiresAt: null,
      version: sql`${externalIntents.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(externalIntents.id, args.id),
        eq(externalIntents.status, "unknown_reconcile"),
        eq(externalIntents.leaseOwner, required(args.leaseOwner, "leaseOwner")),
      ),
    )
    .returning();
  return reconciled[0] ?? notClaimable(tx, args.id);
}
