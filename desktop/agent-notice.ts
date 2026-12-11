// Notices of what agents change through the local connector. An agent's change is
// announced once it commits, with the History entries it wrote; changes that come
// in a burst are gathered for a moment and handed on grouped by agent. main.ts
// gives them to every window (a toast, kept in the notification history) and,
// while no kleaf window has the focus, to the operating system as a notification.
import type { AgentActivity } from "../src/shared/desktop-contract";
import { changeSourceAgent } from "../src/shared/agent-access";
import type { LocalChange } from "../service/src/local/service";

export function createAgentNotice({
  deliver,
  waitMs = 400,
}: {
  deliver: (activity: AgentActivity) => void;
  waitMs?: number;
}) {
  const byAgent = new Map<string, AgentActivity["changes"]>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    timer = null;
    const gathered = [...byAgent];
    byAgent.clear();
    for (const [agent, changes] of gathered) deliver({ agent, changes });
  };

  return {
    /** A change the local service announced. Only an agent's change to records is told. */
    changed(change: LocalChange) {
      const agent = changeSourceAgent(change.changeSource);
      if (change.kind !== "records" || !agent || !change.changes?.length) return;
      byAgent.set(agent, [...(byAgent.get(agent) ?? []), ...change.changes]);
      timer ??= setTimeout(flush, waitMs);
    },
  };
}
