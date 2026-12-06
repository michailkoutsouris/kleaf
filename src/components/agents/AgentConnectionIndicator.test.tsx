import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AgentConnectionIndicator } from "@/components/agents/AgentConnectionIndicator";
import type { KorvinDesktop } from "@/lib/desktop";

const grants = vi.hoisted(() => ({ rows: [] as Array<{ agentName: string; enabled: boolean; connected: boolean }> }));
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: grants.rows, dataUpdatedAt: 1 }) }));

async function indicator(on: boolean, rows: typeof grants.rows) {
  grants.rows = rows;
  const api = { localConnector: vi.fn(async () => ({ on })) } as unknown as KorvinDesktop;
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
    expect(screen.getByRole("button", { name: "Agents. The local connector is off" })).toHaveAttribute("data-state", "off");
  });

  it("says no agent is connected while the connector listens to nobody", async () => {
    await indicator(true, [{ agentName: "Claude Code", enabled: true, connected: false }]);
    expect(await screen.findByRole("button", { name: "Agents. No agent is connected" })).toHaveAttribute("data-state", "idle");
  });

  it("names the agents attached this moment, and leaves out one that is turned off", async () => {
    await indicator(true, [
      { agentName: "Claude Code", enabled: true, connected: true },
      { agentName: "Codex", enabled: true, connected: false },
      { agentName: "Cursor", enabled: false, connected: true },
    ]);
    expect(await screen.findByRole("button", { name: "Agents. Connected: Claude Code" })).toHaveAttribute("data-state", "connected");
  });
});
