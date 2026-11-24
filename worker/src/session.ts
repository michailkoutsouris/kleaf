import type { Env } from "./types";
import { getSql } from "./db/client";
import type { Auth } from "./auth";
import { EDITOR_ROLES } from "./lib/access";
import { RpcError } from "./lib/rpc-error";
import {
  createDatabaseCapacityError,
  isNeonComputeQuotaError,
  openDatabaseCapacityCircuit,
} from "./lib/database-capacity";
import {
  reportAuthSessionResolutionFailure,
  reportDatabaseCapacityExhausted,
} from "./lib/runtime-observability";

export type AuthSession = Awaited<ReturnType<Auth["api"]["getSession"]>>;

export interface OrgSession {
  userId: string;
  user: { id: string; email: string; name?: string | null };
  organizationId: string;
  role: string;
  sessionId?: string | null;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Membership reads go through the Neon HTTP driver (getSql), NOT the per-request
// WebSocket Pool: each is a single atomic statement, so the pool never has to
// connect for an ordinary authenticated request. Combined with Better Auth's
// cookieCache (auth.ts), a cache-hit request resolves its session + role without
// opening a WebSocket at all — the pool is left for /api/auth/* and withTxDb.
//
// Better Auth's organization plugin stores membership in the `member` table with
// camelCase columns; in Postgres those are case-sensitive, hence quoted.
async function fetchRoleForOrg(
  env: Env,
  userId: string,
  organizationId: string,
): Promise<string | null> {
  const sql = getSql(env);
  const rows = (await sql`
    SELECT "role" FROM "member"
    WHERE "userId" = ${userId} AND "organizationId" = ${organizationId}
    LIMIT 1
  `) as Array<{ role?: string }>;
  return rows[0]?.role ?? null;
}

async function fetchFirstMembership(
  env: Env,
  userId: string,
): Promise<{ organizationId: string; role: string } | null> {
  const sql = getSql(env);
  const rows = (await sql`
    SELECT "organizationId", "role" FROM "member"
    WHERE "userId" = ${userId}
    ORDER BY "createdAt" ASC
    LIMIT 1
  `) as Array<{ organizationId?: string; role?: string }>;
  const row = rows[0];
  return row?.organizationId && row.role
    ? { organizationId: row.organizationId, role: row.role }
    : null;
}

export async function resolveAuthSession(
  auth: Auth,
  headers: Headers,
): Promise<AuthSession> {
  try {
    return await auth.api.getSession({ headers });
  } catch (error) {
    if (isNeonComputeQuotaError(error)) {
      openDatabaseCapacityCircuit();
      reportDatabaseCapacityExhausted({ error, stage: "get_session" });
      throw createDatabaseCapacityError(error);
    }
    reportAuthSessionResolutionFailure(error);
    throw new RpcError({
      status: 503,
      code: "AUTH_SESSION_UNAVAILABLE",
      message: "Authentication is temporarily unavailable. Please try again.",
      retryable: true,
      cause: error,
    });
  }
}

/** Resolve organization context from an already verified Better Auth session. */
export async function getOrgSessionFromAuthSession(
  env: Env,
  session: AuthSession,
): Promise<OrgSession | null> {
  if (!session?.user) return null;

  const userId = session.user.id;
  let organizationId =
    (session.session as { activeOrganizationId?: string | null })
      .activeOrganizationId ?? null;
  let role: string | null = null;

  if (organizationId) {
    role = await fetchRoleForOrg(env, userId, organizationId);
  }
  if (!organizationId || !role) {
    const first = await fetchFirstMembership(env, userId);
    if (first) {
      organizationId = first.organizationId;
      role = first.role;
    }
  }

  if (!organizationId || !role) return null;

  return {
    userId,
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    },
    organizationId,
    role,
    sessionId:
      (session.session as { id?: string | null }).id ?? null,
  };
}

/**
 * Resolve the authenticated user + their active organization + role.
 * Returns null for an expired/missing session or membership; infrastructure
 * failures are a distinct retryable AUTH_SESSION_UNAVAILABLE error.
 */
export async function getOrgSession(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<OrgSession | null> {
  return getOrgSessionFromAuthSession(
    env,
    await resolveAuthSession(auth, headers),
  );
}

export async function requireOrgSession(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<OrgSession> {
  const s = await getOrgSession(auth, env, headers);
  if (!s) throw new HttpError(401, "Unauthorized");
  return s;
}

export async function requireWriteSession(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<OrgSession> {
  const s = await requireOrgSession(auth, env, headers);
  if (!EDITOR_ROLES.has(s.role)) throw new HttpError(403, "Forbidden");
  return s;
}

// ── platform super-admin (cross-tenant console) ─────────────────────────────
// A platform admin operates ACROSS orgs, so this session has NO organizationId —
// admin.* handlers must never org-scope. Do not weaken OrgSession.organizationId
// (the entire org-scoped handler surface depends on it); keep this distinct.
export interface PlatformSession {
  userId: string;
  user: { id: string; email: string; name?: string | null };
  isPlatformAdmin: true;
}

// Console admins are hardcoded in Worker config. Do not grant console access from
// app registration or database promotion rows.
export function platformAdminIds(env: Env): Set<string> {
  const envIds = (env.PLATFORM_ADMIN_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(envIds);
}

export async function isPlatformAdmin(env: Env, userId: string): Promise<boolean> {
  return platformAdminIds(env).has(userId);
}

export async function getPlatformAdminSession(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<PlatformSession | null> {
  const session = await resolveAuthSession(auth, headers);
  return getPlatformAdminSessionFromAuthSession(env, session);
}

async function getPlatformAdminSessionFromAuthSession(
  env: Env,
  session: AuthSession,
): Promise<PlatformSession | null> {
  if (!session?.user) return null;
  // An impersonated session must never retain platform-admin privileges, even if
  // the target user is also a platform admin. Admin work resumes only after
  // Better Auth restores the original admin session.
  if ((session.session as { impersonatedBy?: string | null }).impersonatedBy) {
    return null;
  }
  if (!(await isPlatformAdmin(env, session.user.id))) return null;
  return {
    userId: session.user.id,
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    },
    isPlatformAdmin: true,
  };
}

export async function requirePlatformAdmin(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<PlatformSession> {
  const s = await getPlatformAdminSession(auth, env, headers);
  if (!s) throw new HttpError(403, "Forbidden");
  return s;
}

export async function requirePlatformAdminForImpersonationAudit(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<PlatformSession> {
  const session = await resolveAuthSession(auth, headers);
  if (!session?.user) throw new HttpError(403, "Forbidden");

  const impersonatedBy = (session.session as { impersonatedBy?: string | null })
    .impersonatedBy;
  if (!impersonatedBy) {
    const platformSession = await getPlatformAdminSessionFromAuthSession(
      env,
      session,
    );
    if (!platformSession) throw new HttpError(403, "Forbidden");
    return platformSession;
  }
  if (!(await isPlatformAdmin(env, impersonatedBy))) {
    throw new HttpError(403, "Forbidden");
  }

  return {
    userId: impersonatedBy,
    user: { id: impersonatedBy, email: "", name: null },
    isPlatformAdmin: true,
  };
}
