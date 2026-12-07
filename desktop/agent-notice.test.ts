import { afterEach, describe, expect, it, vi } from "vitest";

import { agentActivityText } from "../src/lib/activity-labels";
import { createAgentNotice, type ActivityEntry } from "./agent-notice";

const entry = (id: string, createdAt: number, changeSource: string | null, entityLabel = id): ActivityEntry => ({
  id,
  createdAt,
  changeSource,
  action: "create",
  entityType: "customer",
  entityLabel,
});

afterEach(() => vi.useRealTimers());

describe("agent notices", () => {
  it("gathers an agent's changes for a moment and hands each on once, grouped by agent, oldest first", async () => {
    vi.useFakeTimers({ now: 100_000 });
    let listed: ActivityEntry[] = [];
    const deliver = vi.fn();
    const notice = createAgentNotice({ entries: async () => listed, deliver });

    listed = [
      entry("4", 99_900, "mcp:Cursor"),
      entry("3", 99_800, "desktop"),
      entry("2", 99_700, "mcp:Claude"),
      entry("1", 99_600, "mcp:Claude"),
      entry("0", 80_000, "mcp:Claude"), // before this change: an older one, already told or from another run
    ];
    notice.changed({ rpc: "customers.upsertCustomer", changeSource: "mcp:Claude" });
    notice.changed({ rpc: "customers.upsertCustomer", changeSource: "mcp:Cursor" });
    await vi.advanceTimersByTimeAsync(400);
    expect(deliver.mock.calls.map(([activity]) => activity)).toEqual([
      { agent: "Claude", changes: [expect.objectContaining({ id: "1" }), expect.objectContaining({ id: "2" })] },
      { agent: "Cursor", changes: [expect.objectContaining({ id: "4" })] },
    ]);

    deliver.mockClear();
    listed = [entry("5", 100_500, "mcp:Claude"), ...listed];
    notice.changed({ rpc: "customers.upsertCustomer", changeSource: "mcp:Claude" });
    await vi.advanceTimersByTimeAsync(400);
    expect(deliver.mock.calls.map(([activity]) => activity.changes.map((change: { id: string }) => change.id))).toEqual([["5"]]);
  });

  it("ignores the window's own changes and an agent's reads, which only refresh the grants list", async () => {
    vi.useFakeTimers();
    const entries = vi.fn(async () => [entry("1", Date.now(), "mcp:Claude")]);
    const notice = createAgentNotice({ entries, deliver: vi.fn() });
    notice.changed({ rpc: "customers.upsertCustomer", changeSource: "desktop" });
    notice.changed({ rpc: "agentGrants.listGrants", changeSource: "mcp:Claude" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(entries).not.toHaveBeenCalled();
  });

  it("words a notice as History does, with at most three changes", () => {
    const t = (key: string) => key;
    const one = agentActivityText({ agent: "Claude", changes: [{ id: "1", action: "create", entityType: "customer", entityLabel: "Maria" }] }, t);
    expect(one).toEqual({ title: "Claude made a change", body: "Created · Customer · Maria" });
    const many = agentActivityText(
      {
        agent: "Claude",
        changes: ["a", "b", "c", "d", "e"].map((id) => ({ id, action: "update", entityType: "vehicle", entityLabel: id.toUpperCase() })),
      },
      t,
    );
    expect(many).toEqual({
      title: "Claude made 5 changes",
      body: "Updated · Vehicle · A; Updated · Vehicle · B; Updated · Vehicle · C; and 2 more",
    });
  });
});
