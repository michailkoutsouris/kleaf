// Notices of what agents change through the local connector. An agent's change is
// announced once it commits; the History entries such changes wrote are gathered
// for a moment, then handed on grouped by agent, each entry once. main.ts gives
// them to every window (a toast, kept in the notification history) and, while no
// kleaf window has the focus, to the operating system as a notification.
import type { AgentActivity } from "../src/lib/activity-labels";
import { changeSourceAgent } from "../src/shared/agent-access";
import type { ChangeKind } from "../src/shared/rpc-catalogue";
import type { RpcResult } from "../service/src/routes/registry";

type Change = { kind: ChangeKind; changeSource: string };

/** A History entry as activity.list gives it. */
export type ActivityEntry = Pick<
  RpcResult<"activity.list">["entries"][number],
  "id" | "createdAt" | "changeSource" | "action" | "entityType" | "entityLabel"
>;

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
      const agent = changeSourceAgent(entry.changeSource);
      if (!agent || entry.createdAt < from || seen.has(entry.id)) continue;
      seen.add(entry.id);
      const { id, action, entityType, entityLabel } = entry;
      byAgent.set(agent, [...(byAgent.get(agent) ?? []), { id, action, entityType, entityLabel }]);
    }
    for (const [agent, changes] of byAgent) deliver({ agent, changes });
  };

  return {
    /** A change the local service announced. Only an agent's change to records is told. */
    changed(change: Change) {
      if (change.kind !== "records" || !changeSourceAgent(change.changeSource)) return;
      const from = now() - LOOK_BACK_MS;
      since = since === null ? from : Math.min(since, from);
      timer ??= setTimeout(() => {
        timer = null;
        queue = queue.then(flush);
      }, waitMs);
    },
  };
}
