// How to add kleaf's MCP server to each common client (Settings > Agents > Set up MCP): a few
// steps and the exact text to paste, built from the bridge's command and its environment.
import type { AgentIconKey } from "./agent-icons";
import { t } from "@/lib/i18n";
import { MCP_SERVER_NAME } from "@/shared/connector";
import type { Platform } from "@/shared/desktop-contract";

export const MCP_CLIENTS = ["claude-desktop", "claude-code", "codex", "cursor", "vscode", "gemini", "windsurf", "other"] as const;
export type McpClient = (typeof MCP_CLIENTS)[number];

const CLIENTS: Record<McpClient, { name: string; icon: AgentIconKey }> = {
  "claude-desktop": { name: "Claude Desktop", icon: "claude" },
  "claude-code": { name: "Claude Code", icon: "claude" },
  codex: { name: "Codex", icon: "openai" },
  cursor: { name: "Cursor", icon: "cursor" },
  vscode: { name: "VS Code (GitHub Copilot)", icon: "copilot" },
  gemini: { name: "Gemini CLI", icon: "gemini" },
  windsurf: { name: "Windsurf", icon: "windsurf" },
  other: { name: "", icon: "other" },
};

export const clientName = (client: McpClient) => (client === "other" ? t("Other clients") : CLIENTS[client].name);
export const clientIcon = (client: McpClient) => CLIENTS[client].icon;

/** The client an agent's logo points to; Claude is Claude Code when its name says so. */
export function clientForAgent(icon: AgentIconKey, agentName: string): McpClient {
  if (icon === "claude") return /code/i.test(agentName) ? "claude-code" : "claude-desktop";
  return MCP_CLIENTS.find((client) => CLIENTS[client].icon === icon) ?? "other";
}

export type McpServer = { command: string; env: Record<string, string> };

/** The text to paste: the client's settings entry, or the command that adds it. */
export function clientSnippet(client: McpClient, { command, env }: McpServer): string {
  const entry = { command, args: [], env };
  const vars = Object.entries(env);
  switch (client) {
    case "vscode":
      return JSON.stringify({ servers: { [MCP_SERVER_NAME]: { type: "stdio", ...entry } } }, null, 2);
    case "codex": {
      // A JSON string is a valid TOML basic string, escapes and all (Windows paths).
      const toml = (value: string) => JSON.stringify(value);
      return [
        `[mcp_servers.${MCP_SERVER_NAME}]`,
        `command = ${toml(command)}`,
        "args = []",
        `env = { ${vars.map(([name, value]) => `${name} = ${toml(value)}`).join(", ")} }`,
      ].join("\n");
    }
    case "claude-code":
      // Double quotes are quotes in every shell (sh, PowerShell, cmd), unlike single quotes.
      return `claude mcp add ${MCP_SERVER_NAME} --scope user ${vars.map(([name, value]) => `-e "${name}=${value}"`).join(" ")} -- "${command}"`;
    default:
      return JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: entry } }, null, 2);
  }
}

/** A settings file in the home folder, written the way the platform writes it. */
const home = (platform: Platform, ...parts: string[]) =>
  platform === "windows" ? `%USERPROFILE%\\${parts.join("\\")}` : `~/${parts.join("/")}`;

/** The steps, two to four, in the person's language. */
export function clientSteps(client: McpClient, platform: Platform): string[] {
  const name = clientName(client);
  const open = (...parts: string[]) => t("Open {{path}}, or create it.", { path: home(platform, ...parts) });
  const add = (key: string) => t("Add the kleaf entry below under {{key}}, next to any servers already there, and save the file.", { key });
  const restart = t("Restart {{client}}.", { client: client === "vscode" ? "VS Code" : name });
  const check = t("Start a new {{client}} session and run /mcp to check that kleaf is connected.", { client: name });
  switch (client) {
    case "claude-desktop": {
      const path =
        ({ mac: "~/Library/Application Support/Claude/claude_desktop_config.json", windows: "%APPDATA%\\Claude\\claude_desktop_config.json" } as Partial<Record<Platform, string>>)[platform] ??
        "claude_desktop_config.json";
      return [
        t("In Claude Desktop, open Settings > Developer and choose Edit Config. It opens {{path}}.", { path }),
        add("mcpServers"),
        t("Quit Claude Desktop completely and open it again."),
      ];
    }
    case "claude-code":
      return [t("Run this command in a terminal. It adds kleaf for every project of your user account."), check];
    case "codex":
      return [open(".codex", "config.toml"), t("Add the table below and save the file. The Codex CLI and the IDE extension both read it."), restart];
    case "cursor":
      return [open(".cursor", "mcp.json"), add("mcpServers"), restart];
    case "vscode":
      return [t("In VS Code, run MCP: Open User Configuration from the Command Palette."), add("servers"), restart];
    case "gemini":
      return [open(".gemini", "settings.json"), add("mcpServers"), check];
    case "windsurf":
      return [open(".codeium", "windsurf", "mcp_config.json"), add("mcpServers"), restart];
    case "other":
      return [
        t("kleaf is a stdio server. In a client with a settings file, add the entry below under mcpServers, next to any servers already there."),
        t("In a client with a form, choose stdio and enter the command and the environment variables shown below, with no arguments."),
        t("Reload the client."),
      ];
  }
}
