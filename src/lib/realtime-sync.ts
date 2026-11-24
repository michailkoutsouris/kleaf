import type { QueryClient } from "@tanstack/react-query";
import { RpcError, rpcApiBase } from "@/lib/rpc-client";
import {
  DATABASE_CAPACITY_EXHAUSTED_CODE,
  isDatabaseCapacityOutageActive,
  markDatabaseCapacityOutage,
} from "@/lib/database-capacity";
import {
  getTabSyncCursor,
  invalidateOrganizationScope,
  invalidateUserScope,
  setTabSyncCursor,
} from "@/lib/query-client";

export type SyncScope = {
  type: "organization" | "user";
  id: string;
};

export type SyncChange = {
  cursor: string;
  transactionId?: string;
  entityKind?: string;
  entityPublicId?: string | null;
  operation?: string;
  rowVersion?: number | null;
  invalidationTags?: string[];
  createdAt?: string;
};

export type SyncChangesResponse = {
  changes: SyncChange[];
  highWaterCursor: string;
  resetRequired: boolean;
};

function syncUrl(path: string, scope: SyncScope, after?: string): string {
  const origin = typeof window === "undefined" ? "http://localhost" : window.location.origin;
  const url = new URL(`${rpcApiBase}${path}`, origin);
  url.searchParams.set("scopeType", scope.type);
  url.searchParams.set("scopeId", scope.id);
  if (after !== undefined) url.searchParams.set("after", after);
  if (path.endsWith("/changes")) url.searchParams.set("limit", "500");
  return url.toString();
}

function responseRequestId(response: Response): string {
  return response.headers.get("X-Korvin-Request-Id") ?? "sync-catch-up";
}

export async function fetchSyncChanges(
  scope: SyncScope,
  after: string,
  signal?: AbortSignal,
): Promise<SyncChangesResponse> {
  if (isDatabaseCapacityOutageActive()) {
    throw new RpcError({
      status: 503,
      code: DATABASE_CAPACITY_EXHAUSTED_CODE,
      message: "The service is temporarily unavailable. Please try again later.",
      retryable: false,
      details: { service: "database", recovery: "health_probe" },
    });
  }

  const headers: Record<string, string> = {};
  if (scope.type === "organization") {
    headers["X-Korvin-Organization-Id"] = scope.id;
  }
  const response = await fetch(syncUrl("/sync/changes", scope, after), {
    method: "GET",
    credentials: "include",
    headers,
    signal,
  });
  if (!response.ok) {
    let body: {
      code?: string;
      message?: string;
      error?: string;
      retryable?: boolean;
      details?: unknown;
    } = {};
    try {
      body = await response.json();
    } catch {
      // Preserve the structured fallback below for non-JSON gateway errors.
    }
    const error = new RpcError({
      status: response.status,
      code: body.code ?? "SYNC_CATCH_UP_FAILED",
      message: body.message ?? body.error ?? `Sync catch-up failed (${response.status})`,
      retryable: body.retryable ?? response.status >= 500,
      requestId: responseRequestId(response),
      details: body.details,
    });
    if (error.code === DATABASE_CAPACITY_EXHAUSTED_CODE) {
      markDatabaseCapacityOutage();
    }
    throw error;
  }
  const body = (await response.json()) as Partial<SyncChangesResponse>;
  return {
    changes: Array.isArray(body.changes) ? body.changes : [],
    highWaterCursor:
      typeof body.highWaterCursor === "string"
        ? body.highWaterCursor
        : String(body.highWaterCursor ?? after),
    resetRequired: body.resetRequired === true,
  };
}

function cursorAfter(a: string, b: string): boolean {
  try {
    return BigInt(a) > BigInt(b);
  } catch {
    return false;
  }
}

async function resetScopeQueries(client: QueryClient, scope: SyncScope): Promise<void> {
  const queryKey = ["rpc", scope.type === "organization" ? "org" : "user", scope.id];
  await client.cancelQueries({ queryKey });
  client.removeQueries({
    queryKey,
    predicate: (query) => query.getObserversCount() === 0,
  });
  // Active observers are reset and refetched; they never retain a value older
  // than the feed retention window.
  await client.resetQueries({ queryKey });
}

export async function applySyncResponse(
  client: QueryClient,
  scope: SyncScope,
  previousCursor: string,
  response: SyncChangesResponse,
): Promise<string> {
  const highWaterCursor = /^\d+$/.test(response.highWaterCursor)
    ? response.highWaterCursor
    : previousCursor;
  const lastChangeCursor = response.changes.at(-1)?.cursor;
  const processedCursor =
    !response.resetRequired && response.changes.length >= 500 && lastChangeCursor && /^\d+$/.test(lastChangeCursor)
      ? lastChangeCursor
      : highWaterCursor;
  if (response.resetRequired) {
    await resetScopeQueries(client, scope);
  } else if (response.changes.length > 0 || cursorAfter(highWaterCursor, previousCursor)) {
    if (scope.type === "organization") {
      await invalidateOrganizationScope(client, scope.id);
    } else {
      await invalidateUserScope(client, scope.id);
    }
  }
  setTabSyncCursor(scope.type, scope.id, processedCursor);
  return processedCursor;
}

/**
 * Drain all pages that existed at the first high-water mark. A notification is
 * only a hint; this ordered cursor replay is the correctness path.
 */
export async function catchUpScope(
  client: QueryClient,
  scope: SyncScope,
  signal?: AbortSignal,
): Promise<string> {
  let cursor = getTabSyncCursor(scope.type, scope.id);
  for (let page = 0; page < 100; page += 1) {
    const response = await fetchSyncChanges(scope, cursor, signal);
    const nextCursor = await applySyncResponse(client, scope, cursor, response);
    if (nextCursor === cursor || response.changes.length < 500) return nextCursor;
    cursor = nextCursor;
  }
  return cursor;
}

export function syncWebSocketUrl(scope: SyncScope): string {
  const url = new URL(syncUrl("/sync/connect", scope));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}
