// App-wide TanStack Query client. Server-authoritative data access: queries
// are stale-while-revalidate (fresh for 30s, refetched on focus). The cache
// lives in memory only: records are kept nowhere but the encrypted business
// file, so nothing of them reaches the browser profile on disk.
import { QueryClient } from "@tanstack/react-query";
import { desktop } from "@/lib/desktop";
import type { ChangeKind, RpcName } from "@/shared/rpc-catalogue";

const DAY_MS = 24 * 60 * 60 * 1000;

// The local service answers in-process: a failed call is the answer, not a
// dropped connection, so nothing is retried.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: DAY_MS, retry: false },
    mutations: { retry: false },
  },
});

/** The cache key of one RPC read: its module, function and arguments, so a module's reads share a prefix. */
export function rpcQueryKey(name: RpcName, args: Record<string, unknown> = {}) {
  const [module, fn] = name.split(".");
  return ["rpc", module, fn, args] as const;
}

/**
 * The one refresh rule. A committed change refreshes what the window shows:
 * records refresh every read; a notification write only the notification
 * center (recording a toast must not refetch every page); an agent attaching,
 * calling or leaving only the grants list. Nothing keeps per-write lists.
 */
export function refreshAfterChange(kind: ChangeKind): void {
  const scope = kind === "notifications" ? ["notifications"] : kind === "agents" ? ["agentGrants"] : [];
  void queryClient.invalidateQueries({ queryKey: ["rpc", ...scope] });
}

// The local service announces every commit, from any window or agent; nothing polls.
desktop?.onChanged((change) => refreshAfterChange(change?.kind ?? "records"));
