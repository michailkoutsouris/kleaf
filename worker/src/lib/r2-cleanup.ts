import type { Pool } from "@neondatabase/serverless";
import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";

import type { Env } from "../types";
import { getDb, withTxDb, type Db } from "../db/client";
import { externalIntents } from "../db/schema";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  markExternalEffectUnknown,
} from "./external-effect";
import {
  claimExternalIntentReconciliation,
  claimExternalIntent,
  confirmExternalIntent,
  enqueueExternalIntent,
  markExternalIntentUnknown,
  reconcileExternalIntent,
} from "./external-intents";
import { canonicalRequestHash } from "./request-hash";
import { isRpcError } from "./rpc-error";

const r2DeleteProviderKey = (args: {
  scopeType: "organization" | "user";
  scopeId: string;
  objectKey: string;
}) => `r2-delete:${args.scopeType}:${args.scopeId}:${args.objectKey}`;

/**
 * Transactional enqueue for new callers. Invoke this in the same business
 * transaction that replaces/detaches the object; the cron processes requested
 * intents, so there is no commit-to-enqueue crash gap.
 */
export async function queueR2CleanupIntent(
  tx: Db,
  args: {
    scopeType: "organization" | "user";
    scopeId: string;
    objectKey: string;
    clientMutationId: string;
    actorUserId?: string | null;
  },
) {
  return enqueueExternalIntent(tx, {
    scopeType: args.scopeType,
    scopeId: args.scopeId,
    operation: "r2.deleteSupersededObject",
    provider: "cloudflare-r2",
    idempotencyKey: args.clientMutationId,
    requestHash: await canonicalRequestHash({ objectKey: args.objectKey }),
    providerIdempotencyKey: r2DeleteProviderKey(args),
    providerRequestId: args.objectKey,
    actorUserId: args.actorUserId,
  });
}

/**
 * Delete a superseded R2 object only after its replacement is committed.
 * The opaque object key is persisted as provider coordination metadata so an
 * unknown outcome can be inspected/reconciled without retaining file content.
 */
export async function cleanupR2ObjectAfterCommit(args: {
  env: Env;
  pool: Pool;
  scopeType: "organization" | "user";
  scopeId: string;
  objectKey: string;
  clientMutationId: string;
  actorUserId?: string | null;
}) {
  const providerIdempotencyKey = r2DeleteProviderKey(args);
  let claim;
  try {
    claim = await beginExternalEffect({
      pool: args.pool,
      scopeType: args.scopeType,
      scopeId: args.scopeId,
      operation: "r2.deleteSupersededObject",
      provider: "cloudflare-r2",
      clientMutationId: args.clientMutationId,
      providerIdempotencyKey,
      providerRequestId: args.objectKey,
      request: { objectKey: args.objectKey },
      actorUserId: args.actorUserId,
    });
  } catch (error) {
    if (
      isRpcError(error) &&
      (error.code === "EXTERNAL_OUTCOME_UNKNOWN" ||
        error.code === "EXTERNAL_EFFECT_IN_PROGRESS")
    ) {
      return { status: "pending_reconciliation" as const };
    }
    throw error;
  }
  if (claim.kind === "confirmed") return { status: "confirmed" as const };

  try {
    await args.env.FILES.delete(args.objectKey);
  } catch (error) {
    await markExternalEffectUnknown({
      pool: args.pool,
      claim,
      providerRequestId: args.objectKey,
      errorCode: externalErrorCode(error, "R2_DELETE"),
    });
    return { status: "pending_reconciliation" as const };
  }
  await confirmExternalEffect({
    pool: args.pool,
    claim,
    providerRequestId: args.objectKey,
  });
  return { status: "confirmed" as const };
}

/** Reconcile only R2 deletes: deletion is idempotent, unlike email/payment. */
export async function reconcileUnknownR2Cleanups(args: {
  env: Env;
  pool: Pool;
  limit?: number;
  now?: number;
}) {
  const now = args.now ?? Date.now();
  const limit = Math.max(1, Math.min(args.limit ?? 25, 100));
  const db = getDb(args.env);
  const candidates = await db
    .select()
    .from(externalIntents)
    .where(
      and(
        eq(externalIntents.provider, "cloudflare-r2"),
        eq(externalIntents.operation, "r2.deleteSupersededObject"),
        inArray(externalIntents.status, [
          "requested",
          "pending",
          "unknown_reconcile",
        ]),
        or(
          eq(externalIntents.status, "requested"),
          or(
            isNull(externalIntents.leaseExpiresAt),
            lte(externalIntents.leaseExpiresAt, now),
          ),
        ),
      ),
    )
    .orderBy(asc(externalIntents.updatedAt))
    .limit(limit);

  let confirmed = 0;
  let deferred = 0;
  for (const candidate of candidates) {
    const leaseOwner = crypto.randomUUID();
    let claimed;
    try {
      claimed = await withTxDb(args.pool, (tx) =>
        candidate.status === "unknown_reconcile"
          ? claimExternalIntentReconciliation(tx, {
              id: candidate.id,
              leaseOwner,
              leaseMs: 60_000,
              now,
            })
          : claimExternalIntent(tx, {
              id: candidate.id,
              leaseOwner,
              leaseMs: 60_000,
              now,
            }),
      );
    } catch {
      deferred += 1;
      continue;
    }

    const objectKey = claimed.providerRequestId;
    if (!objectKey) {
      await withTxDb(args.pool, (tx) =>
        candidate.status === "unknown_reconcile"
          ? reconcileExternalIntent(tx, {
              id: claimed.id,
              leaseOwner,
              outcome: "failed",
              lastErrorCode: "R2_OBJECT_KEY_MISSING",
            })
          : markExternalIntentUnknown(tx, {
              id: claimed.id,
              leaseOwner,
              lastErrorCode: "R2_OBJECT_KEY_MISSING",
            }),
      );
      continue;
    }
    try {
      await args.env.FILES.delete(objectKey);
    } catch {
      if (candidate.status !== "unknown_reconcile") {
        await withTxDb(args.pool, (tx) =>
          markExternalIntentUnknown(tx, {
            id: claimed.id,
            leaseOwner,
            providerRequestId: objectKey,
            lastErrorCode: "R2_DELETE_TRANSPORT",
          }),
        );
      }
      // Existing unknown intents keep their reconciliation lease until expiry.
      deferred += 1;
      continue;
    }
    await withTxDb(args.pool, (tx) =>
      candidate.status === "unknown_reconcile"
        ? reconcileExternalIntent(tx, {
            id: claimed.id,
            leaseOwner,
            outcome: "confirmed",
            providerRequestId: objectKey,
          })
        : confirmExternalIntent(tx, {
            id: claimed.id,
            leaseOwner,
            providerRequestId: objectKey,
          }),
    );
    confirmed += 1;
  }
  return { scanned: candidates.length, confirmed, deferred };
}
