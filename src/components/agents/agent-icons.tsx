// The logos of the AI clients and model makers a person connects (Settings > Agents). They ship
// with the app (src/assets/agent-icons, MIT, from lobe-icons): nothing is fetched. A grant keeps
// its logo's key (service/src/local/schema.ts AGENT_ICONS); a grant without one shows the logo its
// name suggests, else the generic robot.
import claude from "@/assets/agent-icons/claude.svg";
import copilot from "@/assets/agent-icons/copilot.svg";
import cursor from "@/assets/agent-icons/cursor.svg";
import deepseek from "@/assets/agent-icons/deepseek.svg";
import gemini from "@/assets/agent-icons/gemini.svg";
import grok from "@/assets/agent-icons/grok.svg";
import lmstudio from "@/assets/agent-icons/lmstudio.svg";
import meta from "@/assets/agent-icons/meta.svg";
import mistral from "@/assets/agent-icons/mistral.svg";
import ollama from "@/assets/agent-icons/ollama.svg";
import openai from "@/assets/agent-icons/openai.svg";
import perplexity from "@/assets/agent-icons/perplexity.svg";
import windsurf from "@/assets/agent-icons/windsurf.svg";
import { RobotIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Each logo's brand name; `mono` logos are one colour and take the text colour, so they read in both themes. */
const LOGOS = {
  claude: { name: "Claude", src: claude },
  openai: { name: "OpenAI", src: openai, mono: true },
  gemini: { name: "Gemini", src: gemini },
  copilot: { name: "GitHub Copilot", src: copilot, mono: true },
  cursor: { name: "Cursor", src: cursor, mono: true },
  windsurf: { name: "Windsurf", src: windsurf, mono: true },
  mistral: { name: "Mistral", src: mistral },
  perplexity: { name: "Perplexity", src: perplexity },
  deepseek: { name: "DeepSeek", src: deepseek },
  grok: { name: "Grok", src: grok, mono: true },
  meta: { name: "Meta Llama", src: meta },
  ollama: { name: "Ollama", src: ollama, mono: true },
  lmstudio: { name: "LM Studio", src: lmstudio, mono: true },
} satisfies Record<string, { name: string; src: string; mono?: boolean }>;

export type AgentIconKey = keyof typeof LOGOS | "other";
export const AGENT_ICON_KEYS = [...(Object.keys(LOGOS) as Array<keyof typeof LOGOS>), "other"] as AgentIconKey[];

export const agentIconName = (icon: AgentIconKey) => (icon === "other" ? t("Other") : LOGOS[icon].name);

/** What an agent's name says about its logo, first match wins ("Ollama" before "Llama"). */
const NAME_HINTS: Array<[AgentIconKey, RegExp]> = [
  ["claude", /claude|anthropic/i],
  ["openai", /codex|chatgpt|openai|\bgpt/i],
  ["gemini", /gemini|google/i],
  ["copilot", /copilot|vs ?code|visual studio/i],
  ["cursor", /cursor/i],
  ["windsurf", /windsurf|codeium/i],
  ["mistral", /mistral|le chat/i],
  ["perplexity", /perplexity/i],
  ["deepseek", /deepseek/i],
  ["grok", /grok|\bxai\b|x\.ai/i],
  ["ollama", /ollama/i],
  ["meta", /\bllama|\bmeta\b/i],
  ["lmstudio", /lm ?studio/i],
];

export const agentIconFromName = (name: string): AgentIconKey => NAME_HINTS.find(([, hint]) => hint.test(name))?.[0] ?? "other";

/** A grant's logo: the one kept with it, else the one its name suggests. */
export const agentIcon = (icon: string | null | undefined, agentName: string): AgentIconKey =>
  AGENT_ICON_KEYS.includes(icon as AgentIconKey) ? (icon as AgentIconKey) : agentIconFromName(agentName);

/** The logo at the text size; decorative, so the name beside it does the naming. */
export function AgentIcon({ icon, className }: { icon: AgentIconKey; className?: string }) {
  const size = cn("size-4 shrink-0", className);
  if (icon === "other") return <RobotIcon aria-hidden data-agent-icon={icon} className={size} />;
  const logo: { src: string; mono?: boolean } = LOGOS[icon];
  return logo.mono ? (
    <span aria-hidden data-agent-icon={icon} className={cn("inline-block bg-current", size)} style={{ mask: `url("${logo.src}") center / contain no-repeat` }} />
  ) : (
    <img alt="" data-agent-icon={icon} src={logo.src} className={size} />
  );
}
