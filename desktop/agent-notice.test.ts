import { afterEach, describe, expect, it, vi } from "vitest";

import { agentActivityText } from "../src/shared/activity-labels";
import type { Translate } from "../src/shared/i18n-core";
import { createAgentNotice } from "./agent-notice";
import { message } from "./messages";

const entry = (id: string) => ({ id, action: "create", entityType: "customer", entityLabel: id });

afterEach(() => vi.useRealTimers());

describe("agent notices", () => {
  it("gathers an agent's changes for a moment and hands each on once, grouped by agent, oldest first", async () => {
    vi.useFakeTimers();
    const deliver = vi.fn();
    const notice = createAgentNotice({ deliver });

    notice.changed({ kind: "records", changeSource: "mcp:Claude", changes: [entry("1")] });
    notice.changed({ kind: "records", changeSource: "mcp:Cursor", changes: [entry("2")] });
    notice.changed({ kind: "records", changeSource: "mcp:Claude", changes: [entry("3")] });
    await vi.advanceTimersByTimeAsync(400);
    expect(deliver.mock.calls.map(([activity]) => activity)).toEqual([
      { agent: "Claude", changes: [entry("1"), entry("3")] },
      { agent: "Cursor", changes: [entry("2")] },
    ]);

    deliver.mockClear();
    notice.changed({ kind: "records", changeSource: "mcp:Claude", changes: [entry("4")] });
    await vi.advanceTimersByTimeAsync(400);
    expect(deliver.mock.calls.map(([activity]) => activity.changes.map((change: { id: string }) => change.id))).toEqual([["4"]]);
  });

  it("ignores the window's own changes, an agent's reads and a call that wrote no History", async () => {
    vi.useFakeTimers();
    const deliver = vi.fn();
    const notice = createAgentNotice({ deliver });
    notice.changed({ kind: "records", changeSource: "desktop", changes: [entry("1")] });
    notice.changed({ kind: "agents", changeSource: "mcp:Claude" });
    notice.changed({ kind: "records", changeSource: "mcp:Claude", changes: [] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("words a notice as History does, with at most three changes", () => {
    const t: Translate = (key, params) => message("en", key, params);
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
