import type { Pool } from "@neondatabase/serverless";
import type { Hono } from "hono";
import type { Auth } from "../auth";

import { createAuth } from "../auth";
import { getSql } from "../db/client";
import {
  parseSyncCursor,
  resolveCatchUpWindow,
  syncHubName,
  type SyncScopeType,
} from "../lib/sync-cursor";
import { RpcError } from "../lib/rpc-error";
import { reportSyncTransportFailure } from "../lib/runtime-observability";
import {
  getOrgSessionFromAuthSession,
  resolveAuthSession,
} from "../session";
import type { Env } from "../types";

type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;
type ScopeType = SyncScopeType;

const RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const MAX_PAGE_SIZE = 1_000;

interface AuthorizedScope {
  scopeType: ScopeType;
  scopeId: string;
  userId: string;
  sessionId: string;
}

function parseScopeType(value: string | undefined): ScopeType | null {
  return value === "organization" || value === "user" ? value : null;
}

export async function authorizeSyncScope(
  auth: Auth,
  appEnv: Env,
  headers: Headers,
  scopeType: ScopeType,
  scopeId: string,
): Promise<AuthorizedScope | null> {
  const authSession = await resolveAuthSession(auth, headers);
  if (!authSession?.user) return null;
  const userId = authSession.user.id;
  const sessionId = String(
    (authSession.session as { id?: string | null }).id ?? "",
  );
  if (!sessionId) return null;

  if (scopeType === "user") {
    return scopeId === userId
      ? { scopeType, scopeId, userId, sessionId }
      : null;
  }

  const orgSession = await getOrgSessionFromAuthSession(appEnv, authSession);
  return orgSession?.organizationId === scopeId
    ? { scopeType, scopeId, userId, sessionId }
    : null;
}

export async function getSyncHighWaterCursor(env: Env): Promise<string> {
  const sql = getSql(env);
  const rows = (await sql`
    SELECT COALESCE(MAX(cursor), 0)::text AS cursor
    FROM sync_changes
  `) as Array<{ cursor: string }>;
  return String(rows[0]?.cursor ?? "0");
}

export async function notifySyncScope(
  env: Env,
  scopeType: ScopeType,
  scopeId: string,
  highWaterCursor?: string,
): Promise<void> {
  const cursor = highWaterCursor ?? (await getSyncHighWaterCursor(env));
  const hub = env.SYNC_HUB.getByName(syncHubName(scopeType, scopeId));
  await hub.notify(cursor);
}

export async function notifySyncChangesAfter(
  env: Env,
  afterCursor: string,
): Promise<void> {
  const after = parseSyncCursor(afterCursor);
  if (after === null) return;
  const sql = getSql(env);
  const scopes = (await sql`
    SELECT
      scope_type AS "scopeType",
      scope_id AS "scopeId",
      MAX(cursor)::text AS "highWaterCursor"
    FROM sync_changes
    WHERE cursor > ${after.toString()}
      AND scope_type IN ('organization', 'user')
    GROUP BY scope_type, scope_id
  `) as Array<{
    scopeType: ScopeType;
    scopeId: string;
    highWaterCursor: string;
  }>;
  await Promise.all(
    scopes.map((scope) =>
      notifySyncScope(
        env,
        scope.scopeType,
        scope.scopeId,
        String(scope.highWaterCursor),
      ),
    ),
  );
}

export async function pruneSyncChanges(env: Env): Promise<void> {
  const cutoff = Date.now() - RETENTION_MS;
  const sql = getSql(env);
  await sql`
    WITH deleted AS (
      DELETE FROM sync_changes
      WHERE created_at < ${cutoff}
      RETURNING cursor
    ), boundary AS (
      SELECT MAX(cursor) AS cursor FROM deleted
    )
    INSERT INTO sync_feed_state (singleton, minimum_replay_cursor)
    SELECT 1, cursor FROM boundary WHERE cursor IS NOT NULL
    ON CONFLICT (singleton) DO UPDATE
    SET minimum_replay_cursor = GREATEST(
      sync_feed_state.minimum_replay_cursor,
      EXCLUDED.minimum_replay_cursor
    )
  `;
}

export function registerRealtimeRoutes(app: App) {
  app.get("/api/sync/changes", async (c) => {
    const scopeType = parseScopeType(c.req.query("scopeType"));
    const scopeId = c.req.query("scopeId")?.trim();
    const after = parseSyncCursor(c.req.query("after"));
    const requestedLimit = Number(c.req.query("limit") ?? "500");
    if (!scopeType || !scopeId || after === null) {
      return c.json({ error: "Invalid sync scope or cursor" }, 400);
    }
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(requestedLimit)))
      : 500;

    const authorized = await authorizeSyncScope(
      createAuth(c.env, c.get("pool")),
      c.env,
      c.req.raw.headers,
      scopeType,
      scopeId,
    );
    if (!authorized) return c.json({ error: "Forbidden" }, 403);

    const sql = getSql(c.env);
    // Read the page before the watermark. A concurrent change committed after
    // the page query is never skipped: non-reset responses advance only to the
    // last returned scope change (or remain at `after`).
    const rawChanges = await sql`
        SELECT
          cursor::text AS cursor,
          scope_type AS "scopeType",
          scope_id AS "scopeId",
          transaction_id::text AS "transactionId",
          entity_kind AS "entityKind",
          entity_public_id AS "entityPublicId",
          operation,
          row_version AS "rowVersion",
          invalidation_tags AS "invalidationTags",
          actor_user_id AS "actorUserId",
          client_mutation_id AS "clientMutationId",
          created_at AS "createdAt"
        FROM sync_changes
        WHERE scope_type = ${scopeType}
          AND scope_id = ${scopeId}
          AND cursor > ${after.toString()}
        ORDER BY cursor ASC
        LIMIT ${limit + 1}
      `;
    const cursorBounds = await sql`
      SELECT
        state.minimum_replay_cursor::text AS minimum,
        COALESCE((SELECT MAX(cursor) FROM sync_changes), 0)::text AS maximum
      FROM sync_feed_state state
      WHERE state.singleton = 1
    `;

    const bounds = (cursorBounds as Array<{ minimum: string; maximum: string }>)[0];
    const minimum = BigInt(String(bounds?.minimum ?? "0"));
    const maximum = BigInt(String(bounds?.maximum ?? "0"));
    const allChanges = rawChanges as Array<Record<string, unknown> & { cursor: string }>;
    const hasMore = allChanges.length > limit;
    const changes = hasMore ? allChanges.slice(0, limit) : allChanges;
    const { highWaterCursor, resetRequired } = resolveCatchUpWindow({
      after,
      minimumReplayCursor: minimum,
      maximum,
      returnedCursors: changes.map((change) => String(change.cursor)),
      hasMore,
    });

    c.header("Cache-Control", "no-store");
    c.header("X-Korvin-Sync-Cursor", highWaterCursor);
    return c.json({ changes, highWaterCursor, resetRequired });
  });

  app.get("/api/sync/connect", async (c) => {
    if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
      return c.json({ error: "WebSocket upgrade required" }, 426);
    }
    const scopeType = parseScopeType(c.req.query("scopeType"));
    const scopeId = c.req.query("scopeId")?.trim();
    if (!scopeType || !scopeId) {
      return c.json({ error: "Invalid sync scope" }, 400);
    }

    const authorized = await authorizeSyncScope(
      createAuth(c.env, c.get("pool")),
      c.env,
      c.req.raw.headers,
      scopeType,
      scopeId,
    );
    if (!authorized) return c.json({ error: "Forbidden" }, 403);

    const requestId =
      c.res.headers.get("X-Korvin-Request-Id") ?? crypto.randomUUID();
    const headers = new Headers({
      Upgrade: "websocket",
      "X-Korvin-Request-Id": requestId,
      "X-Korvin-Sync-Scope-Type": scopeType,
      "X-Korvin-Sync-Scope-Id": scopeId,
      "X-Korvin-Sync-User-Id": authorized.userId,
      "X-Korvin-Sync-Session-Id": authorized.sessionId,
    });
    const startedAt = Date.now();
    let stage: "hub_lookup" | "hub_fetch" | "hub_response" = "hub_lookup";
    try {
      const hub = c.env.SYNC_HUB.getByName(syncHubName(scopeType, scopeId));
      stage = "hub_fetch";
      const response = await hub.fetch(
        new Request("https://sync-hub.internal/connect", { headers }),
      );
      if (response.status !== 101) {
        stage = "hub_response";
        const error = new Error("SyncHub rejected a verified WebSocket upgrade");
        reportSyncTransportFailure({
          error,
          component: "worker",
          stage,
          scopeType,
          requestId,
          durationMs: Date.now() - startedAt,
        });
        throw new RpcError({
          status: 503,
          code: "SYNC_TRANSPORT_UNAVAILABLE",
          message: "Realtime updates are temporarily unavailable. Retrying.",
          retryable: true,
          requestId,
          cause: error,
        });
      }
      return response;
    } catch (error) {
      if (error instanceof RpcError) throw error;
      reportSyncTransportFailure({
        error,
        component: "worker",
        stage,
        scopeType,
        requestId,
        durationMs: Date.now() - startedAt,
      });
      throw new RpcError({
        status: 503,
        code: "SYNC_TRANSPORT_UNAVAILABLE",
        message: "Realtime updates are temporarily unavailable. Retrying.",
        retryable: true,
        requestId,
        cause: error,
      });
    }
  });
}
