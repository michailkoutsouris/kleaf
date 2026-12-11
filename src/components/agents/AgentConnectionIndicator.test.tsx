import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AgentConnectionIndicator } from "@/components/agents/AgentConnectionIndicator";
import type { AgentActivity } from "@/shared/desktop-contract";
import type { KleafDesktop } from "@/shared/desktop-contract";

const grants = vi.hoisted(() => ({ rows: [] as Array<{ agentName: string; enabled: boolean; connected: boolean; lastUsedAt?: number }> }));
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: grants.rows, dataUpdatedAt: 1 }) }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

async function indicator(on: boolean, rows: typeof grants.rows, extra: Partial<KleafDesktop> = {}) {
  grants.rows = rows;
  const api = { localConnector: vi.fn(async () => ({ on })), onAgentActivity: () => () => {}, ...extra } as unknown as KleafDesktop;
  const view = render(
    <MemoryRouter>
      <AgentConnectionIndicator api={api} />
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(api.localConnector).toHaveBeenCalled());
  await Promise.resolve();
  return view;
}

describe("the top bar's agent indicator", () => {
  it("is absent until agents are set up on this computer", async () => {
    const { container } = await indicator(false, []);
    expect(container).toBeEmptyDOMElement();
  });

  it("says the local connector is off when a grant exists but nothing listens", async () => {
    await indicator(false, [{ agentName: "Claude Code", enabled: true, connected: false }]);
    expect(screen.getByRole("button", { name: "MCP off" })).toHaveAttribute("data-state", "off");
  });

  it("says no agent is connected while the connector listens to nobody", async () => {
    await indicator(true, [{ agentName: "Claude Code", enabled: true, connected: false }]);
    expect(await screen.findByRole("button", { name: "MCP ready" })).toHaveAttribute("data-state", "idle");
  });

  it("names the agents attached this moment, and leaves out one that is turned off", async () => {
    await indicator(true, [
      { agentName: "Claude Code", enabled: true, connected: true },
      { agentName: "Codex", enabled: true, connected: false },
      { agentName: "Cursor", enabled: false, connected: true },
    ]);
    expect(await screen.findByRole("button", { name: "MCP: Claude Code" })).toHaveAttribute("data-state", "connected");
  });

  it("keeps naming the agent last used, and how long ago, after it detaches", async () => {
    await indicator(true, [
      { agentName: "Claude Code", enabled: true, connected: false, lastUsedAt: Date.now() - 60 * 60_000 },
      { agentName: "Codex", enabled: true, connected: false, lastUsedAt: Date.now() - 5 * 60_000 },
    ]);
    const button = await screen.findByRole("button", { name: /^MCP: Codex · 5 min/ });
    expect(button).toHaveAttribute("data-state", "idle");
  });

  it("pulses while an agent's calls come in", async () => {
    await indicator(true, [{ agentName: "Codex", enabled: true, connected: false, lastUsedAt: Date.now() - 2000 }]);
    expect(await screen.findByRole("button", { name: /^MCP: Codex/ })).toHaveAttribute("data-state", "working");
  });

  it("turns what an agent changed into a toast that History keeps once", async () => {
    let deliver: (activity: AgentActivity) => void = () => {};
    await indicator(true, [{ agentName: "Codex", enabled: true, connected: true }], {
      onAgentActivity: (callback) => {
        deliver = callback;
        return () => {};
      },
    });
    deliver({ agent: "Codex", changes: [{ id: "ACT-1", action: "create", entityType: "customer", entityLabel: "Maria" }] });
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Codex made a change", history: { source: "toast", dedupeKey: "agent:ACT-1" } }),
    );
  });
});
