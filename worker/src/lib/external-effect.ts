import type { Pool } from "@neondatabase/serverless";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { withTxDb } from "../db/client";
import { externalIntents } from "../db/schema";
import {
  claimExternalIntent,
  confirmExternalIntent,
  enqueueExternalIntent,
  failExternalIntent,
  markExternalIntentUnknown,
  releaseExternalIntent,
  type ExternalIntentScope,
} from "./external-intents";
import { canonicalRequestHash } from "./request-hash";
import { RpcError } from "./rpc-error";

type IntentRow = typeof externalIntents.$inferSelect;

export type ExternalEffectClaim = {
  kind: "execute";
  intent: IntentRow;
  leaseOwner: string;
} | {
  kind: "confirmed";
  intent: IntentRow;
};

type BeginExternalEffectArgs = ExternalIntentScope & {
  pool: Pool;
  operation: string;
  provider: string;
  clientMutationId: string;
  providerIdempotencyKey: string;
  providerRequestId?: string | null;
  request: unknown;
  actorUserId?: string | null;
  leaseMs?: number;
};

function required(value: string, field: string) {
  const next = value.trim();
  if (!next) {
    throw new RpcError({
      status: 400,
      code: "EXTERNAL_INTENT_IDENTITY_REQUIRED",
      message: `${field} is required for an external effect.`,
    });
  }
  return next;
}

function unavailable(intent: IntentRow): never {
  if (intent.status === "unknown_reconcile") {
    throw new RpcError({
      status: 503,
      code: "EXTERNAL_OUTCOME_UNKNOWN",
      message: "The provider outcome is unknown and must be reconciled before retrying.",
      retryable: false,
      details: { intentId: intent.id, operation: intent.operation },
    });
  }
  if (intent.status === "pending" || intent.status === "requested") {
    throw new RpcError({
      status: 409,
      code: "EXTERNAL_EFFECT_IN_PROGRESS",
      message: "The external request is already in progress.",
      retryable: true,
      details: { intentId: intent.id, operation: intent.operation },
    });
  }
  throw new RpcError({
    status: 409,
    code: "EXTERNAL_EFFECT_FAILED",
    message: "The previous external request failed. Start a new logical request to retry.",
    retryable: false,
    details: { intentId: intent.id, operation: intent.operation },
  });
}

/**
 * Persist and lease an external effect before contacting the provider.
 *
 * The advisory transaction lock closes the race between different client
 * mutation ids that refer to the same semantic provider operation. Confirmed
 * and ambiguous outcomes therefore dominate fresh client retries as well as
 * exact idempotent replays.
 */
export async function beginExternalEffect(
  args: BeginExternalEffectArgs,
): Promise<ExternalEffectClaim> {
  const scopeId = required(args.scopeId, "scopeId");
  const operation = required(args.operation, "operation");
  const provider = required(args.provider, "provider");
  const clientMutationId = required(args.clientMutationId, "clientMutationId");
  const providerIdempotencyKey = required(
    args.providerIdempotencyKey,
    "providerIdempotencyKey",
  );
  const requestHash = await canonicalRequestHash(args.request);
  const leaseOwner = crypto.randomUUID();

  return withTxDb(args.pool, async (tx) => {
    const lockIdentity = [
      args.scopeType,
      scopeId,
      provider,
      operation,
      providerIdempotencyKey,
    ].join(":");
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${lockIdentity}, 0))`,
    );

    const active = await tx
      .select()
      .from(externalIntents)
      .where(
        and(
          eq(externalIntents.scopeType, args.scopeType),
          eq(externalIntents.scopeId, scopeId),
          eq(externalIntents.provider, provider),
          eq(externalIntents.operation, operation),
          eq(externalIntents.providerIdempotencyKey, providerIdempotencyKey),
          inArray(externalIntents.status, [
            "requested",
            "pending",
            "confirmed",
            "unknown_reconcile",
          ]),
        ),
      )
      .orderBy(desc(externalIntents.createdAt))
      .limit(1);

    let intent = active[0];
    if (intent && intent.requestHash !== requestHash) {
      throw new RpcError({
        status: 409,
        code: "EXTERNAL_EFFECT_SEMANTIC_CONFLICT",
        message: "This provider operation already exists with different arguments.",
        retryable: false,
        details: { intentId: intent.id, operation },
      });
    }
    if (!intent) {
      intent = await enqueueExternalIntent(tx, {
        scopeType: args.scopeType,
        scopeId,
        operation,
        provider,
        idempotencyKey: clientMutationId,
        requestHash,
        providerIdempotencyKey,
        providerRequestId: args.providerRequestId,
        actorUserId: args.actorUserId,
      });
    }

    if (intent.status === "confirmed") return { kind: "confirmed", intent };
    if (intent.status !== "requested") return unavailable(intent);

    const claimed = await claimExternalIntent(tx, {
      id: intent.id,
      leaseOwner,
      leaseMs: args.leaseMs,
    });
    return { kind: "execute", intent: claimed, leaseOwner };
  });
}

type SettleArgs = {
  pool: Pool;
  claim: Extract<ExternalEffectClaim, { kind: "execute" }>;
  providerRequestId?: string | null;
};

export function confirmExternalEffect(
  args: SettleArgs & { providerResultId?: string | null },
) {
  return withTxDb(args.pool, (tx) =>
    confirmExternalIntent(tx, {
      id: args.claim.intent.id,
      leaseOwner: args.claim.leaseOwner,
      providerRequestId: args.providerRequestId,
      providerResultId: args.providerResultId,
    }),
  );
}

export function failExternalEffect(
  args: SettleArgs & { errorCode: string },
) {
  return withTxDb(args.pool, (tx) =>
    failExternalIntent(tx, {
      id: args.claim.intent.id,
      leaseOwner: args.claim.leaseOwner,
      providerRequestId: args.providerRequestId,
      lastErrorCode: required(args.errorCode, "errorCode"),
    }),
  );
}

export function markExternalEffectUnknown(
  args: SettleArgs & { errorCode: string },
) {
  return withTxDb(args.pool, (tx) =>
    markExternalIntentUnknown(tx, {
      id: args.claim.intent.id,
      leaseOwner: args.claim.leaseOwner,
      providerRequestId: args.providerRequestId,
      lastErrorCode: required(args.errorCode, "errorCode"),
    }),
  );
}

export function releaseInboundEffect(
  args: SettleArgs & { errorCode: string },
) {
  return withTxDb(args.pool, (tx) =>
    releaseExternalIntent(tx, {
      id: args.claim.intent.id,
      leaseOwner: args.claim.leaseOwner,
      lastErrorCode: required(args.errorCode, "errorCode"),
    }),
  );
}

export function externalOutcomeUnknown(
  claim: Extract<ExternalEffectClaim, { kind: "execute" }>,
  cause: unknown,
) {
  return new RpcError({
    status: 503,
    code: "EXTERNAL_OUTCOME_UNKNOWN",
    message: "The provider outcome is unknown. The request was not resent and requires reconciliation.",
    retryable: false,
    details: { intentId: claim.intent.id, operation: claim.intent.operation },
    cause,
  });
}

export function externalErrorCode(error: unknown, fallback: string) {
  if (error instanceof RpcError) return error.code.slice(0, 200);
  if (error instanceof Error && error.name === "AbortError") {
    return `${fallback}_TIMEOUT`.slice(0, 200);
  }
  return `${fallback}_TRANSPORT`.slice(0, 200);
}
