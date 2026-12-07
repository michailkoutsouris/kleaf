// Notices of what agents change through the local connector. An agent's change is
// announced once it commits; the History entries such changes wrote are gathered
// for a moment, then handed on grouped by agent, each entry once. main.ts gives
// them to every window (a toast, kept in the notification history) and, while no
// kleaf window has the focus, to the operating system as a notification.
import type { AgentActivity } from "../src/lib/activity-labels";

type Change = { rpc: string; changeSource: string };

/** A History entry as activity.list gives it. */
export type ActivityEntry = {
  id: string;
  createdAt: number;
  changeSource: string | null;
  action: string;
  entityType: string;
  entityLabel: string | null;
};

/** How far before its announcement a change's History entries may have been written. */
const LOOK_BACK_MS = 10_000;

export function createAgentNotice({
  entries,
  deliver,
  waitMs = 400,
  now = Date.now,
}: {
  /** The newest History entries, newest first. */
  entries: () => Promise<ActivityEntry[]>;
  deliver: (activity: AgentActivity) => void;
  waitMs?: number;
  now?: () => number;
}) {
  const seen = new Set<string>();
  let since: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue = Promise.resolve();

  const flush = async () => {
    const from = since ?? now();
    since = null;
    const listed = await entries().catch(() => []);
    // Only ids from the last few seconds can come back, so a full set can start over.
    if (seen.size > 500) seen.clear();
    const byAgent = new Map<string, AgentActivity["changes"]>();
    for (const entry of [...listed].reverse()) {
      if (!entry.changeSource?.startsWith("mcp:") || entry.createdAt < from || seen.has(entry.id)) continue;
      seen.add(entry.id);
      const agent = entry.changeSource.slice(4);
      const { id, action, entityType, entityLabel } = entry;
      byAgent.set(agent, [...(byAgent.get(agent) ?? []), { id, action, entityType, entityLabel }]);
    }
    for (const [agent, changes] of byAgent) deliver({ agent, changes });
  };

  return {
    /** A change the local service announced. An agent's call announces the grants list too: that is no change to a record. */
    changed(change: Change) {
      if (!change.changeSource?.startsWith("mcp:") || change.rpc === "agentGrants.listGrants") return;
      const from = now() - LOOK_BACK_MS;
      since = since === null ? from : Math.min(since, from);
      timer ??= setTimeout(() => {
        timer = null;
        queue = queue.then(flush);
      }, waitMs);
    },
  };
}
