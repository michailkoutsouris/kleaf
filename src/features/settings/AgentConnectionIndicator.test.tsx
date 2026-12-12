import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentConnectionIndicator } from "./AgentConnectionIndicator";
import type { AgentGrant } from "./agent-grants-storage";
import { queryClient } from "@/lib/query-client";
import type { KleafDesktop } from "@/shared/desktop-contract";

afterEach(() => queryClient.clear());

/** The indicator once the connector has said whether it listens and the local service has listed `grants`. */
async function indicator(on: boolean, grants: Array<Pick<AgentGrant, "agentName" | "enabled" | "connected"> & { lastUsedAt?: number }>) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(grants)));
  const api = { localConnector: vi.fn(async () => ({ on })) } as unknown as KleafDesktop;
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AgentConnectionIndicator api={api} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(queryClient.getQueryData(["rpc", "agentGrants", "listGrants", {}])).toBeDefined());
  await waitFor(() => expect(api.localConnector).toHaveBeenCalled());
  return view;
}

describe("the top bar's agent indicator", () => {
  it("is absent until agents are set up on this computer", async () => {
    const { container } = await indicator(false, []);
    expect(container).toBeEmptyDOMElement();
  });

  it("says the local connector is off when a grant exists but nothing listens", async () => {
    await indicator(false, [{ agentName: "Claude Code", enabled: true, connected: false }]);
    expect(await screen.findByRole("button", { name: "MCP off" })).toHaveAttribute("data-state", "off");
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
});
