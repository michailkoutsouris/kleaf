// B.R.O. agent loop. Runs the Anthropic tool-use cycle, streaming SSE events.
// Each tool call is dispatched to the REAL rpc handler with the caller's
// OrgSession, so all data stays org-scoped and role-gated.
//
// READ tools run inline. WRITE tools (Phase 3) never run automatically: when the
// model proposes them, the turn PAUSES — the read results and the pending write
// actions (each with a frozen clientMutationId) are checkpointed on the
// conversation, a `confirm` event is emitted, and the turn ends. The user
// approves/declines via /api/bro/confirm, which executes the approved writes
// through the same idempotent handlers and resumes the loop.
import Anthropic from "@anthropic-ai/sdk";
import type { Pool } from "@neondatabase/serverless";
import type { Db } from "../db/client";
import { getDb } from "../db/client";
import type { Env } from "../types";
import type { Auth } from "../auth";
import type { OrgSession } from "../session";
import { rpcHandlers } from "../routes/registry";
import { agentConversations, agentMessages } from "../db/schema";
import { and, asc, eq, isNull } from "drizzle-orm";
import { buildSystemPrompt } from "./prompt";
import { BRO_TOOLS_BY_NAME, anthropicToolSpecs, toolsForRole } from "./tools";
import { overBudget, recordUsage } from "./usage";

const MODEL_DEFAULT = "claude-sonnet-5";
// Enough steps for real multi-stage work (read → propose → resume → propose …)
// without stopping the user mid-task.
const MAX_TOOL_ITERATIONS = 16;
// Generous output room so a complex turn (a whole invoice → supplier + many
// inventory items + products + bill) finishes in one response instead of being
// cut off at `max_tokens`, which used to end the turn.
const MAX_TOKENS = 8192;
const HISTORY_LIMIT = 40;
// Abort a single model step if it produces nothing for this long, so a stalled
// upstream surfaces as an error instead of an infinite spinner.
const STEP_TIMEOUT_MS = 120_000;
// Retry a stalled/transient model step a few times before giving up, so a blip
// (overloaded upstream, network hiccup) doesn't end the whole chat.
const STEP_RETRIES = 3;
const EDITOR_ROLES = new Set(["owner", "admin", "editor"]);

export type SseEmit = (event: string, data: unknown) => Promise<void> | void;

type ContentBlock = Anthropic.ContentBlockParam;

// A write action awaiting the user's decision. `cmid` is frozen at proposal
// time so an approve (even retried) is idempotent at the handler.
export interface PendingAction {
  id: string; // the tool_use block id
  name: string;
  input: Record<string, unknown>;
  cmid: string;
}
export interface PendingState {
  readResults: ContentBlock[]; // tool_results already computed this turn
  actions: PendingAction[];
}

interface BaseCtx {
  env: Env;
  db: Db;
  pool: Pool;
  auth: Auth;
  headers: Headers;
  session: OrgSession;
  conversationId: string;
  organizationName?: string | null;
  now: number;
  emit: SseEmit;
}

// ── persistence helpers ─────────────────────────────────────────────────────
async function saveMessage(
  db: Db,
  conversationId: string,
  organizationId: string,
  role: "user" | "assistant",
  content: ContentBlock[],
  now: number,
) {
  await db.insert(agentMessages).values({
    id: crypto.randomUUID(),
    conversationId,
    organizationId,
    role,
    content,
    createdAt: now,
  });
}

async function loadHistory(
  db: Db,
  conversationId: string,
  organizationId: string,
): Promise<Anthropic.MessageParam[]> {
  const rows = await db
    .select()
    .from(agentMessages)
    .where(
      and(
        eq(agentMessages.conversationId, conversationId),
        eq(agentMessages.organizationId, organizationId),
      ),
    )
    .orderBy(asc(agentMessages.createdAt))
    .limit(HISTORY_LIMIT);
  return rows.map((r) => ({
    role: r.role as "user" | "assistant",
    content: r.content as ContentBlock[],
  }));
}

async function setPending(db: Db, conversationId: string, pending: PendingState | null, now: number) {
  await db
    .update(agentConversations)
    .set({ pending, updatedAt: now })
    .where(eq(agentConversations.id, conversationId));
}

// ── tool execution ──────────────────────────────────────────────────────────
// The session under which tool calls run. For writes, the actor name is
// suffixed so the History log attributes the action to "<user> (B.R.O.)".
function toolSession(session: OrgSession, viaBro: boolean): OrgSession {
  if (!viaBro) return session;
  const base = session.user?.name || session.user?.email || "User";
  return {
    ...session,
    user: { ...session.user, name: `${base} (B.R.O.)` },
  };
}

async function runTool(
  ctx: BaseCtx,
  def: { rpc: string; buildArgs?: (i: Record<string, unknown>) => Record<string, unknown>; mutates?: boolean },
  input: Record<string, unknown>,
  cmid?: string,
): Promise<{ ok: boolean; result: unknown }> {
  const handler = rpcHandlers[def.rpc];
  if (!handler) return { ok: false, result: `Handler missing: ${def.rpc}` };
  try {
    const built = def.buildArgs ? def.buildArgs(input) : { ...input };
    const args = cmid ? { ...built, clientMutationId: cmid } : built;
    const result = await handler({
      db: ctx.db,
      env: ctx.env,
      auth: ctx.auth,
      headers: ctx.headers,
      session: toolSession(ctx.session, !!def.mutates),
      pool: ctx.pool,
      args: args as Record<string, unknown>,
    });
    return { ok: true, result };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, result: status ? `${message} (status ${status})` : message };
  }
}

const MAX_RESULT_BYTES = 24_000;
const MAX_ARRAY_ROWS = 40;
function clampResult(result: unknown): unknown {
  const fits = (v: unknown) => JSON.stringify(v ?? null).length <= MAX_RESULT_BYTES;
  if (fits(result)) return result;
  if (Array.isArray(result)) {
    return { truncated: true, note: `Showing the first ${MAX_ARRAY_ROWS} of ${result.length} rows.`, rows: result.slice(0, MAX_ARRAY_ROWS) };
  }
  return { truncated: true, note: "Result too large to display in full." };
}

const toolResultBlock = (id: string, ok: boolean, value: unknown): ContentBlock => ({
  type: "tool_result",
  tool_use_id: id,
  content: JSON.stringify(value ?? null),
  is_error: !ok,
});

// Guarantee the Anthropic invariant: every assistant `tool_use` block must be
// immediately followed by a user message whose `tool_result` blocks cover all
// its ids. A conversation can otherwise carry a DANGLING tool_use — e.g. writes
// were proposed (saved, awaiting confirmation) and the user sent a new message
// instead of approving. We inject synthetic "cancelled" results for any
// uncovered ids so the API call can't 400. Ephemeral (not persisted): the
// original assistant message stays intact; this only fixes what we SEND.
export function ensureToolResults(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = messages.map((m) => ({
    role: m.role,
    content: Array.isArray(m.content) ? [...m.content] : m.content,
  }));
  const isType = (b: unknown, t: string) => (b as { type?: string })?.type === t;
  for (let i = 0; i < out.length; i++) {
    const msg = out[i];
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
    const toolUseIds = msg.content
      .filter((b) => isType(b, "tool_use"))
      .map((b) => (b as { id: string }).id);
    if (toolUseIds.length === 0) continue;
    const next = out[i + 1];
    const covered = new Set<string>();
    if (next && next.role === "user" && Array.isArray(next.content)) {
      for (const b of next.content) {
        if (isType(b, "tool_result")) covered.add((b as { tool_use_id: string }).tool_use_id);
      }
    }
    const missing = toolUseIds.filter((id) => !covered.has(id));
    if (missing.length === 0) continue;
    const synthetic = missing.map(
      (id): ContentBlock => ({
        type: "tool_result",
        tool_use_id: id,
        content: "This action was cancelled and was not carried out.",
        is_error: true,
      }),
    );
    if (next && next.role === "user" && Array.isArray(next.content)) {
      next.content = [...synthetic, ...next.content];
    } else {
      out.splice(i + 1, 0, { role: "user", content: synthetic });
    }
  }
  return out;
}

// ── the model loop ──────────────────────────────────────────────────────────
// Streams model steps over `messages` (mutated in place) until the model stops
// without tool calls, proposes writes (pauses for confirmation), or hits a
// bound. Assumes the budget was checked by the caller before entry.
// Whether a failed step is worth retrying (transient) vs a permanent error.
function isRetryableError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status == null) return true; // connection/timeout — no HTTP status
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

// One model step: streams text deltas, aborts on a stall, and retries a few
// times on a transient failure (overloaded upstream, network blip, timeout).
// Before a retry it tells the client to discard the partial text from the
// failed attempt so nothing is shown twice.
async function runModelStep(
  client: Anthropic,
  req: { model: string; system: string; tools: Anthropic.Tool[]; messages: Anthropic.MessageParam[] },
  emit: SseEmit,
): Promise<{ ok: true; message: Anthropic.Message } | { ok: false; timedOut: boolean; error: unknown }> {
  let lastErr: unknown;
  let timedOut = false;
  for (let attempt = 0; attempt <= STEP_RETRIES; attempt++) {
    if (attempt > 0) await emit("text_reset", {});
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), STEP_TIMEOUT_MS);
    try {
      const stream = client.messages.stream(
        { model: req.model, max_tokens: MAX_TOKENS, system: req.system, tools: req.tools, messages: req.messages },
        { signal: abort.signal },
      );
      stream.on("text", (delta) => void emit("text", { delta }));
      const message = await stream.finalMessage();
      clearTimeout(timer);
      return { ok: true, message };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      timedOut = abort.signal.aborted;
      if (attempt < STEP_RETRIES && (timedOut || isRetryableError(err))) {
        await new Promise((r) => setTimeout(r, 800 * 2 ** attempt)); // 0.8s, 1.6s, 3.2s
        continue;
      }
      break;
    }
  }
  return { ok: false, timedOut, error: lastErr };
}

async function runLoop(ctx: BaseCtx, messages: Anthropic.MessageParam[]): Promise<void> {
  const { env, db, session, now, emit } = ctx;
  // The SDK also retries transient failures internally before our own retry.
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY!, maxRetries: 4 });
  const model = env.BRO_MODEL || MODEL_DEFAULT;
  const system = buildSystemPrompt({ session, organizationName: ctx.organizationName, nowIso: new Date(now).toISOString() });
  const tools = toolsForRole(session.role);
  const toolSpecs = anthropicToolSpecs(tools);

  for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
    const step = await runModelStep(client, { model, system, tools: toolSpecs, messages: ensureToolResults(messages) }, emit);
    if (!step.ok) {
      await emit("error", {
        message: step.timedOut
          ? "B.R.O. took too long to respond. Please try again."
          : step.error instanceof Error
            ? step.error.message
            : "B.R.O. failed to respond.",
      });
      await emit("done", { stopped: step.timedOut ? "timeout" : "error" });
      return;
    }
    const final = step.message;
    const assistantBlocks = final.content as ContentBlock[];

    await recordUsage(db, env, session.organizationId, session.userId, now, final.usage.input_tokens, final.usage.output_tokens);
    await saveMessage(db, ctx.conversationId, session.organizationId, "assistant", assistantBlocks, Date.now());
    messages.push({ role: "assistant", content: assistantBlocks });

    // Only end_turn / stop_sequence truly finish. "tool_use" means run tools;
    // "max_tokens" means the model was cut off mid-work → keep going, don't stop
    // the user mid-task.
    const stop = final.stop_reason;
    if (stop !== "tool_use" && stop !== "max_tokens") {
      await emit("done", { stopped: stop ?? "end" });
      return;
    }

    // Split proposed tool calls into reads (run now) and writes (need approval).
    const readResults: ContentBlock[] = [];
    const pendingActions: PendingAction[] = [];
    for (const block of assistantBlocks) {
      if (block.type !== "tool_use") continue;
      const def = BRO_TOOLS_BY_NAME.get(block.name);
      const input = (block.input ?? {}) as Record<string, unknown>;
      if (def?.mutates) {
        pendingActions.push({ id: block.id, name: block.name, input, cmid: crypto.randomUUID() });
      } else {
        await emit("tool_start", { id: block.id, name: block.name, input });
        const { ok, result } = def
          ? await runTool(ctx, def, input)
          : { ok: false, result: `Unknown tool: ${block.name}` };
        const clamped = ok ? clampResult(result) : result;
        await emit("tool_end", { id: block.id, name: block.name, ok, result: clamped });
        readResults.push(toolResultBlock(block.id, ok, clamped));
      }
    }

    if (pendingActions.length > 0) {
      // Checkpoint and pause. The read tool_results are held until the user
      // decides, so the eventual tool_result message covers every tool_use.
      await setPending(db, ctx.conversationId, { readResults, actions: pendingActions }, Date.now());
      await emit("confirm", {
        actions: pendingActions.map((a) => ({ id: a.id, name: a.name, input: a.input })),
      });
      await emit("done", { stopped: "awaiting_confirmation" });
      return;
    }

    if (readResults.length > 0) {
      // Reads only — feed results back and continue.
      await saveMessage(db, ctx.conversationId, session.organizationId, "user", readResults, Date.now());
      messages.push({ role: "user", content: readResults });
    } else if (stop === "max_tokens") {
      // Truncated with no tool calls — nudge it to finish rather than ending.
      const cont: ContentBlock[] = [{ type: "text", text: "Continue." }];
      await saveMessage(db, ctx.conversationId, session.organizationId, "user", cont, Date.now());
      messages.push({ role: "user", content: cont });
    } else {
      // stop_reason "tool_use" but no tool_use blocks — nothing to do; finish.
      await emit("done", { stopped: "end" });
      return;
    }

    const midGate = await overBudget(env, db, session.organizationId, session.userId, now);
    if (midGate.over) {
      await emit("error", {
        message:
          midGate.reason === "credits"
            ? "You've used all your B.R.O. credits for this billing period. Top up or upgrade to keep going."
            : "Daily B.R.O. usage limit reached mid-task.",
      });
      await emit("done", { stopped: "budget" });
      return;
    }
  }

  await emit("error", { message: "B.R.O. reached the tool-step limit for this turn." });
  await emit("done", { stopped: "max_iterations" });
}

// ── public entry points ─────────────────────────────────────────────────────
interface TurnArgs extends BaseCtx {
  userText: string;
  /** Attached documents/images: the model view (base64 blocks) and the
   *  persisted view (marker text only — history never replays payloads). */
  attachments?: { modelBlocks: ContentBlock[]; persistBlocks: ContentBlock[] };
}

export async function runBroTurn(args: TurnArgs): Promise<void> {
  const { db, session, now, emit } = args;
  const preGate = await overBudget(args.env, db, session.organizationId, session.userId, now);
  if (preGate.over) {
    await emit("error", {
      message:
        preGate.reason === "credits"
          ? "You've used all your B.R.O. credits for this billing period. Top up or upgrade to keep going."
          : "Daily B.R.O. usage limit reached for this organization. Try again tomorrow.",
    });
    await emit("done", { stopped: "budget" });
    return;
  }
  // A new user turn supersedes any dangling proposal. Persist tool_results that
  // resolve the proposed writes as cancelled (plus the reads that were held in
  // the checkpoint), so the stored history stays a valid tool_use→tool_result
  // sequence, then clear the checkpoint.
  const dangling = await loadPending(db, args.conversationId, session.organizationId, session.userId);
  if (dangling) {
    const resolved: ContentBlock[] = [
      ...dangling.readResults,
      ...dangling.actions.map((a) =>
        toolResultBlock(a.id, false, "This action was cancelled because the conversation continued."),
      ),
    ];
    if (resolved.length > 0) {
      await saveMessage(db, args.conversationId, session.organizationId, "user", resolved, now);
    }
  }
  await setPending(db, args.conversationId, null, now);

  const history = await loadHistory(db, args.conversationId, session.organizationId);
  const textBlock: ContentBlock = { type: "text", text: args.userText };
  const modelUserBlocks: ContentBlock[] = [...(args.attachments?.modelBlocks ?? []), textBlock];
  const persistUserBlocks: ContentBlock[] = [...(args.attachments?.persistBlocks ?? []), textBlock];
  await saveMessage(db, args.conversationId, session.organizationId, "user", persistUserBlocks, now);
  // First user turn seeds the conversation title (for the history list).
  if (history.length === 0) {
    const title = args.userText.replace(/\s+/g, " ").trim().slice(0, 80) || "New chat";
    await db
      .update(agentConversations)
      .set({ title })
      .where(and(eq(agentConversations.id, args.conversationId), isNull(agentConversations.title)));
  }
  const messages: Anthropic.MessageParam[] = [...history, { role: "user", content: modelUserBlocks }];
  await runLoop(args, messages);
}

interface ConfirmArgs extends BaseCtx {
  pending: PendingState;
  decisions: Record<string, boolean>; // tool_use id → approved?
}

// Execute approved writes (decline the rest) and resume the model loop.
export async function resumeAfterConfirm(args: ConfirmArgs): Promise<void> {
  const { db, session, now, emit, pending, decisions } = args;
  const resumeGate = await overBudget(args.env, db, session.organizationId, session.userId, now);
  if (resumeGate.over) {
    await emit("error", {
      message:
        resumeGate.reason === "credits"
          ? "You've used all your B.R.O. credits for this billing period. Top up or upgrade to keep going."
          : "Daily B.R.O. usage limit reached.",
    });
    await emit("done", { stopped: "budget" });
    return;
  }

  const writeResults: ContentBlock[] = [];
  for (const action of pending.actions) {
    const approved = decisions[action.id] === true;
    const def = BRO_TOOLS_BY_NAME.get(action.name);
    if (!approved) {
      await emit("tool_end", { id: action.id, name: action.name, ok: false, declined: true, result: "Declined by user." });
      writeResults.push(toolResultBlock(action.id, false, "The user declined this action. Do not retry it; acknowledge and continue."));
      continue;
    }
    if (!def || !def.mutates) {
      writeResults.push(toolResultBlock(action.id, false, "Unknown or non-write action."));
      continue;
    }
    // Defence in depth: writes require editor+ even though viewers never see
    // write tools.
    if (!EDITOR_ROLES.has(session.role)) {
      await emit("tool_end", { id: action.id, name: action.name, ok: false, result: "Your role can't make changes." });
      writeResults.push(toolResultBlock(action.id, false, "The user's role is not permitted to make changes."));
      continue;
    }
    await emit("tool_start", { id: action.id, name: action.name, input: action.input, mutates: true });
    const { ok, result } = await runTool(args, def, action.input, action.cmid);
    const clamped = ok ? clampResult(result) : result;
    await emit("tool_end", { id: action.id, name: action.name, ok, result: clamped, mutates: true });
    writeResults.push(toolResultBlock(action.id, ok, clamped));
  }

  // One tool_result message covering the whole prior assistant turn
  // (read results + write results), then clear the checkpoint and resume.
  const combined = [...pending.readResults, ...writeResults];
  await saveMessage(db, args.conversationId, session.organizationId, "user", combined, Date.now());
  await setPending(db, args.conversationId, null, Date.now());

  const history = await loadHistory(db, args.conversationId, session.organizationId);
  await runLoop(args, history);
}

// ── conversation bootstrap ──────────────────────────────────────────────────
export async function ensureConversation(
  db: Db,
  organizationId: string,
  userId: string,
  conversationId: string | undefined,
  now: number,
): Promise<string> {
  if (conversationId) {
    const rows = await db
      .select()
      .from(agentConversations)
      .where(and(eq(agentConversations.id, conversationId), eq(agentConversations.organizationId, organizationId)))
      .limit(1);
    if (rows[0]) {
      await db.update(agentConversations).set({ updatedAt: now }).where(eq(agentConversations.id, conversationId));
      return conversationId;
    }
  }
  const id = conversationId || crypto.randomUUID();
  await db.insert(agentConversations).values({ id, organizationId, userId, title: null, createdAt: now, updatedAt: now });
  return id;
}

// Load a conversation's pending checkpoint (org + owner scoped).
export async function loadPending(
  db: Db,
  conversationId: string,
  organizationId: string,
  userId: string,
): Promise<PendingState | null> {
  const rows = await db
    .select()
    .from(agentConversations)
    .where(
      and(
        eq(agentConversations.id, conversationId),
        eq(agentConversations.organizationId, organizationId),
        eq(agentConversations.userId, userId),
      ),
    )
    .limit(1);
  return (rows[0]?.pending as PendingState | null) ?? null;
}

export { getDb };
