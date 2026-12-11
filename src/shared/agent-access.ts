// What an agent grant is about, shared by the service, the window and the desktop shell.

/** The areas an agent grant switches on or off, grouped as the sidebar groups the pages. */
/** The longest name an agent grant takes. */
export const AGENT_NAME_MAX = 100;

export const AGENT_AREAS = ["sales", "stock", "purchasing", "schedule", "workshop", "stays", "business"] as const;
export type AgentArea = (typeof AGENT_AREAS)[number];

/** The logos a grant can show (src/features/settings/agent-icons.tsx); "other" is the generic robot. */
export const AGENT_ICONS = [
  "claude", "openai", "gemini", "copilot", "cursor", "windsurf", "mistral", "perplexity",
  "deepseek", "grok", "meta", "ollama", "lmstudio", "other",
] as const;
export type AgentIconKey = (typeof AGENT_ICONS)[number];

/** Where a change came from: the window, or the agent of a grant by its name. History shows it in place of a person. */
export type ChangeSource = "desktop" | `mcp:${string}`;

const AGENT_PREFIX = "mcp:";

/** The change source of the agent named `agentName`. */
export const agentChangeSource = (agentName: string): ChangeSource => `${AGENT_PREFIX}${agentName}`;

/** The agent's name when `source` is an agent's change source, else null. */
export const changeSourceAgent = (source: string | null | undefined): string | null =>
  source?.startsWith(AGENT_PREFIX) ? source.slice(AGENT_PREFIX.length) : null;

/** Whether `value` is a change source the service accepts. */
export const isChangeSource = (value: unknown): value is ChangeSource =>
  value === "desktop" || (typeof value === "string" && value.length > AGENT_PREFIX.length && value.startsWith(AGENT_PREFIX));
