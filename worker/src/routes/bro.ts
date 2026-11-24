// B.R.O. HTTP routes: streaming chat (SSE) + conversation list/history.
// All routes require an active org session and are gated by the BRO_ENABLED
// kill switch and the presence of ANTHROPIC_API_KEY.
import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Pool } from "@neondatabase/serverless";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Env } from "../types";
import { createAuth } from "../auth";
import { getDb, createPool } from "../db/client";
import { requireOrgSession } from "../session";
import { billingEnabled, requireFeature, resolveEntitlements } from "../lib/entitlements";
import { creditStatus, creditsUsedInCurrentPeriod, ensureFreeAllowance } from "../lib/credits";
import { agentConversations, agentJobs, agentMessages } from "../db/schema";
import {
  ensureConversation,
  loadPending,
  resumeAfterConfirm,
  runBroTurn,
} from "../bro/agent";
import {
  BRO_ACCEPTED_HINT,
  BRO_MAX_FILE_BYTES,
  BRO_MAX_TOTAL_BYTES,
  broObjectKey,
  buildAttachmentBlocks,
  resolveUploadKind,
  validateAttachmentRequest,
  type LoadedAttachment,
} from "../bro/attachments";
import {
  applyIngestJob,
  createIngestJob,
  loadJob,
  stepIngestJob,
  type IngestDecisions,
} from "../bro/ingest";
import { dailyBudget, tokensUsedToday } from "../bro/usage";

type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;

const broEnabled = (env: Env) =>
  env.BRO_ENABLED !== "false" && Boolean(env.ANTHROPIC_API_KEY);

export function registerBroRoutes(app: App) {
  // Capability probe — lets the client show/hide the B.R.O. button.
  app.get("/api/bro/status", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    let session;
    try {
      session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    } catch {
      return c.json({ enabled: false }, 200);
    }
    if (!broEnabled(c.env)) return c.json({ enabled: false }, 200);
    const db = getDb(c.env);
    const now = Date.now();
    if (billingEnabled(c.env)) {
      const ent = await resolveEntitlements(c.env, session.organizationId);
      if (ent.plan === "free") await ensureFreeAllowance(c.env, session.organizationId);
      const balance = await creditStatus(c.env, session.organizationId);
      const allowance = Number.isFinite(ent.creditAllowance) ? ent.creditAllowance : null;
      return c.json({
        enabled: true,
        role: session.role,
        plan: ent.plan,
        paused: balance.hasRow && balance.remaining <= 0,
        credits: {
          allowance,
          topupRemaining: balance.hasRow ? balance.topup : 0,
          remaining: balance.hasRow ? balance.remaining : allowance,
          used: await creditsUsedInCurrentPeriod(c.env, session.organizationId),
          periodEnd: balance.periodEnd ?? ent.periodEnd,
        },
      });
    }
    const used = await tokensUsedToday(db, session.organizationId, session.userId, now);
    const budget = dailyBudget(c.env);
    return c.json({
      enabled: true,
      role: session.role,
      usage: { used, budget, remaining: Math.max(0, budget - used) },
    });
  });

  // Recent conversations for the signed-in user in the active org, with an
  // in-progress flag: a chat awaiting a write confirmation (pending set) or one
  // with a bulk-import job still extracting/ready/applying.
  app.get("/api/bro/conversations", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    const db = getDb(c.env);
    const rows = await db
      .select()
      .from(agentConversations)
      .where(
        and(
          eq(agentConversations.organizationId, session.organizationId),
          eq(agentConversations.userId, session.userId),
        ),
      )
      .orderBy(desc(agentConversations.updatedAt))
      .limit(30);

    const ids = rows.map((r) => r.id);
    const activeJobConvs = new Set<string>();
    if (ids.length > 0) {
      const jobs = await db
        .select({ conversationId: agentJobs.conversationId, status: agentJobs.status })
        .from(agentJobs)
        .where(
          and(
            eq(agentJobs.organizationId, session.organizationId),
            inArray(agentJobs.conversationId, ids),
          ),
        );
      for (const j of jobs) {
        if (j.conversationId && ["extracting", "ready", "applying"].includes(j.status)) {
          activeJobConvs.add(j.conversationId);
        }
      }
    }

    const conversations = rows.map((r) => {
      const awaitingConfirm = r.pending != null;
      return {
        id: r.id,
        title: r.title,
        updatedAt: r.updatedAt,
        createdAt: r.createdAt,
        awaitingConfirm,
        inProgress: awaitingConfirm || activeJobConvs.has(r.id),
      };
    });
    return c.json({ conversations });
  });

  // Full message history of one conversation (org + owner scoped).
  app.get("/api/bro/conversations/:id/messages", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    const db = getDb(c.env);
    const convId = c.req.param("id");
    const conv = await db
      .select()
      .from(agentConversations)
      .where(
        and(
          eq(agentConversations.id, convId),
          eq(agentConversations.organizationId, session.organizationId),
          eq(agentConversations.userId, session.userId),
        ),
      )
      .limit(1);
    if (!conv[0]) return c.json({ error: "Not found" }, 404);
    const messages = await db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.conversationId, convId))
      .orderBy(agentMessages.createdAt);
    // pending lets a reopened chat restore its awaiting-confirmation card.
    return c.json({ messages, pending: conv[0].pending ?? null });
  });

  // Upload one file for B.R.O. to read (receipt PDF, photo, …). Raw body +
  // headers, session-gated; stored org-prefixed in R2 so attachments can never
  // cross tenants. Returns { key, name, mime, size } for /api/bro/chat.
  app.post("/api/bro/upload", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    if (!broEnabled(c.env)) return c.json({ error: "B.R.O. is not available." }, 503);

    const rawMime = (c.req.header("content-type") || "").split(";")[0].trim().toLowerCase();
    const name = decodeURIComponent(c.req.header("x-file-name") || "file").slice(0, 200);
    // Resolve against filename too: browsers routinely mislabel CSV/XLSX mimes
    // (application/vnd.ms-excel, octet-stream), so the extension is authoritative.
    const resolved = resolveUploadKind(rawMime, name);
    if (!resolved) {
      return c.json({ error: `Unsupported file type. Accepted: ${BRO_ACCEPTED_HINT}` }, 415);
    }
    const mime = resolved.canonicalMime;
    const body = await c.req.arrayBuffer();
    if (body.byteLength === 0) return c.json({ error: "Empty file" }, 400);
    if (body.byteLength > BRO_MAX_FILE_BYTES) {
      return c.json({ error: "File too large (max 10MB)." }, 413);
    }

    const key = broObjectKey(session.organizationId);
    await c.env.FILES.put(key, body, {
      httpMetadata: { contentType: mime },
      customMetadata: {
        orgId: session.organizationId,
        userId: session.userId,
        name,
        kind: "bro-attachment",
      },
    });
    return c.json({ key, name, mime, size: body.byteLength });
  });

  // Streaming chat turn. Body: { conversationId?, message, attachments? }.
  // Emits SSE events: meta, text, tool_start, tool_end, confirm, error, done.
  app.post("/api/bro/chat", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    if (!broEnabled(c.env)) {
      return c.json({ error: "B.R.O. is not available." }, 503);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      conversationId?: string;
      message?: string;
      attachments?: Array<{ key?: string; name?: string }>;
    };
    const message = String(body.message ?? "").trim();
    if (!message) return c.json({ error: "Empty message" }, 400);
    if (message.length > 8000) return c.json({ error: "Message too long" }, 400);

    // Resolve attachments from R2 (org-prefix enforced, metadata re-checked).
    const attachmentCheck = validateAttachmentRequest(body.attachments, session.organizationId);
    if (!attachmentCheck.ok) return c.json({ error: attachmentCheck.error }, 400);
    const loaded: LoadedAttachment[] = [];
    let totalBytes = 0;
    for (const ref of attachmentCheck.keys) {
      const obj = await c.env.FILES.get(ref.key);
      if (!obj || obj.customMetadata?.orgId !== session.organizationId) {
        return c.json({ error: `Attachment not found: ${ref.name}` }, 404);
      }
      const bytes = await obj.arrayBuffer();
      totalBytes += bytes.byteLength;
      if (totalBytes > BRO_MAX_TOTAL_BYTES) {
        return c.json({ error: "Attachments too large (max 20MB per message)." }, 413);
      }
      loaded.push({
        key: ref.key,
        name: obj.customMetadata?.name || ref.name,
        mime: obj.httpMetadata?.contentType || "application/octet-stream",
        size: bytes.byteLength,
        bytes,
      });
    }
    const attachmentBlocks = loaded.length > 0 ? buildAttachmentBlocks(loaded) : undefined;

    const db = getDb(c.env);
    const now = Date.now();
    const conversationId = await ensureConversation(
      db,
      session.organizationId,
      session.userId,
      body.conversationId,
      now,
    );

    // The active org's display name (for addressing the user; never leaked as
    // an id). Fetched from Better Auth's org record.
    let organizationName: string | null = null;
    try {
      const orgRow = await pool.query(
        'SELECT "name" FROM "organization" WHERE "id" = $1 LIMIT 1',
        [session.organizationId],
      );
      organizationName = orgRow.rows[0]?.name ?? null;
    } catch {
      organizationName = null;
    }

    return streamSSE(c, async (stream) => {
      const emit = (event: string, data: unknown) =>
        stream.writeSSE({ event, data: JSON.stringify(data) });
      await emit("meta", { conversationId });
      try {
        await runBroTurn({
          env: c.env,
          db,
          pool: pool ?? createPool(c.env),
          auth,
          headers: c.req.raw.headers,
          session,
          conversationId,
          userText: message,
          attachments: attachmentBlocks,
          organizationName,
          now,
          emit,
        });
      } catch (err) {
        await emit("error", {
          message: err instanceof Error ? err.message : "B.R.O. failed to respond.",
        });
        await emit("done", { stopped: "error" });
      }
    });
  });

  // ── Bulk ingestion (any number of documents) ─────────────────────────────
  // Create a job from already-uploaded R2 keys. The client then calls /step
  // repeatedly (each call extracts a small batch) until status === "ready",
  // shows the plan, and calls /apply with the user's row decisions.
  app.post("/api/bro/ingest", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    if (!broEnabled(c.env)) return c.json({ error: "B.R.O. is not available." }, 503);
    await requireFeature(c.env, session.organizationId, "bulkIngest");
    const body = (await c.req.json().catch(() => ({}))) as {
      conversationId?: string;
      instruction?: string;
      files?: Array<{ key: string; name: string; mime: string; size: number }>;
    };
    const db = getDb(c.env);
    const res = await createIngestJob(
      db,
      session,
      body.conversationId ?? null,
      String(body.instruction ?? ""),
      body.files ?? [],
      Date.now(),
    );
    if (!res.ok) return c.json({ error: res.error }, 400);
    return c.json({ jobId: res.jobId });
  });

  app.get("/api/bro/ingest/:id", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    const job = await loadJob(getDb(c.env), session, c.req.param("id"));
    if (!job) return c.json({ error: "Not found" }, 404);
    return c.json({ job });
  });

  app.post("/api/bro/ingest/:id/step", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    if (!broEnabled(c.env)) return c.json({ error: "B.R.O. is not available." }, 503);
    await requireFeature(c.env, session.organizationId, "bulkIngest");
    const res = await stepIngestJob(
      { db: getDb(c.env), env: c.env, pool, session, bucket: c.env.FILES },
      c.req.param("id"),
      Date.now(),
    );
    if (!res.ok) return c.json({ error: res.error }, 400);
    return c.json({ job: res.job });
  });

  app.post("/api/bro/ingest/:id/apply", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    if (!broEnabled(c.env)) return c.json({ error: "B.R.O. is not available." }, 503);
    await requireFeature(c.env, session.organizationId, "bulkIngest");
    // Applying writes business data — same role bar as any other write.
    if (!["owner", "admin", "editor"].includes(session.role)) {
      return c.json({ error: "Your role can't make changes." }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as { decisions?: IngestDecisions };
    const res = await applyIngestJob(
      { db: getDb(c.env), env: c.env, pool, session },
      c.req.param("id"),
      body.decisions ?? {},
    );
    if (!res.ok) return c.json({ error: res.error }, 400);
    return c.json({ job: res.job });
  });

  // Approve/decline the write actions B.R.O. proposed, then resume the turn.
  // Body: { conversationId, decisions: { <toolUseId>: true|false } }. Emits the
  // same SSE event stream as /chat (tool_start/tool_end for the executed writes,
  // then the assistant's follow-up).
  app.post("/api/bro/confirm", async (c) => {
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    const session = await requireOrgSession(auth, c.env, c.req.raw.headers);
    if (!broEnabled(c.env)) return c.json({ error: "B.R.O. is not available." }, 503);

    const body = (await c.req.json().catch(() => ({}))) as {
      conversationId?: string;
      decisions?: Record<string, boolean>;
    };
    const conversationId = String(body.conversationId ?? "");
    if (!conversationId) return c.json({ error: "Missing conversationId" }, 400);
    const decisions = body.decisions ?? {};

    const db = getDb(c.env);
    const pending = await loadPending(db, conversationId, session.organizationId, session.userId);
    if (!pending) return c.json({ error: "Nothing awaiting confirmation." }, 409);

    const now = Date.now();
    let organizationName: string | null = null;
    try {
      const orgRow = await pool.query('SELECT "name" FROM "organization" WHERE "id" = $1 LIMIT 1', [session.organizationId]);
      organizationName = orgRow.rows[0]?.name ?? null;
    } catch {
      organizationName = null;
    }

    return streamSSE(c, async (stream) => {
      const emit = (event: string, data: unknown) => stream.writeSSE({ event, data: JSON.stringify(data) });
      await emit("meta", { conversationId });
      try {
        await resumeAfterConfirm({
          env: c.env,
          db,
          pool: pool ?? createPool(c.env),
          auth,
          headers: c.req.raw.headers,
          session,
          conversationId,
          organizationName,
          now,
          emit,
          pending,
          decisions,
        });
      } catch (err) {
        await emit("error", { message: err instanceof Error ? err.message : "B.R.O. failed to apply the changes." });
        await emit("done", { stopped: "error" });
      }
    });
  });
}
