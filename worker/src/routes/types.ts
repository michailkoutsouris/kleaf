import type { Pool } from "@neondatabase/serverless";
import type { Auth } from "../auth";
import type { Db } from "../db/client";
import type { LocalDb, LocalPool } from "../local/database";
import type { OrgSession, PlatformSession } from "../session";
import type { Env } from "../types";

export interface RpcCtx {
  db: Db;
  env: Env;
  auth: Auth;
  headers: Headers;
  session: OrgSession;
  // The per-request Neon pool (the same one `auth` is bound to). Optional so the
  // direct handler-test harnesses can omit it; handlers that need it fall back
  // to `createPool(env)`.
  pool?: Pool;
  // RPC args are validated per-handler (Phase 4 ports the full zod schemas).
  args: Record<string, any>;
}

export type RpcHandler = (ctx: RpcCtx) => Promise<unknown>;

// Cross-tenant platform-admin handlers (admin.* family). Distinct ctx: the
// session is a PlatformSession (NO organizationId — never org-scope), and these
// are dispatched OUTSIDE the org-session/registry path. Handlers take target ids
// from `args`, must query org-agnostically, and write an admin_audit row on write.
export interface AdminCtx {
  db: Db;
  env: Env;
  auth: Auth;
  headers: Headers;
  session: PlatformSession;
  pool?: Pool;
  args: Record<string, any>;
}

export type AdminHandler = (ctx: AdminCtx) => Promise<unknown>;

// ── handlers ported to the business file (ADR-0002) ─────────────────────────

/** Where a change came from; History shows it in place of a person. */
export type ChangeSource = "desktop" | "browser" | `mcp:${string}`;

/**
 * The fixed local owner every local-service call runs as: one constant
 * organization per business file and no user (user-id columns stay null).
 */
export interface LocalSession {
  organizationId: string;
  userId: null;
  role: "owner";
  changeSource: ChangeSource;
}

export interface LocalRpcCtx {
  /** Read connection: sees committed data only and refuses writes. */
  db: LocalDb;
  /** Write transactions; refused unless the registry classifies the call as a mutation. */
  pool: LocalPool;
  session: LocalSession;
  args: Record<string, any>;
}

export type LocalRpcHandler = (ctx: LocalRpcCtx) => Promise<unknown>;
