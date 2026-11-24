// App-wide TanStack Query client. Server-authoritative data access: queries
// are stale-while-revalidate (fresh for 30s, refetched on focus), the cache is
// persisted to IndexedDB so reloads paint instantly from cache and revalidate
// in the background.
import { QueryClient } from "@tanstack/react-query";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import type { PersistQueryClientOptions } from "@tanstack/react-query-persist-client";
import { del, get, set } from "idb-keyval";
import { APP_VERSION } from "@/lib/version";
import { RpcAuthUnavailableError, RpcError, getRpcScope } from "@/lib/rpc-client";
import { isDatabaseCapacityOutageActive } from "@/lib/database-capacity";
import { desktop } from "@/lib/desktop";

const DAY_MS = 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: DAY_MS,
      refetchOnWindowFocus: () => !isDatabaseCapacityOutageActive(),
      retry: (failureCount, error) => {
        if (error instanceof RpcAuthUnavailableError) return false;
        if (error instanceof RpcError && !error.retryable) return false;
        return failureCount < 1;
      },
    },
    mutations: {
      // A transport retry replays the SAME clientMutationId (rpc-hooks stamps
      // it into the variables before the first attempt), so the Worker's
      // mutation receipts dedupe it. Session-expired errors never retry.
      retry: (failureCount, error) => {
        if (error instanceof RpcAuthUnavailableError && error.sessionExpired) {
          return false;
        }
        if (error instanceof RpcError && !error.retryable) return false;
        return failureCount < 1;
      },
    },
  },
});

// A change committed in any window (or by an agent) refreshes what this window
// shows. The local service announces it after the commit; nothing polls.
desktop?.onChanged(() => void queryClient.invalidateQueries({ queryKey: ["rpc"] }));

const randomId = (prefix: string) => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

const TAB_ID_KEY = "korvin-query-tab-id";
const LAST_PARTITION_KEY = "korvin-query-last-partition";

function readSession(key: string): string | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Browsers may disable storage; the in-memory query cache still works.
  }
}

const tabId = readSession(TAB_ID_KEY) ?? randomId("tab");
writeSession(TAB_ID_KEY, tabId);
let cachePartition = readSession(LAST_PARTITION_KEY) ?? "anonymous";

function storageKey(base: string): string {
  return `${base}:${tabId}:${cachePartition}`;
}

const persister = createAsyncStoragePersister({
  storage: {
    getItem: async (key: string) => (await get<string>(storageKey(key))) ?? null,
    setItem: (key: string, value: string) => set(storageKey(key), value),
    removeItem: (key: string) => del(storageKey(key)),
  },
  key: "lmkorvin-query-cache",
  throttleTime: 1_000,
});

/** Scope future persisted snapshots to this tab + authenticated user + org. */
export function configureQueryCacheScope(input: {
  userId?: string | null;
  organizationId?: string | null;
}): void {
  const next = input.userId
    ? `user:${input.userId}:org:${input.organizationId ?? "none"}`
    : "anonymous";
  if (next === cachePartition) return;
  cachePartition = next;
  writeSession(LAST_PARTITION_KEY, next);
}

export type ScopeInvalidationOptions = { remove?: boolean };

/** Cancel old requests, then invalidate every query in an organization scope. */
export async function invalidateOrganizationScope(
  client: QueryClient,
  organizationId: string,
  options: ScopeInvalidationOptions = {},
): Promise<void> {
  const queryKey = ["rpc", "org", organizationId] as const;
  await client.cancelQueries({ queryKey });
  if (options.remove) {
    client.removeQueries({ queryKey });
    return;
  }
  await client.invalidateQueries({ queryKey, refetchType: "active" });
}

export async function invalidateUserScope(
  client: QueryClient,
  userId: string,
  options: ScopeInvalidationOptions = {},
): Promise<void> {
  const queryKey = ["rpc", "user", userId] as const;
  await client.cancelQueries({ queryKey });
  if (options.remove) {
    client.removeQueries({ queryKey });
    return;
  }
  await client.invalidateQueries({ queryKey, refetchType: "active" });
}

function cursorKey(scopeType: "organization" | "user", scopeId: string): string {
  return `korvin-sync-cursor:${scopeType}:${scopeId}`;
}

/** Cursors deliberately live in sessionStorage: another tab has another cache. */
export function getTabSyncCursor(
  scopeType: "organization" | "user",
  scopeId: string,
): string {
  const value = readSession(cursorKey(scopeType, scopeId));
  return value && /^\d+$/.test(value) ? value : "0";
}

export function setTabSyncCursor(
  scopeType: "organization" | "user",
  scopeId: string,
  cursor: string,
): void {
  if (/^\d+$/.test(cursor)) writeSession(cursorKey(scopeType, scopeId), cursor);
}

/** Invalidate all argument variants for the given RPC names in the active scope.
 *  Non-hook variant for plain async mutation functions outside React. */
export function invalidateRpc(names: readonly unknown[]): void {
  const scope = getRpcScope();
  for (const name of names) {
    void queryClient.invalidateQueries({
      predicate: (query) =>
        rpcQueryMatchesName(query.queryKey, String(name)) &&
        rpcQueryMatchesActiveScope(query.queryKey, scope),
    });
  }
}

function rpcQueryMatchesName(queryKey: readonly unknown[], name: string): boolean {
  if (queryKey[0] !== "rpc") return false;
  if (queryKey[1] === "org" || queryKey[1] === "user") {
    return queryKey[3] === name;
  }
  // Compatibility for caches/tests created before scope-first keys shipped.
  return queryKey[1] === name;
}

function rpcQueryMatchesActiveScope(
  queryKey: readonly unknown[],
  scope: { organizationId: string | null; userId: string | null },
): boolean {
  // Keys made without a scope (there is no sign-in) use "none", like rpc-hooks.
  if (queryKey[1] === "org") return queryKey[2] === (scope.organizationId ?? "none");
  if (queryKey[1] === "user") return queryKey[2] === (scope.userId ?? "none");
  return true;
}

function activeRpcNameFilter(name: unknown) {
  const scope = getRpcScope();
  return {
    predicate: (query: { queryKey: readonly unknown[] }) =>
      rpcQueryMatchesName(query.queryKey, String(name)) &&
      rpcQueryMatchesActiveScope(query.queryKey, scope),
  };
}

// ── Write-through cache priming ──────────────────────────────────────────────
// After a mutation resolves, the server's returned row is upserted straight
// into the cached query data so the UI updates the moment the dialog closes —
// the background refetch triggered by invalidateRpc then reconciles ordering
// and server-computed fields (metrics, totals). This is ephemeral TanStack
// cache priming from the server's own response, NOT a local-first store: the
// next refetch always wins.

// Accepts any object row (typed domain interfaces like Supplier/Bill don't
// structurally satisfy Record<string, unknown>, so the public API takes `object`
// and treats it as an untyped bag internally).
type CachedRow = Record<string, unknown>;

function asRow(row: object): CachedRow {
  return row as CachedRow;
}

// Rows may carry an internal `id`, a `publicId`, or both (raw worker rows
// spread the DB row). Two rows are the same entity if ANY identity key
// overlaps, and removals match by either key.
function rowKeysOf(row: unknown): string[] {
  if (!row || typeof row !== "object") return [];
  const keys: string[] = [];
  const id = (row as { id?: unknown }).id;
  const publicId = (row as { publicId?: unknown }).publicId;
  if (id !== undefined && id !== null) keys.push(String(id));
  if (publicId !== undefined && publicId !== null) keys.push(String(publicId));
  return keys;
}

function rowMatchesKey(row: unknown, key: string): boolean {
  return rowKeysOf(row).includes(key);
}

function rowsShareIdentity(a: unknown, b: unknown): boolean {
  const aKeys = rowKeysOf(a);
  return aKeys.length > 0 && rowKeysOf(b).some((k) => aKeys.includes(k));
}

function upsertIntoList(list: unknown[], row: CachedRow): unknown[] {
  if (rowKeysOf(row).length === 0) return list;
  const index = list.findIndex((entry) => rowsShareIdentity(entry, row));
  if (index === -1) return [row, ...list];
  const next = [...list];
  next[index] = { ...(list[index] as CachedRow), ...row };
  return next;
}

/** Upsert a row into every cached ARRAY result for an RPC list query. */
export function upsertRpcListRow(name: unknown, row: object): void {
  queryClient.setQueriesData<unknown>(
    activeRpcNameFilter(name),
    (old) => (Array.isArray(old) ? upsertIntoList(old, asRow(row)) : old),
  );
}

/** Remove a row (by id/publicId) from every cached ARRAY result. */
export function removeRpcListRow(name: unknown, id: unknown): void {
  const key = String(id);
  queryClient.setQueriesData<unknown>(
    activeRpcNameFilter(name),
    (old) => {
      if (!Array.isArray(old)) return old;
      const next = old.filter((entry) => !rowMatchesKey(entry, key));
      return next.length === old.length ? old : next;
    },
  );
}

/** Upsert a row into an array FIELD of cached pageData objects. */
export function upsertRpcPageRow(
  name: unknown,
  field: string,
  row: object,
): void {
  queryClient.setQueriesData<unknown>(
    activeRpcNameFilter(name),
    (old) => {
      if (!old || typeof old !== "object" || Array.isArray(old)) return old;
      const page = old as Record<string, unknown>;
      if (!Array.isArray(page[field])) return old;
      return { ...page, [field]: upsertIntoList(page[field] as unknown[], asRow(row)) };
    },
  );
}

/** Remove a row (by id/publicId) from an array FIELD of cached pageData. */
export function removeRpcPageRow(
  name: unknown,
  field: string,
  id: unknown,
): void {
  const key = String(id);
  queryClient.setQueriesData<unknown>(
    activeRpcNameFilter(name),
    (old) => {
      if (!old || typeof old !== "object" || Array.isArray(old)) return old;
      const page = old as Record<string, unknown>;
      const list = page[field];
      if (!Array.isArray(list)) return old;
      const next = list.filter((entry) => !rowMatchesKey(entry, key));
      return next.length === list.length ? old : { ...page, [field]: next };
    },
  );
}

// The desktop app keeps records only in the encrypted business file: its query
// cache never reaches disk, and a lock (a reload) leaves nothing to restore.
const memoryOnly: typeof persister = {
  persistClient: async () => {},
  restoreClient: async () => undefined,
  removeClient: async () => {},
};

export const queryPersistOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
  persister: desktop ? memoryOnly : persister,
  maxAge: DAY_MS,
  // Version-bust the persisted cache on deploys so schema changes in query
  // payloads never hydrate stale shapes.
  buster: APP_VERSION,
  dehydrateOptions: {
    shouldDehydrateQuery: (query) => query.state.status === "success",
  },
};
