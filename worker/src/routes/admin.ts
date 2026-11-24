// Platform-admin (cross-tenant) RPC family. Dispatched OUTSIDE the org-session /
// fail-closed-registry path: worker/src/index.ts intercepts `admin.*` names,
// resolves a PlatformSession via requirePlatformAdmin (hardcoded Worker allowlist),
// and calls these handlers with an AdminCtx. There is NO org scoping here by
// construction — every handler takes target ids from `args` and queries
// org-agnostically via getSql. Every MUTATION writes an admin_audit row.
//
// Note the mixed column-quoting: Better Auth tables (user/member/organization) use
// quoted camelCase; our Drizzle tables (org_subscriptions/credit_balances/
// credit_ledger/admin_audit) use snake_case.
import { sql } from "drizzle-orm";

import type { AdminHandler } from "./types";
import { adminAudit } from "../db/schema";
import { createPool, getSql, type Db } from "../db/client";
import { HttpError, platformAdminIds } from "../session";
import { generatePublicIdCandidate } from "../lib/publicIds";
import { getCustomerState, polarConfigured } from "../lib/polar";
import { runOrgMutation, runUserMutation } from "../lib/mutation-executor";
import { lockMutationResources } from "../lib/mutation-races";
import { RpcError } from "../lib/rpc-error";

const uuid = () => crypto.randomUUID();
const TOKENS_PER_CREDIT = 1000;

async function logAudit(
  tx: Db,
  actorUserId: string,
  action: string,
  targetType: string | null,
  targetId: string | null,
  metadata: unknown,
): Promise<void> {
  await tx.insert(adminAudit).values({
    id: uuid(),
    actorUserId,
    action,
    targetType,
    targetId,
    metadata,
    createdAt: Date.now(),
  });
}

function resultRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as T[] : [];
}

const clampLimit = (v: unknown, def = 50, max = 200) =>
  Math.min(Math.max(Number(v) || def, 1), max);

// ── reads ───────────────────────────────────────────────────────────────────

// Console access gate: succeeds only for a platform admin (the dispatcher already
// enforced requirePlatformAdmin), so the console can 403-detect on load.
const whoami: AdminHandler = async ({ session }) => ({
  userId: session.userId,
  email: session.user.email,
  name: session.user.name ?? null,
});

const listOrgs: AdminHandler = async ({ env, args }) => {
  const sql = getSql(env);
  const limit = clampLimit(args.limit);
  const offset = Math.max(0, Number(args.offset) || 0);
  const rows = await sql`
    SELECT o."id", o."name", o."slug", o."createdAt" AS created_at,
      (SELECT count(*)::int FROM "member" m WHERE m."organizationId" = o."id") AS members,
      s.plan, s.status, s.is_custom, s.trial_ends_at, s.current_period_end,
      (SELECT (COALESCE(b.allowance_millicredits,0) + COALESCE(b.topup_millicredits,0)) / ${TOKENS_PER_CREDIT}
         FROM credit_balances b WHERE b.organization_id = o."id") AS credits_remaining
    FROM "organization" o
    LEFT JOIN org_subscriptions s ON s.organization_id = o."id"
    ORDER BY o."createdAt" DESC
    LIMIT ${limit} OFFSET ${offset}
  `;
  return { orgs: rows };
};

const listUsers: AdminHandler = async ({ env, args }) => {
  const sql = getSql(env);
  const limit = clampLimit(args.limit);
  const offset = Math.max(0, Number(args.offset) || 0);
  const search = String(args.search ?? "").trim();
  const like = `%${search}%`;

  const hardcodedAdminIds = platformAdminIds(env);
  const rows = search
    ? await sql`
        SELECT u."id", u."email", u."name", u."createdAt" AS created_at,
               u."role", u."banned", u."banReason" AS ban_reason,
               (SELECT count(*)::int FROM "member" m WHERE m."userId" = u."id") AS memberships
        FROM "user" u
        WHERE u."email" ILIKE ${like} OR u."name" ILIKE ${like}
        ORDER BY u."createdAt" DESC
        LIMIT ${limit} OFFSET ${offset}
      `
    : await sql`
        SELECT u."id", u."email", u."name", u."createdAt" AS created_at,
               u."role", u."banned", u."banReason" AS ban_reason,
               (SELECT count(*)::int FROM "member" m WHERE m."userId" = u."id") AS memberships
        FROM "user" u
        ORDER BY u."createdAt" DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
  const [countRow] = (search
    ? ((await sql`
        SELECT count(*)::int AS total FROM "user" u
        WHERE u."email" ILIKE ${like} OR u."name" ILIKE ${like}
      `) as Array<{ total: number }>)
    : ((await sql`SELECT count(*)::int AS total FROM "user"`) as Array<{ total: number }>));

  return {
    users: (rows as Array<Record<string, unknown>>).map((row) => ({
      ...row,
      is_platform_admin: hardcodedAdminIds.has(String(row.id)),
    })),
    total: countRow?.total ?? 0,
    limit,
    offset,
  };
};

const getOrg: AdminHandler = async ({ env, args }) => {
  const organizationId = String(args.organizationId ?? "");
  if (!organizationId) throw new HttpError(400, "organizationId required");
  const sql = getSql(env);
  const [org] = (await sql`
    SELECT "id", "name", "slug", "createdAt" AS created_at FROM "organization" WHERE "id" = ${organizationId} LIMIT 1
  `) as Array<Record<string, unknown>>;
  if (!org) throw new HttpError(404, "Organization not found");
  const members = await sql`
    SELECT m."userId" AS user_id, m.role, u."email", u."name"
    FROM "member" m JOIN "user" u ON u."id" = m."userId"
    WHERE m."organizationId" = ${organizationId}
    ORDER BY m."createdAt" ASC
  `;
  const [subscription] = (await sql`
    SELECT plan, status, is_custom, seat_limit, org_limit, credit_allowance, features,
           trial_ends_at, current_period_start, current_period_end, cancel_at_period_end,
           polar_customer_id, polar_subscription_id
    FROM org_subscriptions WHERE organization_id = ${organizationId} LIMIT 1
  `) as Array<Record<string, unknown>>;
  const [balance] = (await sql`
    SELECT allowance_millicredits, topup_millicredits, period_end
    FROM credit_balances WHERE organization_id = ${organizationId} LIMIT 1
  `) as Array<Record<string, unknown>>;
  const ledger = await sql`
    SELECT public_id, kind, millicredits, balance_after, source, created_at
    FROM credit_ledger WHERE organization_id = ${organizationId}
    ORDER BY created_at DESC LIMIT 20
  `;
  return { org, members, subscription: subscription ?? null, balance: balance ?? null, ledger };
};

const getPolarCustomerStateHandler: AdminHandler = async ({ env, args }) => {
  const organizationId = String(args.organizationId ?? "");
  if (!organizationId) throw new HttpError(400, "organizationId required");
  if (!polarConfigured(env)) throw new HttpError(503, "Billing isn't available yet.");
  return { state: await getCustomerState(env, organizationId) };
};

const getUser: AdminHandler = async ({ env, args }) => {
  const userId = String(args.userId ?? "");
  if (!userId) throw new HttpError(400, "userId required");
  const sql = getSql(env);
  const [user] = (await sql`
    SELECT "id", "email", "name", "emailVerified" AS email_verified, "createdAt" AS created_at
    FROM "user" WHERE "id" = ${userId} LIMIT 1
  `) as Array<Record<string, unknown>>;
  if (!user) throw new HttpError(404, "User not found");
  const memberships = await sql`
    SELECT m."organizationId" AS organization_id, m.role, o."name"
    FROM "member" m JOIN "organization" o ON o."id" = m."organizationId"
    WHERE m."userId" = ${userId}
    ORDER BY m."createdAt" ASC
  `;
  return {
    user,
    memberships,
    isPlatformAdmin: platformAdminIds(env).has(userId),
  };
};

const listAdmins: AdminHandler = async ({ env }) => {
  const sql = getSql(env);
  const ids = [...platformAdminIds(env)];
  if (ids.length === 0) return { admins: [] };
  const rows = (await sql`
    SELECT u."id" AS user_id, u."email", u."name"
    FROM "user" u
    WHERE u."id" = ANY(${ids})
    ORDER BY u."email" ASC
  `) as Array<{ user_id: string; email: string | null; name: string | null }>;
  const byId = new Map(rows.map((row) => [row.user_id, row]));
  return {
    admins: ids.map((id) => ({
      user_id: id,
      email: byId.get(id)?.email ?? null,
      name: byId.get(id)?.name ?? null,
      source: "hardcoded",
    })),
  };
};

const listAudit: AdminHandler = async ({ env, args }) => {
  const sql = getSql(env);
  const limit = clampLimit(args.limit);
  const rows = await sql`
    SELECT a.id, a.actor_user_id, a.action, a.target_type, a.target_id, a.metadata, a.created_at,
           u."email" AS actor_email
    FROM admin_audit a LEFT JOIN "user" u ON u."id" = a.actor_user_id
    ORDER BY a.created_at DESC LIMIT ${limit}
  `;
  return { audit: rows };
};

const listLeads: AdminHandler = async ({ env, args }) => {
  const sql = getSql(env);
  const limit = clampLimit(args.limit);
  const offset = Math.max(0, Number(args.offset) || 0);
  const status = args.status != null ? String(args.status) : null;
  const rows = status
    ? await sql`
        SELECT public_id, company_name, contact_name, email, phone, message,
               seats_estimate, orgs_estimate, status, source, assigned_to_user_id,
               internal_notes, created_at, updated_at
        FROM enterprise_leads
        WHERE status = ${status}
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
    : await sql`
        SELECT public_id, company_name, contact_name, email, phone, message,
               seats_estimate, orgs_estimate, status, source, assigned_to_user_id,
               internal_notes, created_at, updated_at
        FROM enterprise_leads
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
  const [countRow] = (status
    ? ((await sql`
        SELECT count(*)::int AS total FROM enterprise_leads WHERE status = ${status}
      `) as Array<{ total: number }>)
    : ((await sql`SELECT count(*)::int AS total FROM enterprise_leads`) as Array<{ total: number }>));
  return { leads: rows, total: countRow?.total ?? 0, limit, offset };
};

const listReports: AdminHandler = async ({ env, args }) => {
  const sql = getSql(env);
  const limit = clampLimit(args.limit);
  const offset = Math.max(0, Number(args.offset) || 0);
  const kind = args.kind != null ? String(args.kind) : null;
  const status = args.status != null ? String(args.status) : null;

  if (kind === "feature") {
    const reports = status
      ? await sql`
        SELECT 'feature' AS kind, f.id, f.organization_id, o."name" AS organization_name,
               f.user_id, u."email" AS user_email, f.title, f.description, f.status,
               f.priority AS priority, NULL::text AS severity, f.created_at, f.updated_at
        FROM feature_requests f
        LEFT JOIN "organization" o ON o."id" = f.organization_id
        LEFT JOIN "user" u ON u."id" = f.user_id
        WHERE f.status = ${status}
        ORDER BY f.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
      : await sql`
        SELECT 'feature' AS kind, f.id, f.organization_id, o."name" AS organization_name,
               f.user_id, u."email" AS user_email, f.title, f.description, f.status,
               f.priority AS priority, NULL::text AS severity, f.created_at, f.updated_at
        FROM feature_requests f
        LEFT JOIN "organization" o ON o."id" = f.organization_id
        LEFT JOIN "user" u ON u."id" = f.user_id
        ORDER BY f.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    return { reports, limit, offset };
  }

  if (kind === "bug") {
    const reports = status
      ? await sql`
        SELECT 'bug' AS kind, b.id, b.organization_id, o."name" AS organization_name,
               b.user_id, u."email" AS user_email, b.title, b.description, b.status,
               NULL::text AS priority, b.severity AS severity, b.created_at, b.updated_at
        FROM bug_reports b
        LEFT JOIN "organization" o ON o."id" = b.organization_id
        LEFT JOIN "user" u ON u."id" = b.user_id
        WHERE b.status = ${status}
        ORDER BY b.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
      : await sql`
        SELECT 'bug' AS kind, b.id, b.organization_id, o."name" AS organization_name,
               b.user_id, u."email" AS user_email, b.title, b.description, b.status,
               NULL::text AS priority, b.severity AS severity, b.created_at, b.updated_at
        FROM bug_reports b
        LEFT JOIN "organization" o ON o."id" = b.organization_id
        LEFT JOIN "user" u ON u."id" = b.user_id
        ORDER BY b.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    return { reports, limit, offset };
  }

  const reports = status
    ? await sql`
        SELECT 'feature' AS kind, f.id, f.organization_id, o."name" AS organization_name,
               f.user_id, u."email" AS user_email, f.title, f.description, f.status,
               f.priority AS priority, NULL::text AS severity, f.created_at, f.updated_at
        FROM feature_requests f
        LEFT JOIN "organization" o ON o."id" = f.organization_id
        LEFT JOIN "user" u ON u."id" = f.user_id
        WHERE f.status = ${status}
        UNION ALL
        SELECT 'bug' AS kind, b.id, b.organization_id, o."name" AS organization_name,
               b.user_id, u."email" AS user_email, b.title, b.description, b.status,
               NULL::text AS priority, b.severity AS severity, b.created_at, b.updated_at
        FROM bug_reports b
        LEFT JOIN "organization" o ON o."id" = b.organization_id
        LEFT JOIN "user" u ON u."id" = b.user_id
        WHERE b.status = ${status}
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
    : await sql`
        SELECT 'feature' AS kind, f.id, f.organization_id, o."name" AS organization_name,
               f.user_id, u."email" AS user_email, f.title, f.description, f.status,
               f.priority AS priority, NULL::text AS severity, f.created_at, f.updated_at
        FROM feature_requests f
        LEFT JOIN "organization" o ON o."id" = f.organization_id
        LEFT JOIN "user" u ON u."id" = f.user_id
        UNION ALL
        SELECT 'bug' AS kind, b.id, b.organization_id, o."name" AS organization_name,
               b.user_id, u."email" AS user_email, b.title, b.description, b.status,
               NULL::text AS priority, b.severity AS severity, b.created_at, b.updated_at
        FROM bug_reports b
        LEFT JOIN "organization" o ON o."id" = b.organization_id
        LEFT JOIN "user" u ON u."id" = b.user_id
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
  return { reports, limit, offset };
};

// ── mutations (each writes admin_audit) ─────────────────────────────────────

const FEATURE_KEYS = ["reportBuilder", "myData", "accountingExport", "multiOrg", "bulkIngest", "sso"];

// Set (enterprise/custom) entitlement overrides on an org and optionally apply the
// credit allowance to its live balance. isCustom=true so resolveEntitlements'
// overrides win over the catalog.
const setEntitlements: AdminHandler = async ({ env, pool, session, args }) => {
  const organizationId = String(args.organizationId ?? "");
  if (!organizationId) throw new HttpError(400, "organizationId required");
  const plan = args.plan != null ? String(args.plan) : "enterprise";
  const status = args.status != null ? String(args.status) : "active";
  const seatLimit = args.seatLimit != null ? Number(args.seatLimit) : null;
  const orgLimit = args.orgLimit != null ? Number(args.orgLimit) : null;
  const creditAllowance = args.creditAllowance != null ? Number(args.creditAllowance) : null;
  const features =
    args.features && typeof args.features === "object"
      ? FEATURE_KEYS.reduce((acc, k) => {
          acc[k] = Boolean((args.features as Record<string, unknown>)[k]);
          return acc;
        }, {} as Record<string, boolean>)
      : null;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool,
      organizationId,
      operationName: "admin.setEntitlements",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    }, async ({ tx }) => {
      await lockMutationResources(tx, [
        { table: "organization", publicId: organizationId },
        { table: "org_subscriptions", publicId: organizationId },
        { table: "credit_balances", publicId: organizationId },
      ]);
      const organizationResult = await tx.execute(sql`
        SELECT "id" FROM "organization"
        WHERE "id" = ${organizationId}
        FOR UPDATE
      `);
      if (resultRows(organizationResult).length === 0) {
        throw new HttpError(404, "Organization not found");
      }
      const now = Date.now();
      await tx.execute(sql`
        INSERT INTO org_subscriptions
          (id, organization_id, created_at, updated_at, plan, status, is_custom,
           seat_limit, org_limit, credit_allowance, features)
        VALUES (${uuid()}, ${organizationId}, ${now}, ${now}, ${plan}, ${status}, true,
           ${seatLimit}, ${orgLimit}, ${creditAllowance}, ${features ? JSON.stringify(features) : null}::jsonb)
        ON CONFLICT (organization_id) DO UPDATE SET
          plan = ${plan}, status = ${status}, is_custom = true,
          seat_limit = ${seatLimit}, org_limit = ${orgLimit}, credit_allowance = ${creditAllowance},
          features = ${features ? JSON.stringify(features) : null}::jsonb, updated_at = ${now}
      `);

      const entityKinds = ["orgSubscriptions", "adminAudit"];
      if (args.applyCredits && creditAllowance != null && creditAllowance > 0) {
        const allowanceMc = Math.max(0, Math.round(creditAllowance)) * TOKENS_PER_CREDIT;
        await tx.execute(sql`
          INSERT INTO credit_balances
            (id, organization_id, allowance_millicredits, topup_millicredits, period_end, updated_at)
          VALUES (${uuid()}, ${organizationId}, ${allowanceMc}, 0, ${null}, ${now})
          ON CONFLICT (organization_id) DO UPDATE SET
            allowance_millicredits = ${allowanceMc}, period_end = ${null}, updated_at = ${now}
        `);
        await tx.execute(sql`
          INSERT INTO credit_ledger
            (id, organization_id, created_at, public_id, kind, millicredits, source, user_id)
          VALUES (${uuid()}, ${organizationId}, ${now}, ${generatePublicIdCandidate("creditLedger")},
                  'admin_adjust', ${allowanceMc}, ${"admin:" + session.userId}, ${session.userId})
        `);
        entityKinds.push("creditBalances", "creditLedger");
      }

      await logAudit(tx, session.userId, "entitlements.set", "organization", organizationId, {
        plan, status, seatLimit, orgLimit, creditAllowance, features,
        applyCredits: Boolean(args.applyCredits),
        clientMutationId: args.clientMutationId,
      });
      return {
        result: { ok: true },
        entityKinds,
        touchedSyncIds: [`organization:${organizationId}`],
      };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const setUserBan: AdminHandler = async ({ env, pool, session, args }) => {
  const userId = String(args.userId ?? "");
  if (!userId) throw new HttpError(400, "userId required");
  if (userId === session.userId) throw new HttpError(400, "You can't ban your own account.");
  const banned = Boolean(args.banned);
  if (banned && platformAdminIds(env).has(userId)) {
    throw new HttpError(400, "Hardcoded platform admins cannot be banned from the console.");
  }
  const reason = banned ? String(args.reason ?? "Banned from console") : null;
  const activePool = pool ?? createPool(env);
  try {
    return await runUserMutation({
      pool: activePool,
      userId,
      operationName: "admin.setUserBan",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    }, async ({ tx }) => {
      await lockMutationResources(tx, [{ table: "user", publicId: userId }]);
      const targetResult = await tx.execute(sql`
        SELECT "id", "email" FROM "user"
        WHERE "id" = ${userId}
        FOR UPDATE
      `);
      if (resultRows(targetResult).length === 0) throw new HttpError(404, "User not found");
      await tx.execute(sql`
        UPDATE "user" SET
          "banned" = ${banned},
          "banReason" = ${reason},
          "banExpires" = ${null},
          "updatedAt" = now()
        WHERE "id" = ${userId}
      `);
      if (banned) {
        await tx.execute(sql`DELETE FROM "session" WHERE "userId" = ${userId}`);
      }
      await logAudit(
        tx,
        session.userId,
        banned ? "user.ban" : "user.unban",
        "user",
        userId,
        { reason, sessionsRevoked: banned, clientMutationId: args.clientMutationId },
      );
      return { result: { ok: true } };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const cleanNullableText = (value: unknown) => {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
};

const updateLead: AdminHandler = async ({ env, pool, session, args }) => {
  const publicId = String(args.publicId ?? "");
  if (!publicId) throw new HttpError(400, "publicId required");
  const activePool = pool ?? createPool(env);
  try {
    // Enterprise leads can predate both users and organizations, so this
    // platform-owned mutation coordinates through the acting admin's user receipt.
    return await runUserMutation({
      pool: activePool,
      userId: session.userId,
      operationName: "admin.updateLead",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    }, async ({ tx }) => {
      await lockMutationResources(tx, [{ table: "enterprise_leads", publicId }]);
      const leadResult = await tx.execute(sql`
        SELECT public_id, status, assigned_to_user_id, internal_notes
        FROM enterprise_leads
        WHERE public_id = ${publicId}
        FOR UPDATE
      `);
      const lead = resultRows<{
        public_id: string;
        status: string;
        assigned_to_user_id: string | null;
        internal_notes: string | null;
      }>(leadResult)[0];
      if (!lead) throw new HttpError(404, "Lead not found");

      const nextStatus = args.status != null ? String(args.status) : lead.status;
      const assignedToUserId = Object.hasOwn(args, "assignedToUserId")
        ? cleanNullableText(args.assignedToUserId)
        : lead.assigned_to_user_id;
      const internalNotes = Object.hasOwn(args, "internalNotes")
        ? cleanNullableText(args.internalNotes)
        : lead.internal_notes;
      const now = Date.now();
      await tx.execute(sql`
        UPDATE enterprise_leads
        SET status = ${nextStatus},
            assigned_to_user_id = ${assignedToUserId},
            internal_notes = ${internalNotes},
            updated_at = ${now}
        WHERE public_id = ${publicId}
      `);
      await logAudit(tx, session.userId, "lead.update", "enterprise_lead", publicId, {
        status: nextStatus,
        assignedToUserId,
        clientMutationId: args.clientMutationId,
      });
      return { result: { ok: true } };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const FEATURE_REPORT_STATUSES = new Set([
  "open",
  "under_review",
  "planned",
  "in_progress",
  "completed",
  "declined",
]);
const BUG_REPORT_STATUSES = new Set([
  "open",
  "confirmed",
  "in_progress",
  "resolved",
  "closed",
  "wont_fix",
]);

const updateReport: AdminHandler = async ({ env, pool, session, args }) => {
  const kind = String(args.kind ?? "");
  const id = String(args.id ?? "");
  const status = String(args.status ?? "");
  if (!id) throw new HttpError(400, "id required");
  if (kind === "feature") {
    if (!FEATURE_REPORT_STATUSES.has(status)) {
      throw new HttpError(400, "Invalid feature status");
    }
  } else if (kind === "bug") {
    if (!BUG_REPORT_STATUSES.has(status)) {
      throw new HttpError(400, "Invalid bug status");
    }
  } else {
    throw new HttpError(400, "Invalid report kind");
  }

  // The report's organization id is immutable and supplies the receipt/feed
  // scope. It is re-read and locked inside the transaction before mutation.
  const readSql = getSql(env);
  const scopeRows = kind === "feature"
    ? await readSql`SELECT organization_id FROM feature_requests WHERE id = ${id} LIMIT 1`
    : await readSql`SELECT organization_id FROM bug_reports WHERE id = ${id} LIMIT 1`;
  const organizationId = String((scopeRows[0] as { organization_id?: unknown } | undefined)?.organization_id ?? "");
  if (!organizationId) throw new HttpError(404, "Report not found");

  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool,
      organizationId,
      operationName: "admin.updateReport",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      const table = kind === "feature" ? "feature_requests" : "bug_reports";
      await lockMutationResources(tx, [{ table, publicId: id }]);
      const currentResult = kind === "feature"
        ? await tx.execute(sql`
            SELECT id, organization_id, status, version, deleted_at
            FROM feature_requests
            WHERE id = ${id} AND organization_id = ${organizationId}
            FOR UPDATE
          `)
        : await tx.execute(sql`
            SELECT id, organization_id, status, version, deleted_at
            FROM bug_reports
            WHERE id = ${id} AND organization_id = ${organizationId}
            FOR UPDATE
          `);
      const current = resultRows<{
        id: string;
        organization_id: string;
        status: string;
        version: number | null;
        deleted_at: number | null;
      }>(currentResult)[0];
      if (!current) throw new HttpError(404, "Report not found");
      const currentVersion = Number(current.version ?? 1);
      if (current.deleted_at != null || (expectedVersion != null && currentVersion !== expectedVersion)) {
        throw new RpcError({
          status: 409,
          code: "VERSION_CONFLICT",
          message: current.deleted_at != null
            ? "The report was deleted by another change."
            : "The report changed since it was loaded.",
          retryable: false,
          details: {
            expectedVersion: expectedVersion ?? null,
            currentVersion,
            tombstone: current.deleted_at != null,
            current: {
              id: current.id,
              kind,
              status: current.status,
              version: currentVersion,
              deletedAt: current.deleted_at,
            },
          },
        });
      }

      const now = Date.now();
      const updatedResult = kind === "feature"
        ? expectedVersion == null
          ? await tx.execute(sql`
              UPDATE feature_requests
              SET status = ${status}, version = GREATEST(COALESCE(version, 0), 1) + 1,
                  updated_at = ${now}, updated_by_user_id = ${session.userId}
              WHERE id = ${id} AND organization_id = ${organizationId} AND deleted_at IS NULL
              RETURNING id, version
            `)
          : await tx.execute(sql`
              UPDATE feature_requests
              SET status = ${status}, version = GREATEST(COALESCE(version, 0), 1) + 1,
                  updated_at = ${now}, updated_by_user_id = ${session.userId}
              WHERE id = ${id} AND organization_id = ${organizationId}
                AND deleted_at IS NULL AND version = ${expectedVersion}
              RETURNING id, version
            `)
        : expectedVersion == null
          ? await tx.execute(sql`
              UPDATE bug_reports
              SET status = ${status}, version = GREATEST(COALESCE(version, 0), 1) + 1,
                  updated_at = ${now}, updated_by_user_id = ${session.userId}
              WHERE id = ${id} AND organization_id = ${organizationId} AND deleted_at IS NULL
              RETURNING id, version
            `)
          : await tx.execute(sql`
              UPDATE bug_reports
              SET status = ${status}, version = GREATEST(COALESCE(version, 0), 1) + 1,
                  updated_at = ${now}, updated_by_user_id = ${session.userId}
              WHERE id = ${id} AND organization_id = ${organizationId}
                AND deleted_at IS NULL AND version = ${expectedVersion}
              RETURNING id, version
            `);
      const updated = resultRows<{ id: string; version: number }>(updatedResult)[0];
      if (!updated) {
        throw new RpcError({
          status: 409,
          code: "VERSION_CONFLICT",
          message: "The report changed before the update completed.",
          retryable: true,
          details: { expectedVersion: expectedVersion ?? null },
        });
      }
      await logAudit(tx, session.userId, "report.update", kind, id, {
        status,
        clientMutationId: args.clientMutationId,
      });
      return {
        result: { ok: true, version: Number(updated.version) },
        entityKinds: [kind === "feature" ? "featureRequests" : "bugReports", "adminAudit"],
        touchedSyncIds: [`${kind}:${id}`],
      };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

// Audit an impersonation performed via Better Auth's /api/auth/admin/* endpoints
// (the console calls impersonateUser directly; this records it in admin_audit).
const logImpersonation: AdminHandler = async ({ env, pool, session, args }) => {
  const targetUserId = String(args.targetUserId ?? "");
  const action = args.action === "stop" ? "stop" : "start";
  const phase = ["requested", "completed", "failed"].includes(String(args.phase))
    ? String(args.phase)
    : "completed";
  if (!targetUserId && action === "start") throw new HttpError(400, "targetUserId required");
  if (action === "start") {
    if (platformAdminIds(env).has(targetUserId)) {
      throw new HttpError(400, "Platform admins cannot be impersonated.");
    }
  }
  const activePool = pool ?? createPool(env);
  try {
    // This records coordination around Better Auth, but does not itself mutate
    // the target user. The acting admin therefore owns the durable receipt.
    return await runUserMutation({
      pool: activePool,
      userId: session.userId,
      operationName: "admin.logImpersonation",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    }, async ({ tx, clientMutationId }) => {
      await lockMutationResources(tx, [{
        table: "admin_impersonation",
        publicId: String(args.requestId ?? `${action}:${targetUserId || clientMutationId}`),
      }]);
      await logAudit(tx, session.userId, `impersonate.${action}`, "user", targetUserId || null, {
        phase,
        requestId: args.requestId ?? null,
        clientMutationId: args.clientMutationId,
      });
      return { result: { ok: true } };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const adminHandlers: Record<string, AdminHandler> = {
  "admin.whoami": whoami,
  "admin.listUsers": listUsers,
  "admin.listOrgs": listOrgs,
  "admin.getOrg": getOrg,
  "admin.getPolarCustomerState": getPolarCustomerStateHandler,
  "admin.getUser": getUser,
  "admin.listAdmins": listAdmins,
  "admin.listAudit": listAudit,
  "admin.listLeads": listLeads,
  "admin.updateLead": updateLead,
  "admin.listReports": listReports,
  "admin.updateReport": updateReport,
  "admin.setEntitlements": setEntitlements,
  "admin.setUserBan": setUserBan,
  "admin.logImpersonation": logImpersonation,
};

// Durable receipt scope for each cross-tenant console mutation. Leads and
// impersonation audit phases have no organization/user target state of their
// own, so the acting platform admin is their explicit coordination owner.
export const adminMutationScopes = {
  "admin.setEntitlements": "target-organization",
  "admin.setUserBan": "target-user",
  "admin.updateLead": "actor-user",
  "admin.updateReport": "report-organization",
  "admin.logImpersonation": "actor-user",
} as const;

// Names that mutate — used only for documentation/tests; all admin.* names are
// gated identically by requirePlatformAdmin in the dispatcher.
export const adminMutations = Object.keys(adminMutationScopes);
