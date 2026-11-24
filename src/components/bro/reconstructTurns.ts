import type {
  BroAttachment,
  BroLoadedConversation,
  BroProposedAction,
  BroToolEnd,
  BroToolStart,
} from "@/lib/bro-client";

// A rebuilt chat turn for display when a past conversation is reopened. Mirrors
// the ChatTurn shape used in BroChatPanel (kept structurally compatible).
export interface ReconstructedTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: Array<{ start: BroToolStart; end?: BroToolEnd }>;
  attachments?: BroAttachment[];
  proposal?: { actions: BroProposedAction[]; decided: boolean };
}

type Block = Record<string, unknown>;

// "[attached file: NAME (mime, size bytes, key KEY) …]" → attachment chip.
const ATTACH_RE = /^\[attached file:\s*(.+?)\s*\((.+?),\s*(\d+)\s*bytes,\s*key\s*(\S+)\)/;

function parseAttachment(text: string): BroAttachment | null {
  const m = ATTACH_RE.exec(text);
  if (!m) return null;
  return { name: m[1], mime: m[2], size: Number(m[3]), key: m[4] };
}

/**
 * Rebuild display turns from stored Anthropic content-block messages so a
 * reopened conversation shows its past exchange. Read/write tool activity is
 * reconstructed as cards; a lingering pending proposal becomes an approve card
 * on the last assistant turn. Continuation still works because the server
 * rebuilds full context from the DB on the next message.
 */
export function reconstructTurns(loaded: BroLoadedConversation): ReconstructedTurn[] {
  const turns: ReconstructedTurn[] = [];
  let key = 0;
  const nextId = (role: string) => `hist-${role}-${key++}`;

  for (const msg of loaded.messages) {
    const blocks = (msg.content ?? []) as Block[];

    if (msg.role === "assistant") {
      const text = blocks
        .filter((b) => b.type === "text")
        .map((b) => String(b.text ?? ""))
        .join("");
      const tools = blocks
        .filter((b) => b.type === "tool_use")
        .map((b) => ({
          start: {
            id: String(b.id),
            name: String(b.name),
            input: (b.input ?? {}) as Record<string, unknown>,
          } as BroToolStart,
        }));
      if (text || tools.length) {
        turns.push({ id: nextId("a"), role: "assistant", text, tools });
      }
      continue;
    }

    // role === "user": either a real user message, or a tool_result batch that
    // belongs to the preceding assistant turn.
    const toolResults = blocks.filter((b) => b.type === "tool_result");
    const textBlocks = blocks.filter((b) => b.type === "text");
    const attachments: BroAttachment[] = [];
    const textParts: string[] = [];
    for (const b of textBlocks) {
      const s = String(b.text ?? "");
      const att = parseAttachment(s);
      if (att) attachments.push(att);
      else textParts.push(s);
    }

    if (toolResults.length && !textParts.join("").trim() && !attachments.length) {
      // Attach results to the previous assistant turn's tool cards.
      const prev = [...turns].reverse().find((t) => t.role === "assistant" && t.tools.length);
      if (prev) {
        for (const tr of toolResults) {
          const id = String(tr.tool_use_id);
          const row = prev.tools.find((t) => t.start.id === id);
          if (row) {
            let result: unknown = tr.content;
            try {
              result = typeof tr.content === "string" ? JSON.parse(tr.content) : tr.content;
            } catch {
              /* keep raw */
            }
            row.end = {
              id,
              name: row.start.name,
              ok: tr.is_error !== true,
              result,
            } as BroToolEnd;
          }
        }
      }
      continue;
    }

    turns.push({
      id: nextId("u"),
      role: "user",
      text: textParts.join("").trim(),
      tools: [],
      attachments: attachments.length ? attachments : undefined,
    });
  }

  // Restore a lingering write-confirmation proposal onto the last assistant turn.
  const actions = loaded.pending?.actions;
  if (actions && actions.length) {
    const lastAssistant = [...turns].reverse().find((t) => t.role === "assistant");
    const target = lastAssistant ?? turns[turns.length - 1];
    if (target) {
      target.proposal = {
        actions: actions.map((a) => ({ id: a.id, name: a.name, input: a.input })),
        decided: false,
      };
    }
  }

  return turns;
}
