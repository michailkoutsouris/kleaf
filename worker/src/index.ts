import * as Sentry from "@sentry/cloudflare";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { Pool } from "@neondatabase/serverless";
import { createAuth } from "./auth";
import { createPool, getDb, getSql } from "./db/client";
import { MUTATION_NAMES, rpcHandlers } from "./routes/registry";
import { registerExternalRoutes } from "./routes/external";
import { registerAuthRoutes } from "./routes/userOrg";
import { registerBroRoutes } from "./routes/bro";
import { registerBillingRoutes } from "./routes/billing";
import { runDueSchedules } from "./routes/schedules";
import { registerShareRoutes } from "./routes/share";
import { registerBookingRoutes } from "./routes/booking";
import { adminHandlers, adminMutations } from "./routes/admin";
import { submitEnterpriseLead } from "./routes/enterprise";
import {
  getOrgSession,
  HttpError,
  requireOrgSession,
  requirePlatformAdmin,
  requirePlatformAdminForImpersonationAudit,
  requireWriteSession,
} from "./session";
import { verifyUploadToken } from "./lib/uploadToken";
import { adminSchemas } from "./validation/admin";
import { enterpriseSubmitLeadSchema } from "./validation/enterprise";
import { verifyTurnstile } from "./lib/turnstile";
import { isRpcError, RpcError } from "./lib/rpc-error";
import { requireClientMutationId } from "./lib/mutation-contract";
import { reconcileUnknownR2Cleanups } from "./lib/r2-cleanup";
import {
  getSyncHighWaterCursor,
  notifySyncChangesAfter,
  pruneSyncChanges,
  registerRealtimeRoutes,
} from "./routes/realtime";
import { formatArgsError, rpcSchemas } from "./validation";
import type { Env } from "./types";
import {
  clearDatabaseCapacityCircuit,
  createDatabaseCapacityError,
  DATABASE_CAPACITY_RETRY_AFTER_SECONDS,
  isDatabaseCapacityCircuitOpen,
  isNeonComputeQuotaError,
  openDatabaseCapacityCircuit,
} from "./lib/database-capacity";
import { reportDatabaseCapacityExhausted } from "./lib/runtime-observability";
import { monitorNeonComputeUsage } from "./lib/neon-usage-monitor";

export { SyncHub } from "./durable/SyncHub";

// Fail closed at module init, mirroring the org registry: every admin.* handler
// MUST have a zod schema, or unvalidated args would reach cross-tenant SQL. A
// missing entry fails the deploy, not a runtime request.
for (const name of Object.keys(adminHandlers)) {
  if (!adminSchemas[name]) {
    throw new Error(`Admin RPC "${name}" has no schema in validation/admin.ts`);
  }
}

type AppEnv = { Bindings: Env; Variables: { pool: Pool } };
const app = new Hono<AppEnv>();

function requestIdFor(headers: Headers): string {
  const supplied = headers.get("X-Korvin-Request-Id")?.trim();
  return supplied && supplied.length <= 128 ? supplied : crypto.randomUUID();
}

function databaseCapacityResponse(c: Context<AppEnv>): Response {
  const error = createDatabaseCapacityError();
  c.header("Cache-Control", "no-store");
  c.header("Retry-After", String(DATABASE_CAPACITY_RETRY_AFTER_SECONDS));
  return c.json({
    ...error.toJSON(),
    requestId: c.res.headers.get("X-Korvin-Request-Id"),
  }, 503);
}

function handleDatabaseCapacityError(
  c: Context<AppEnv>,
  error: unknown,
  stage: string,
): Response | null {
  if (!isNeonComputeQuotaError(error)) return null;
  openDatabaseCapacityCircuit();
  reportDatabaseCapacityExhausted({
    error,
    stage,
    requestId: c.res.headers.get("X-Korvin-Request-Id"),
  });
  return databaseCapacityResponse(c);
}

function reportScheduledFailure(error: unknown, stage: string): void {
  if (isNeonComputeQuotaError(error)) {
    openDatabaseCapacityCircuit();
    reportDatabaseCapacityExhausted({ error, stage });
    return;
  }
  console.error(`[${stage}] failed:`, error);
  Sentry.captureException(error, { data: { cron: stage } });
}

// Correlate successful and failed responses with the same client-visible ID.
app.use("*", async (c, next) => {
  c.header("X-Korvin-Request-Id", requestIdFor(c.req.raw.headers));
  await next();
});

// ── CORS (credentialed, so the SPA on a different origin can send cookies) ──
app.use("*", (c, next) => {
  const allowed = new Set(
    [
      "https://app.lmkorvin.com",
      c.env.FRONTEND_URL,
      c.env.CONSOLE_URL, // console.lmkorvin.com — cross-origin admin console
      ...(c.env.CORS_ORIGINS ?? "").split(",").map((o) => o.trim()),
    ].filter(Boolean) as string[],
  );
  return cors({
    origin: (origin) => (origin && allowed.has(origin) ? origin : null),
    credentials: true,
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Korvin-Organization-Id",
      "X-Korvin-Request-Id",
      "Idempotency-Key",
    ],
    exposeHeaders: [
      "X-Korvin-Organization-Id",
      "X-Korvin-Request-Id",
      "X-Korvin-Sync-Cursor",
    ],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  })(c, next);
});

// A quota outage cannot recover through rapid retries. Fail fast for five
// minutes after the first Neon 402 while still allowing a health probe or an
// explicit auth attempt to test recovery after an operator upgrades/resets it.
app.use("/api/*", async (c, next) => {
  const recoveryProbe = c.req.path === "/api/health/database";
  const manualAuthAttempt =
    c.req.method === "POST" && c.req.path.startsWith("/api/auth/");
  if (
    isDatabaseCapacityCircuitOpen() &&
    !recoveryProbe &&
    !manualAuthAttempt
  ) {
    return databaseCapacityResponse(c);
  }
  return next();
});

// ── Per-request Neon pool (closed after the response is sent) ───────────────
app.use("/api/*", async (c, next) => {
  const pool = createPool(c.env);
  c.set("pool", pool);
  try {
    await next();
  } finally {
    c.executionCtx?.waitUntil?.(pool.end());
  }
});

// Notify every organization/user scope changed by any committed write origin:
// RPC, Better Auth membership/session work, public booking, admin, cron-facing
// HTTP, webhook, import, or B.R.O. The database feed is authoritative and
// duplicate/coalesced notifications are intentionally harmless.
app.use("/api/*", async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.method === "OPTIONS") {
    return next();
  }
  const beforeCursor = await getSyncHighWaterCursor(c.env);
  clearDatabaseCapacityCircuit();
  await next();
  c.executionCtx.waitUntil(notifySyncChangesAfter(c.env, beforeCursor));
});

// Custom organization routes opt into the same response contract by setting
// X-Korvin-Organization-Id. Attach the authoritative cursor centrally so they
// cannot accidentally return a scope without its convergence high-water mark.
app.use("/api/*", async (c, next) => {
  await next();
  if (
    c.res.headers.get("X-Korvin-Organization-Id") &&
    !c.res.headers.get("X-Korvin-Sync-Cursor")
  ) {
    c.header("X-Korvin-Sync-Cursor", await getSyncHighWaterCursor(c.env));
  }
});

// A user-safe message for unexpected (500) failures. Raw errors — DB/driver
// messages, SQL text, stack traces — must never reach the client: they leak
// internals and are a confusing, non-actionable thing to show a user. The real
// error is logged + sent to Sentry; the client shows this. Intentional,
// user-facing errors are thrown as HttpError and keep their own message.
const GENERIC_SERVER_ERROR = "Something went wrong. Please try again.";

// Custom routes (bro, userOrg, external) throw HttpError for auth/validation
// failures; convert them to their intended status instead of a bare 500. The
// RPC dispatcher still handles its own errors inline (returns typed bodies).
app.onError((err, c) => {
  const capacityResponse = handleDatabaseCapacityError(
    c,
    err,
    "unhandled_request",
  );
  if (capacityResponse) return capacityResponse;
  if (isRpcError(err)) {
    return c.json({
      ...err.toJSON(),
      requestId: err.requestId ?? c.res.headers.get("X-Korvin-Request-Id"),
    }, err.status as 400);
  }
  if (err instanceof HttpError) {
    return c.json({
      status: err.status,
      code: "HTTP_ERROR",
      message: err.message,
      retryable: false,
      requestId: c.res.headers.get("X-Korvin-Request-Id"),
    }, err.status as 400);
  }
  console.error("[unhandled]", err);
  Sentry.captureException(err);
  return c.json({
    status: 500,
    code: "INTERNAL_ERROR",
    message: GENERIC_SERVER_ERROR,
    retryable: true,
    requestId: c.res.headers.get("X-Korvin-Request-Id"),
  }, 500);
});

// ── Per-IP rate limiting (soft-fails when a binding is absent) ──────────────
const clientIp = (c: { req: { header: (n: string) => string | undefined } }) =>
  c.req.header("cf-connecting-ip") ?? "unknown";

async function overLimit(
  limiter: { limit(o: { key: string }): Promise<{ success: boolean }> } | undefined,
  key: string,
): Promise<boolean> {
  if (!limiter) return false;
  try {
    return !(await limiter.limit({ key })).success;
  } catch {
    return false; // never let the limiter itself take the API down
  }
}

// Credentialed auth attempts: brute-force guard on state-changing calls only
// (GET session polling stays unlimited).
app.use("/api/auth/*", async (c, next) => {
  if (c.req.method === "POST" && (await overLimit(c.env.RL_AUTH, clientIp(c)))) {
    return c.json({ error: "Too many attempts. Try again in a minute." }, 429);
  }
  return next();
});

app.use("/api/rpc/*", async (c, next) => {
  if (await overLimit(c.env.RL_RPC, clientIp(c))) {
    return c.json({ error: "Rate limit exceeded" }, 429);
  }
  return next();
});

app.use("/api/rpc/enterprise.submitLead", async (c, next) => {
  if (c.req.method === "POST" && (await overLimit(c.env.RL_EXTERNAL, clientIp(c)))) {
    return c.json({ error: "Too many requests. Please slow down." }, 429);
  }
  return next();
});

// B.R.O. chat spends paid LLM tokens — throttle POST turns per IP (the daily
// per-org token budget is the harder cap; this is the burst guard).
for (const broPath of ["/api/bro/chat", "/api/bro/confirm", "/api/bro/upload", "/api/bro/ingest", "/api/bro/ingest/*"]) {
  app.use(broPath, async (c, next) => {
    if (c.req.method === "POST" && (await overLimit(c.env.RL_EXTERNAL, clientIp(c)))) {
      return c.json({ error: "Too many requests. Please slow down." }, 429);
    }
    return next();
  });
}

// Public booking page: token-capability slot reads + bookings (no session).
app.use("/api/booking/*", async (c, next) => {
  if (await overLimit(c.env.RL_EXTERNAL, clientIp(c))) {
    return c.json({ error: "Rate limit exceeded" }, 429);
  }
  return next();
});

// Public share-links: token-capability reads + quote responses (no session).
app.use("/api/share/*", async (c, next) => {
  if (await overLimit(c.env.RL_EXTERNAL, clientIp(c))) {
    return c.json({ error: "Rate limit exceeded" }, 429);
  }
  return next();
});

// External proxies spend paid API quota (GEMI, Google Places).
for (const path of ["/api/gemi-lookup/*", "/api/business-registry/*", "/api/address/*"]) {
  app.use(path, async (c, next) => {
    if (await overLimit(c.env.RL_EXTERNAL, clientIp(c))) {
      return c.json({ error: "Rate limit exceeded" }, 429);
    }
    return next();
  });
}

// ── Health + version (replaces server-prod.js /health proxy + /version.json) ─
app.get("/health", (c) =>
  c.json({ status: "ok", env: c.env.APP_ENV ?? "development" }),
);
app.get("/version.json", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({
    version: c.env.APP_VERSION ?? "dev",
    env: c.env.APP_ENV ?? "development",
  });
});
app.get("/api/health/database", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    const sql = getSql(c.env);
    await sql`SELECT 1`;
    clearDatabaseCapacityCircuit();
    return c.json({ status: "ok" });
  } catch (error) {
    const response = handleDatabaseCapacityError(
      c,
      error,
      "recovery_probe",
    );
    if (response) return response;
    throw error;
  }
});

// ── Better Auth — all /api/auth/* routes ───────────────────────────────────
app.on(["GET", "POST"], "/api/auth/*", (c) => {
  const auth = createAuth(c.env, c.get("pool"));
  return auth.handler(c.req.raw);
});

// ── Custom user/org endpoints (port of convex/auth/httpApi.ts) ──────────────
registerAuthRoutes(app);

// Durable catch-up feed + authenticated hibernating WebSocket transport.
registerRealtimeRoutes(app);

// ── External integrations: GEMI lookup, avatar-source proxy, Places (Phase 5) ─
registerExternalRoutes(app);
registerShareRoutes(app);
registerBookingRoutes(app);

// ── B.R.O. agent (streaming chat + conversations) ─────────────────────────
registerBroRoutes(app);

// ── Billing (Polar.sh webhook) ────────────────────────────────────────────
registerBillingRoutes(app);

// ── Business RPC dispatch ──────────────────────────────────────────────────
app.post("/api/rpc/:name", async (c) => {
  const name = c.req.param("name");

  // Public pricing-page lead capture. It intentionally does not require an org
  // session because enterprise prospects can contact sales before signing up.
  if (name === "enterprise.submitLead") {
    try {
      const rawArgs = (await c.req.json().catch(() => ({}))) as Record<string, any>;
      const parsed = enterpriseSubmitLeadSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return c.json(
          {
            status: 400,
            code: "VALIDATION_ERROR",
            message: `Invalid arguments: ${formatArgsError(parsed.error)}`,
            retryable: false,
            requestId: c.res.headers.get("X-Korvin-Request-Id"),
          },
          400,
        );
      }
      // Bot guard (no-op when Turnstile is disabled). Public unauthenticated route.
      if (!(await verifyTurnstile(c.env, parsed.data.turnstileToken, clientIp(c)))) {
        return c.json({ error: "Verification failed. Please try again." }, 400);
      }
      const result = await submitEnterpriseLead(c.env, parsed.data);
      return c.json(result);
    } catch (err) {
      const capacityResponse = handleDatabaseCapacityError(
        c,
        err,
        `rpc:${name}`,
      );
      if (capacityResponse) return capacityResponse;
      console.error("[public rpc] enterprise.submitLead failed:", err);
      Sentry.captureException(err, { data: { rpc: name } });
      return c.json({ error: GENERIC_SERVER_ERROR }, 500);
    }
  }

  // Platform-admin (cross-tenant) family. Resolved via the platform-admin gate
  // BEFORE the org-session path — an admin has no org membership, so
  // requireOrgSession would 401 them. Kept out of rpcHandlers/MUTATION_NAMES so
  // the fail-closed registry classifier and org-scoping never touch it; validated
  // against its own adminSchemas map. Every admin.* mutation writes admin_audit.
  if (name.startsWith("admin.")) {
    const adminHandler = adminHandlers[name];
    if (!adminHandler) return c.json({
      status: 404,
      code: "RPC_NOT_FOUND",
      message: `Unknown RPC: ${name}`,
      retryable: false,
      requestId: c.res.headers.get("X-Korvin-Request-Id"),
    }, 404);
    const pool = c.get("pool");
    const auth = createAuth(c.env, pool);
    try {
      const headers = c.req.raw.headers;
      const session =
        name === "admin.logImpersonation"
          ? await requirePlatformAdminForImpersonationAudit(auth, c.env, headers)
          : await requirePlatformAdmin(auth, c.env, headers);
      const rawArgs = (await c.req.json().catch(() => ({}))) as Record<string, any>;
      // Schema is guaranteed by the module-init assertion above; keep the
      // runtime check fail-closed anyway (never dispatch unvalidated args).
      const schema = adminSchemas[name];
      if (!schema) return c.json({
        status: 500,
        code: "RPC_SCHEMA_MISSING",
        message: GENERIC_SERVER_ERROR,
        retryable: false,
        requestId: c.res.headers.get("X-Korvin-Request-Id"),
      }, 500);
      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) {
        return c.json(
          {
            status: 400,
            code: "VALIDATION_ERROR",
            message: `Invalid arguments: ${formatArgsError(parsed.error)}`,
            retryable: false,
            requestId: c.res.headers.get("X-Korvin-Request-Id"),
          },
          400,
        );
      }
      const args = parsed.data as Record<string, any>;
      if (adminMutations.includes(name)) {
        requireClientMutationId(args);
      }
      const db = getDb(c.env);
      const result = await adminHandler({ db, env: c.env, auth, headers, session, args, pool });
      return c.json(result ?? null);
    } catch (err) {
      const capacityResponse = handleDatabaseCapacityError(
        c,
        err,
        `rpc:${name}`,
      );
      if (capacityResponse) return capacityResponse;
      if (isRpcError(err)) {
        return c.json(
          {
            ...err.toJSON(),
            requestId:
              err.requestId ??
              c.res.headers.get("X-Korvin-Request-Id") ??
              requestIdFor(c.req.raw.headers),
          },
          err.status as 400,
        );
      }
      if (err instanceof HttpError) {
        return c.json({
          status: err.status,
          code: "HTTP_ERROR",
          message: err.message,
          retryable: false,
          requestId: c.res.headers.get("X-Korvin-Request-Id"),
        }, err.status as 400);
      }
      console.error(`[admin rpc] ${name} failed:`, err);
      Sentry.captureException(err, { data: { rpc: name } });
      return c.json({
        status: 500,
        code: "INTERNAL_ERROR",
        message: GENERIC_SERVER_ERROR,
        retryable: true,
        requestId: c.res.headers.get("X-Korvin-Request-Id"),
      }, 500);
    }
  }

  const handler = rpcHandlers[name];
  if (!handler) return c.json({
    status: 404,
    code: "RPC_NOT_FOUND",
    message: `Unknown RPC: ${name}`,
    retryable: false,
    requestId: c.res.headers.get("X-Korvin-Request-Id"),
  }, 404);

  const pool = c.get("pool");
  const auth = createAuth(c.env, pool);
  try {
    const headers = c.req.raw.headers;
    const session = MUTATION_NAMES.has(name)
      ? await requireWriteSession(auth, c.env, headers)
      : await requireOrgSession(auth, c.env, headers);

    // The active organization is bound to the request at dispatch time. A tab
    // switching organizations while an older request is in flight cannot make
    // that response look valid for the new scope.
    const requestedOrganizationId = c.req.header(
      "X-Korvin-Organization-Id",
    );
    if (
      c.env.SYNC_ENFORCE_ORG_HEADER === "true" &&
      !requestedOrganizationId
    ) {
      throw new RpcError({
        status: 428,
        code: "ORG_CONTEXT_REQUIRED",
        message: "Refresh the application before changing organization data.",
        retryable: false,
        requestId: c.res.headers.get("X-Korvin-Request-Id") ?? undefined,
      });
    }
    if (
      requestedOrganizationId &&
      requestedOrganizationId !== session.organizationId
    ) {
      c.header("X-Korvin-Organization-Id", session.organizationId);
      c.header(
        "X-Korvin-Sync-Cursor",
        await getSyncHighWaterCursor(c.env),
      );
      const error = new RpcError({
        status: 409,
        code: "ORG_CONTEXT_CHANGED",
        message: "The active organization changed. Refresh and try again.",
        retryable: false,
        requestId: c.res.headers.get("X-Korvin-Request-Id") ?? requestIdFor(headers),
        details: {
          requestedOrganizationId,
          activeOrganizationId: session.organizationId,
        },
      });
      return c.json(error.toJSON(), 409);
    }

    const rawArgs = (await c.req.json().catch(() => ({}))) as Record<string, any>;
    let args = rawArgs;
    const schema = rpcSchemas[name];
    if (schema) {
      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) {
        return c.json(
          {
            status: 400,
            code: "VALIDATION_ERROR",
            message: `Invalid arguments: ${formatArgsError(parsed.error)}`,
            retryable: false,
            requestId: c.res.headers.get("X-Korvin-Request-Id"),
          },
          400,
        );
      }
      args = parsed.data as Record<string, any>;
    }
    if (MUTATION_NAMES.has(name)) {
      requireClientMutationId(args);
    }
    const db = getDb(c.env);
    const result = await handler({ db, env: c.env, auth, headers, session, args, pool });
    const highWaterCursor = await getSyncHighWaterCursor(c.env);
    c.header("X-Korvin-Organization-Id", session.organizationId);
    c.header("X-Korvin-Sync-Cursor", highWaterCursor);
    return c.json(result ?? null);
  } catch (err) {
    const capacityResponse = handleDatabaseCapacityError(
      c,
      err,
      `rpc:${name}`,
    );
    if (capacityResponse) return capacityResponse;
    if (isRpcError(err)) {
      return c.json(
        {
          ...err.toJSON(),
          requestId:
            err.requestId ??
            c.res.headers.get("X-Korvin-Request-Id") ??
            requestIdFor(c.req.raw.headers),
        },
        err.status as 400,
      );
    }
    if (err instanceof HttpError) {
      return c.json({
        status: err.status,
        code: "HTTP_ERROR",
        message: err.message,
        retryable: false,
        requestId: c.res.headers.get("X-Korvin-Request-Id"),
      }, err.status as 400);
    }
    console.error(`[rpc] ${name} failed:`, err);
    // No-op unless SENTRY_DSN is configured (withSentry wrapper below).
    Sentry.captureException(err, { data: { rpc: name } });
    return c.json({
      status: 500,
      code: "INTERNAL_ERROR",
      message: GENERIC_SERVER_ERROR,
      retryable: true,
      requestId: c.res.headers.get("X-Korvin-Request-Id"),
    }, 500);
  }
});

// ── R2 avatar upload (replaces Convex storage.generateUploadUrl) ───────────
// Authorized by a short-lived HMAC token minted by media.generateAvatarUploadUrl
// (the cross-origin POST carries no session cookie).
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
app.post("/api/files", async (c) => {
  const claims = await verifyUploadToken(c.env, c.req.query("token"), Date.now());
  if (!claims) return c.json({ error: "Invalid or expired upload token" }, 401);
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0) return c.json({ error: "Empty upload" }, 400);
  if (body.byteLength > MAX_UPLOAD_BYTES) return c.json({ error: "File too large" }, 413);
  const contentType = c.req.header("content-type") || "application/octet-stream";
  const key = crypto.randomUUID();
  await c.env.FILES.put(key, body, {
    httpMetadata: { contentType },
    // Ownership stamp enforced by GET /api/files/:key.
    customMetadata: { orgId: claims.orgId, userId: claims.userId },
  });
  return c.json({ storageId: key });
});

// ── R2 file serving (replaces Convex storage.getUrl) ───────────────────────
// Requires a signed-in org member; objects are only served to the uploader or
// members of the org they were uploaded under (legacy objects without an
// ownership stamp require any valid session).
app.get("/api/files/:key", async (c) => {
  const auth = createAuth(c.env, c.get("pool"));
  const session = await getOrgSession(auth, c.env, c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);

  const key = c.req.param("key");
  if (key.startsWith(".system/")) return c.notFound();
  const obj = await c.env.FILES.get(key);
  if (!obj) return c.notFound();
  const owner = obj.customMetadata ?? {};
  if (
    owner.orgId &&
    owner.orgId !== session.organizationId &&
    owner.userId !== session.userId
  ) {
    return c.notFound();
  }
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "private, max-age=300");
  return new Response(obj.body, { headers });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

// Cron (wrangler.jsonc `triggers.crons`, hourly): scheduled report emails +
// threshold-alert digests. Failures are per-schedule (recorded on the row);
// a thrown error here would only mark the cron invocation failed.
const worker = {
  fetch: app.fetch.bind(app),
  scheduled: async (_event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(
      getSyncHighWaterCursor(env)
        .then(async (beforeCursor) => {
          const result = await runDueSchedules(env);
          await notifySyncChangesAfter(env, beforeCursor);
          return result;
        })
        .then(({ ran, due }) => {
          if (due > 0) console.log(`[schedules] cron: ${ran}/${due} due schedules ran`);
        })
        .catch((err) => {
          reportScheduledFailure(err, "schedules");
        }),
    );
    ctx.waitUntil(
      pruneSyncChanges(env).catch((err) => {
        reportScheduledFailure(err, "sync-retention");
      }),
    );
    ctx.waitUntil(
      (async () => {
        const pool = createPool(env);
        try {
          return await reconcileUnknownR2Cleanups({ env, pool });
        } finally {
          await pool.end();
        }
      })().catch((err) => {
        reportScheduledFailure(err, "r2-cleanup");
      }),
    );
    ctx.waitUntil(
      monitorNeonComputeUsage(env).catch((err) => {
        console.error("[neon usage] monitoring failed:", err);
        Sentry.captureException(err, { data: { cron: "neon-usage" } });
      }),
    );
  },
};

// Error + performance tracking. SENTRY_DSN is a committed var in
// wrangler.jsonc (production); .dev.vars leaves it unset so local dev sends
// nothing (the wrapper and every captureException become no-ops).
export default Sentry.withSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    environment: env.APP_ENV ?? "development",
    release: env.APP_VERSION,
    // Structured logs + request tracing. Sample a quarter of traces so Sentry
    // performance-unit spend stays bounded as traffic grows; raise toward 1.0
    // temporarily when actively debugging a latency issue.
    enableLogs: true,
    tracesSampleRate: 0.25,
  }),
  worker,
);
