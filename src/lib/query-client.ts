// App-wide TanStack Query client. Server-authoritative data access: queries
// are stale-while-revalidate (fresh for 30s, refetched on focus). The cache
// lives in memory only: records are kept nowhere but the encrypted business
// file, so nothing of them reaches the browser profile on disk.
import { QueryClient } from "@tanstack/react-query";
import { RpcError, rpcApi } from "@/lib/rpc-client";
import { desktop } from "@/lib/desktop";

const DAY_MS = 24 * 60 * 60 * 1000;

// An error the local service marks not retryable (a refusal) is not retried.
const retry = (failureCount: number, error: unknown) =>
  !(error instanceof RpcError && !error.retryable) && failureCount < 1;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: DAY_MS, retry },
    // A transport retry replays the SAME clientMutationId (rpc-hooks stamps
    // it into the variables before the first attempt), so the local service's
    // mutation receipts dedupe it.
    mutations: { retry },
  },
});

// A change committed in any window (or by an agent) refreshes what this window
// shows. The local service announces it after the commit; nothing polls. A
// notification write refreshes only the notification center: recording a toast
// or the attention feed must not refetch (and re-sync) every page.
desktop?.onChanged((change) =>
  change?.rpc.startsWith("notifications.")
    ? invalidateRpc([rpcApi.notifications.list, rpcApi.notifications.unreadCount])
    : change?.rpc === String(rpcApi.agentGrants.listGrants) // an agent attached or left, or the connector turned: no record changed
      ? invalidateRpc([rpcApi.agentGrants.listGrants])
      : invalidateAllRpc(),
);

/** Refreshes every RPC query, for a change that can touch any module. */
export function invalidateAllRpc(): void {
  void queryClient.invalidateQueries({ queryKey: ["rpc"] });
}

/** Invalidate all argument variants for the given RPC names.
 *  Non-hook variant for plain async mutation functions outside React. */
export function invalidateRpc(names: readonly unknown[]): void {
  for (const name of names) void queryClient.invalidateQueries({ queryKey: ["rpc", String(name)] });
}

/** Every cached argument variant of one RPC. */
const rpcNameFilter = (name: unknown) => ({ queryKey: ["rpc", String(name)] });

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
    rpcNameFilter(name),
    (old) => (Array.isArray(old) ? upsertIntoList(old, asRow(row)) : old),
  );
}

/** Remove a row (by id/publicId) from every cached ARRAY result. */
export function removeRpcListRow(name: unknown, id: unknown): void {
  const key = String(id);
  queryClient.setQueriesData<unknown>(
    rpcNameFilter(name),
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
    rpcNameFilter(name),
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
    rpcNameFilter(name),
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
