import { DurableObject } from "cloudflare:workers";
import * as Sentry from "@sentry/cloudflare";

import type { Env } from "../types";
import { shouldAdvanceSyncCursor } from "../lib/sync-cursor";
import {
  reportSyncTransportFailure,
  type SyncTransportStage,
} from "../lib/runtime-observability";

export type SyncScopeType = "organization" | "user";

export interface SyncSocketAttachment {
  scopeType: SyncScopeType;
  scopeId: string;
  userId: string;
  sessionId: string;
  connectedAt: number;
}

/**
 * Per-scope hibernating WebSocket coordinator. PostgreSQL remains the source
 * of truth: this object durably remembers only the last announced cursor and
 * broadcasts a payload-free "changes_available" hint.
 */
export class SyncHubBase extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      try {
        this.ctx.storage.sql.exec(`
          CREATE TABLE IF NOT EXISTS _sql_schema_migrations (
            id INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE TABLE IF NOT EXISTS hub_state (
            singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
            scope_type TEXT,
            scope_id TEXT,
            high_water_cursor TEXT NOT NULL DEFAULT '0'
          );
          INSERT OR IGNORE INTO hub_state (singleton) VALUES (1);
          INSERT OR IGNORE INTO _sql_schema_migrations (id) VALUES (1);
        `);
      } catch (error) {
        reportSyncTransportFailure({
          error,
          component: "durable_object",
          stage: "sqlite_init",
        });
        throw error;
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }

    const scopeType = request.headers.get("X-Korvin-Sync-Scope-Type");
    const scopeId = request.headers.get("X-Korvin-Sync-Scope-Id")?.trim();
    const userId = request.headers.get("X-Korvin-Sync-User-Id")?.trim();
    const sessionId = request.headers.get("X-Korvin-Sync-Session-Id")?.trim();
    const requestId = request.headers.get("X-Korvin-Request-Id")?.trim();
    if (
      (scopeType !== "organization" && scopeType !== "user") ||
      !scopeId ||
      !userId ||
      !sessionId
    ) {
      return new Response("Invalid verified sync identity", { status: 403 });
    }

    let stage: SyncTransportStage = "state_read";
    const startedAt = Date.now();
    try {
      const state = this.ctx.storage.sql
        .exec<{ scope_type: string | null; scope_id: string | null }>(
          "SELECT scope_type, scope_id FROM hub_state WHERE singleton = 1",
        )
        .one();
      if (
        (state.scope_type && state.scope_type !== scopeType) ||
        (state.scope_id && state.scope_id !== scopeId)
      ) {
        return new Response("Sync scope does not match object identity", {
          status: 409,
        });
      }
      stage = "state_write";
      this.ctx.storage.sql.exec(
        "UPDATE hub_state SET scope_type = ?, scope_id = ? WHERE singleton = 1",
        scopeType,
        scopeId,
      );

      stage = "websocket_pair";
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      const attachment: SyncSocketAttachment = {
        scopeType,
        scopeId,
        userId,
        sessionId,
        connectedAt: Date.now(),
      };
      stage = "serialize_attachment";
      server.serializeAttachment(attachment);
      stage = "accept_websocket";
      this.ctx.acceptWebSocket(server, [scopeType, scopeId]);
      stage = "upgrade_response";
      return new Response(null, { status: 101, webSocket: client });
    } catch (error) {
      reportSyncTransportFailure({
        error,
        component: "durable_object",
        stage,
        scopeType,
        requestId,
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }

  async notify(highWaterCursor: string): Promise<void> {
    const current = this.ctx.storage.sql
      .exec<{ high_water_cursor: string }>(
        "SELECT high_water_cursor FROM hub_state WHERE singleton = 1",
      )
      .one().high_water_cursor;
    if (!shouldAdvanceSyncCursor(current, highWaterCursor)) return;

    // Persist before broadcasting so an eviction or failed send cannot regress
    // the hub's durable high-water mark.
    this.ctx.storage.sql.exec(
      "UPDATE hub_state SET high_water_cursor = ? WHERE singleton = 1",
      highWaterCursor,
    );

    const message = JSON.stringify({
      type: "changes_available",
      highWaterCursor,
    });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        try {
          socket.close(1011, "Notification delivery failed");
        } catch {
          // Socket was already gone; hibernation storage needs no cleanup.
        }
      }
    }
  }

  async getHighWaterCursor(): Promise<string> {
    return this.ctx.storage.sql
      .exec<{ high_water_cursor: string }>(
        "SELECT high_water_cursor FROM hub_state WHERE singleton = 1",
      )
      .one().high_water_cursor;
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    // Keep the application protocol intentionally one-way. A client may send a
    // literal ping solely to verify that a restored hibernating socket is alive.
    if (typeof message === "string" && message === "ping") {
      socket.send("pong");
    }
  }

  async webSocketClose(
    socket: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    try {
      socket.close(code, reason);
    } catch {
      // Already closed.
    }
  }
}

// Durable Objects have their own lifecycle and WebSocket callbacks, outside
// the default Worker's fetch wrapper. Instrument the exported class explicitly
// so hibernation restore, socket delivery, and RPC failures use the same release
// and environment as the Worker entrypoint.
export const SyncHub = Sentry.instrumentDurableObjectWithSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    environment: env.APP_ENV ?? "development",
    release: env.APP_VERSION,
    enableLogs: true,
    tracesSampleRate: 0.25,
  }),
  SyncHubBase,
);
