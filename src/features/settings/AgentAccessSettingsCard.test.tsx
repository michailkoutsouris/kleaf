import { QueryClientProvider } from "@tanstack/react-query";
import { render as renderUi, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { AgentAccessSettingsCard } from "./AgentAccessSettingsCard";
import { queryClient } from "@/lib/query-client";
import type { KleafDesktop } from "@/shared/desktop-contract";

const grants = [
  {
    id: "AGT-TEST0001",
    agentName: "Claude Desktop",
    clientLabel: "claude-ai 0.14.1",
    lastUsedAt: null,
    createdAt: "2026-11-20T10:00:00.000Z",
    enabled: true,
    canRead: true,
    canChange: false,
    canSeePrices: false,
    areas: ["stock"],
    changesToday: 3,
    changesTotal: 14,
  },
];

/** The local service: it lists `grants`, answers a new grant with `created`, and keeps every write in `writes`. */
let created: Record<string, unknown> | null = null;
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  created = null;
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "agentGrants.listGrants") return Response.json(grants);
      const { clientMutationId: _, ...args } = JSON.parse(String(init.body));
      writes.push({ rpc, args });
      return Response.json(rpc === "agentGrants.createGrant" ? created : null);
    }),
  );
});
afterEach(() => queryClient.clear());

const render = (ui: ReactNode) => renderUi(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
/** The arguments of the last write sent to `rpc`. */
const lastWrite = (rpc: string) => writes.filter((write) => write.rpc === rpc).at(-1)?.args;

/** The preload API (desktop/preload.ts) with the local connector as given. */
function fakeDesktop(state: { on: boolean; bridgePath?: string } = { on: false }) {
  return {
    localConnector: vi.fn(async () => state),
    setLocalConnector: vi.fn(async () => ({ status: 200, body: null })),
    copyText: vi.fn(async () => undefined),
  } as unknown as KleafDesktop & Record<"setLocalConnector" | "copyText", ReturnType<typeof vi.fn>>;
}

describe("Agent access settings", () => {
  it("keeps the local connector off until it is turned on", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop();
    render(<AgentAccessSettingsCard api={api} />);

    const connector = screen.getByRole("switch", { name: "Local connector" });
    await waitFor(() => expect(connector).toBeEnabled());
    expect(connector).not.toBeChecked();
    await user.click(connector);

    expect(api.setLocalConnector).toHaveBeenCalledWith(true);
    await waitFor(() => expect(connector).toBeChecked());
  });

  it("asks for the agent's name, warns what the agent may do with the data, and shows the token only once", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop({ on: true });
    created = ({ id: "AGT-TEST0002", agentName: "Cursor", clientLabel: null, createdAt: "", token: "kleaf_shown_once" });
    render(<AgentAccessSettingsCard api={api} />);

    await user.click(screen.getByRole("button", { name: "Create agent grant" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/The agent decides what it does with the data it reads, including sending it to an online AI service\./),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Agent name"), "Cursor");
    await user.click(within(dialog).getByRole("button", { name: "Create grant" }));

    await waitFor(() => expect(lastWrite("agentGrants.createGrant")).toEqual({ agentName: "Cursor", icon: "cursor" }));
    expect(await screen.findByText("kleaf_shown_once")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy token" }));
    expect(api.copyText).toHaveBeenCalledWith("kleaf_shown_once");

    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("kleaf_shown_once")).not.toBeInTheDocument();
  });

  it("picks the agent's logo from its name until one is picked by hand, and keeps it with the grant", async () => {
    const user = userEvent.setup();
    created = ({ id: "AGT-TEST0004", agentName: "Helper", clientLabel: null, createdAt: "", token: "kleaf_icon" });
    render(<AgentAccessSettingsCard api={fakeDesktop({ on: true })} />);
    await user.click(screen.getByRole("button", { name: "Create agent grant" }));
    const dialog = within(screen.getByRole("dialog"));
    const logo = dialog.getByRole("combobox", { name: "Agent icon" });
    const shown = () => logo.querySelector("[data-agent-icon]")?.getAttribute("data-agent-icon");

    expect(shown()).toBe("other");
    await user.type(dialog.getByLabelText("Agent name"), "Claude Code");
    expect(shown()).toBe("claude");
    await user.click(logo);
    await user.click(screen.getByRole("option", { name: "Gemini" }));
    await user.clear(dialog.getByLabelText("Agent name"));
    await user.type(dialog.getByLabelText("Agent name"), "Cursor");
    expect(shown()).toBe("gemini");
    await user.click(dialog.getByRole("button", { name: "Create grant" }));

    await waitFor(() => expect(lastWrite("agentGrants.createGrant")).toEqual({ agentName: "Cursor", icon: "gemini" }));
  });

  it("sets an agent up with the MCP configuration, or one setup prompt that carries the token and the skill", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop({ on: true, bridgePath: "/Applications/kleaf.app/kleaf-mcp" });
    created = ({ id: "AGT-TEST0003", agentName: "Codex", clientLabel: null, createdAt: "", token: "kleaf_setup_token" });
    render(<AgentAccessSettingsCard api={api} />);

    const setUp = screen.getByRole("button", { name: "Set up MCP" });
    await waitFor(() => expect(setUp).toBeEnabled());
    await user.click(setUp);
    await user.type(within(screen.getByRole("dialog")).getByLabelText("Agent name"), "Codex");
    await user.click(screen.getByRole("button", { name: "Create grant" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Connect Codex" }));
    // Codex is picked from the agent's name, and its entry is TOML in ~/.codex/config.toml.
    const client = dialog.getByRole("combobox", { name: "MCP client" });
    expect(client).toHaveTextContent("Codex");
    expect(dialog.getByText(/~\/\.codex\/config\.toml/)).toBeInTheDocument();
    expect(dialog.getByText(/^\[mcp_servers\.kleaf\]/).textContent).toBe(
      ['[mcp_servers.kleaf]', 'command = "/Applications/kleaf.app/kleaf-mcp"', "args = []", 'env = { KLEAF_GRANT = "kleaf_setup_token" }'].join("\n"),
    );
    // VS Code takes its servers under "servers", each with its type.
    await user.click(client);
    await user.click(screen.getByRole("option", { name: "VS Code (GitHub Copilot)" }));
    expect(JSON.parse(dialog.getByText(/"servers"/).textContent!)).toEqual({
      servers: { kleaf: { type: "stdio", command: "/Applications/kleaf.app/kleaf-mcp", args: [], env: { KLEAF_GRANT: "kleaf_setup_token" } } },
    });
    await user.click(dialog.getByRole("button", { name: "Copy MCP configuration" }));
    expect(api.copyText).toHaveBeenLastCalledWith(expect.stringContaining('"type": "stdio"'));
    await user.click(dialog.getByRole("radio", { name: "Setup prompt" }));
    expect(dialog.getByRole("note")).toHaveTextContent("The token and the MCP setup then stay in that chat");
    await user.click(dialog.getByRole("button", { name: "Copy setup prompt" }));
    const prompt = String(api.copyText.mock.calls.at(-1)?.[0]);
    expect(prompt).toContain('"KLEAF_GRANT": "kleaf_setup_token"');
    expect(prompt).toContain("name: kleaf");
    // The skill alone stays a section of its own, under both ways to connect.
    expect(dialog.getByRole("button", { name: "Copy agent skill" })).toBeInTheDocument();
  });

  it("shows each agent's switches as the grant has them, and saves a switch the moment it is turned", async () => {
    const user = userEvent.setup();
    render(<AgentAccessSettingsCard api={fakeDesktop()} />);
    const agent = within(await screen.findByRole("group", { name: "Claude Desktop" }));
    const toggle = (name: string) => agent.getByRole("switch", { name });

    expect(agent.getByText(/Changes: 14, today 3/)).toBeInTheDocument();
    expect(toggle("Claude Desktop is on")).toBeChecked();
    // Folded at first: the header names the agent with its logo, from its name.
    const header = agent.getByRole("button", { name: "Claude Desktop" });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(header.querySelector("[data-agent-icon]")).toHaveAttribute("data-agent-icon", "claude");
    expect(agent.queryByRole("switch", { name: "Claude Desktop may read records" })).not.toBeInTheDocument();
    await user.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(agent.queryByText("What it may do")).not.toBeInTheDocument();
    expect(toggle("Claude Desktop may read records")).toBeChecked();
    expect(toggle("Claude Desktop may add and change records")).not.toBeChecked();
    expect(toggle("Claude Desktop may see prices")).not.toBeChecked();
    // No limits to set: a grant lasts until it is revoked, and nothing caps its changes.
    expect(agent.queryByText("Limits")).not.toBeInTheDocument();
    expect(agent.queryByRole("combobox")).not.toBeInTheDocument();
    // The areas are folded away under Advanced until it is opened.
    expect(agent.getByText("The parts of the business this agent reaches: 1 of 7 are on.")).toBeInTheDocument();
    expect(agent.queryByRole("switch", { name: "Claude Desktop: Catalog and stock" })).not.toBeInTheDocument();
    const advanced = agent.getByRole("button", { name: "Advanced settings for Claude Desktop" });
    expect(advanced).toHaveAttribute("aria-expanded", "false");
    await user.click(advanced);
    expect(advanced).toHaveAttribute("aria-expanded", "true");
    expect(toggle("Claude Desktop: Catalog and stock")).toBeChecked();
    expect(toggle("Claude Desktop: Sales and customers")).not.toBeChecked();

    await user.click(toggle("Claude Desktop may add and change records"));
    await waitFor(() => expect(lastWrite("agentGrants.updateGrant")).toEqual({ id: "AGT-TEST0001", ...{ canChange: true } }));
    await user.click(toggle("Claude Desktop is on"));
    await waitFor(() => expect(lastWrite("agentGrants.updateGrant")).toEqual({ id: "AGT-TEST0001", ...{ enabled: false } }));
    // An area is added to the ones already on, in the order the page lists them.
    await user.click(toggle("Claude Desktop: Sales and customers"));
    await waitFor(() => expect(lastWrite("agentGrants.updateGrant")).toEqual({ id: "AGT-TEST0001", ...{ areas: ["sales", "stock"] } }));
    await user.click(toggle("Claude Desktop: Catalog and stock"));
    await waitFor(() => expect(lastWrite("agentGrants.updateGrant")).toEqual({ id: "AGT-TEST0001", ...{ areas: [] } }));
  });

  it("lists each grant with the client it reported as a label, and revokes it", async () => {
    const user = userEvent.setup();
    render(<AgentAccessSettingsCard api={fakeDesktop()} />);

    expect(await screen.findByText("Claude Desktop")).toBeInTheDocument();
    expect(screen.getByText(/claude-ai 0\.14\.1/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Claude Desktop" }));
    await user.click(screen.getByRole("button", { name: "Revoke Claude Desktop" }));
    // Revoking is confirmed first.
    expect(writes).toEqual([]);
    await holdToConfirm(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Hold to revoke" }));

    await waitFor(() => expect(lastWrite("agentGrants.revokeGrant")).toEqual({ id: "AGT-TEST0001" }));
  });
});
