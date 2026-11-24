import * as Sentry from "@sentry/cloudflare";

import type { SyncScopeType } from "./sync-cursor";
import { isNeonComputeQuotaError } from "./database-capacity";

export type SyncTransportComponent = "worker" | "durable_object";
export type SyncTransportStage =
  | "hub_lookup"
  | "hub_fetch"
  | "hub_response"
  | "sqlite_init"
  | "state_read"
  | "state_write"
  | "websocket_pair"
  | "serialize_attachment"
  | "accept_websocket"
  | "upgrade_response";

function errorName(error: unknown): string {
  return error instanceof Error && error.name ? error.name : "UnknownError";
}

const AUTH_SESSION_REPORT_COOLDOWN_MS = 60_000;
const DATABASE_CAPACITY_REPORT_COOLDOWN_MS = 5 * 60_000;
let lastAuthSessionReportAt = 0;
let lastDatabaseCapacityReportAt = 0;

export function reportDatabaseCapacityExhausted(args: {
  error: unknown;
  stage: string;
  requestId?: string | null;
}): boolean {
  const now = Date.now();
  if (now - lastDatabaseCapacityReportAt < DATABASE_CAPACITY_REPORT_COOLDOWN_MS) {
    return false;
  }
  lastDatabaseCapacityReportAt = now;
  const context = {
    provider: "neon",
    failure: "compute_quota_exhausted",
    stage: args.stage,
    requestId: args.requestId || undefined,
    errorName: errorName(args.error),
  };
  console.error(JSON.stringify({
    event: "database_capacity_exhausted",
    ...context,
  }));
  Sentry.withScope((scope) => {
    scope.setLevel("error");
    scope.setFingerprint(["neon", "compute-quota-exhausted"]);
    scope.setTag("database.provider", context.provider);
    scope.setTag("database.failure", context.failure);
    scope.setTag("database.stage", context.stage);
    scope.setContext("database_capacity", context);
    Sentry.captureException(args.error);
  });
  return true;
}

export function reportAuthSessionResolutionFailure(error: unknown): void {
  if (isNeonComputeQuotaError(error)) {
    reportDatabaseCapacityExhausted({ error, stage: "get_session" });
    return;
  }

  const now = Date.now();
  if (now - lastAuthSessionReportAt < AUTH_SESSION_REPORT_COOLDOWN_MS) {
    return;
  }
  lastAuthSessionReportAt = now;
  const context = {
    component: "better_auth",
    stage: "get_session",
    errorName: errorName(error),
  };
  console.error(JSON.stringify({
    event: "auth_session_resolution_failed",
    ...context,
  }));
  Sentry.withScope((scope) => {
    scope.setFingerprint([
      "better-auth",
      "get-session",
      context.errorName,
    ]);
    scope.setTag("auth.component", context.component);
    scope.setTag("auth.stage", context.stage);
    scope.setContext("auth_session", context);
    Sentry.captureException(error);
  });
}

export function resetRuntimeObservabilityStateForTests(): void {
  lastAuthSessionReportAt = 0;
  lastDatabaseCapacityReportAt = 0;
}

export function reportSyncTransportFailure(args: {
  error: unknown;
  component: SyncTransportComponent;
  stage: SyncTransportStage;
  scopeType?: SyncScopeType | null;
  requestId?: string | null;
  durationMs?: number;
}): void {
  if (isNeonComputeQuotaError(args.error)) {
    reportDatabaseCapacityExhausted({
      error: args.error,
      stage: `sync:${args.stage}`,
      requestId: args.requestId,
    });
    return;
  }
  const context = {
    component: args.component,
    stage: args.stage,
    scopeType: args.scopeType ?? "unknown",
    requestId: args.requestId || undefined,
    durationMs:
      typeof args.durationMs === "number"
        ? Math.max(0, Math.round(args.durationMs))
        : undefined,
    errorName: errorName(args.error),
  };
  console.error(JSON.stringify({
    event: "sync_transport_failed",
    ...context,
  }));
  Sentry.withScope((scope) => {
    scope.setTag("sync.component", context.component);
    scope.setTag("sync.stage", context.stage);
    scope.setTag("sync.scope_type", context.scopeType);
    scope.setContext("sync_transport", context);
    Sentry.captureException(args.error);
  });
}
