import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { AgentAccessSettingsCard } from "@/components/settings/AgentAccessSettingsCard";
import type { KleafDesktop } from "@/lib/desktop";

const createAgentGrantMock = vi.hoisted(() => vi.fn());
const revokeAgentGrantMock = vi.hoisted(() => vi.fn());
const updateAgentGrantMock = vi.hoisted(() => vi.fn());
const grants = vi.hoisted(() => [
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
]);

vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: grants, isPending: false }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/agent-grants-storage", () => ({
  createAgentGrant: (...args: unknown[]) => createAgentGrantMock(...args),
  revokeAgentGrant: (...args: unknown[]) => revokeAgentGrantMock(...args),
  updateAgentGrant: (...args: unknown[]) => updateAgentGrantMock(...args),
  AGENT_AREAS: ["sales", "stock", "purchasing", "schedule", "workshop", "stays", "business"],
}));

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
});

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
    createAgentGrantMock.mockResolvedValue({ id: "AGT-TEST0002", agentName: "Cursor", clientLabel: null, createdAt: "", token: "kleaf_shown_once" });
    render(<AgentAccessSettingsCard api={api} />);

    await user.click(screen.getByRole("button", { name: "Create agent grant" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/The agent decides what it does with the data it reads, including sending it to an online AI service\./),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Agent name"), "Cursor");
    await user.click(within(dialog).getByRole("button", { name: "Create grant" }));

    expect(createAgentGrantMock).toHaveBeenCalledWith("Cursor", "cursor");
    expect(await screen.findByText("kleaf_shown_once")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy token" }));
    expect(api.copyText).toHaveBeenCalledWith("kleaf_shown_once");

    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("kleaf_shown_once")).not.toBeInTheDocument();
  });

  it("picks the agent's logo from its name until one is picked by hand, and keeps it with the grant", async () => {
    const user = userEvent.setup();
    createAgentGrantMock.mockResolvedValue({ id: "AGT-TEST0004", agentName: "Helper", clientLabel: null, createdAt: "", token: "kleaf_icon" });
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

    expect(createAgentGrantMock).toHaveBeenCalledWith("Cursor", "gemini");
  });

  it("sets an agent up with the MCP configuration, or one setup prompt that carries the token and the skill", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop({ on: true, bridgePath: "/Applications/kleaf.app/kleaf-mcp" });
    createAgentGrantMock.mockResolvedValue({ id: "AGT-TEST0003", agentName: "Codex", clientLabel: null, createdAt: "", token: "kleaf_setup_token" });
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
    updateAgentGrantMock.mockResolvedValue(undefined);
    render(<AgentAccessSettingsCard api={fakeDesktop()} />);
    const agent = within(screen.getByRole("group", { name: "Claude Desktop" }));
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
    expect(updateAgentGrantMock).toHaveBeenLastCalledWith("AGT-TEST0001", { canChange: true });
    await user.click(toggle("Claude Desktop is on"));
    expect(updateAgentGrantMock).toHaveBeenLastCalledWith("AGT-TEST0001", { enabled: false });
    // An area is added to the ones already on, in the order the page lists them.
    await user.click(toggle("Claude Desktop: Sales and customers"));
    expect(updateAgentGrantMock).toHaveBeenLastCalledWith("AGT-TEST0001", { areas: ["sales", "stock"] });
    await user.click(toggle("Claude Desktop: Catalog and stock"));
    expect(updateAgentGrantMock).toHaveBeenLastCalledWith("AGT-TEST0001", { areas: [] });
  });

  it("lists each grant with the client it reported as a label, and revokes it", async () => {
    const user = userEvent.setup();
    revokeAgentGrantMock.mockResolvedValue(undefined);
    render(<AgentAccessSettingsCard api={fakeDesktop()} />);

    expect(screen.getByText("Claude Desktop")).toBeInTheDocument();
    expect(screen.getByText(/claude-ai 0\.14\.1/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Claude Desktop" }));
    await user.click(screen.getByRole("button", { name: "Revoke Claude Desktop" }));
    // Revoking is confirmed first.
    expect(revokeAgentGrantMock).not.toHaveBeenCalled();
    await holdToConfirm(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Hold to revoke" }));

    expect(revokeAgentGrantMock).toHaveBeenCalledWith("AGT-TEST0001");
  });
});
