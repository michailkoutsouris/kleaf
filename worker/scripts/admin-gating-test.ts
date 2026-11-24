// Platform-admin gating + cross-tenant handler test — runs directly against Neon.
//   DATABASE_URL=... bun scripts/admin-gating-test.ts
// Verifies: isPlatformAdmin (hardcoded env allowlist only), and that the admin.*
// handlers are cross-tenant (no org scoping), write custom entitlement overrides,
// block hardcoded-admin impersonation/ban, and audit writes.
import { getSql } from "../src/db/client";
import { getDb } from "../src/db/client";
import { isPlatformAdmin } from "../src/session";
import { adminHandlers } from "../src/routes/admin";
import type { Env } from "../src/types";
import type { AdminCtx } from "../src/routes/types";

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const base = `admin-test-${Date.now()}`;
const sql = getSql({ DATABASE_URL: dbUrl } as Env);
const uuid = () => crypto.randomUUID();

let failed = 0;
const check = (label: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failed += 1;
};

// Minimal AdminCtx for direct handler calls (handlers use env+session+args only).
const ctx = (env: Env, userId: string, args: Record<string, unknown>): AdminCtx => ({
  db: getDb(env),
  env,
  auth: {} as never,
  headers: new Headers(),
  session: { userId, user: { id: userId, email: `${userId}@t`, name: "T" }, isPlatformAdmin: true },
  args,
});

async function main() {
  const envBase = { DATABASE_URL: dbUrl } as Env;
  const adminUser = `${base}-admin`;
  const outsider = `${base}-outsider`;
  const breakGlass = `${base}-breakglass`;
  const orgA = `${base}-orgA`;
  const orgB = `${base}-orgB`;
  const leadPublicId = `ELD-${base.slice(-8).toUpperCase().padEnd(8, "X").replace(/[^A-Z0-9]/g, "X")}`;
  const featureId = `${base}-feature`;
  const bugId = `${base}-bug`;

  // seed two orgs (cross-tenant) + a subscription on A
  await sql`INSERT INTO "organization" (id, name, slug, "createdAt") VALUES (${orgA}, ${orgA}, ${orgA}, now()), (${orgB}, ${orgB}, ${orgB}, now())`;
  await sql`INSERT INTO org_subscriptions (id, organization_id, created_at, plan, status) VALUES (${uuid()}, ${orgA}, ${Date.now()}, 'growth', 'active')`;

  // ── isPlatformAdmin gate ──
  check("outsider is NOT admin", (await isPlatformAdmin(envBase, outsider)) === false);
  check("unlisted user is NOT admin", (await isPlatformAdmin(envBase, adminUser)) === false);
  const envBreakGlass = {
    DATABASE_URL: dbUrl,
    PLATFORM_ADMIN_USER_IDS: `${adminUser}, ${breakGlass}`,
  } as Env;
  check("hardcoded env allowlist → admin", (await isPlatformAdmin(envBreakGlass, adminUser)) === true);
  check("second hardcoded id → admin", (await isPlatformAdmin(envBreakGlass, breakGlass)) === true);
  check("hardcoded id is NOT admin without the env var", (await isPlatformAdmin(envBase, breakGlass)) === false);
  check("hardcoded admin remains authorized", (await isPlatformAdmin(envBreakGlass, adminUser)) === true);

  // ── cross-tenant reads (no org scoping) ──
  const orgs = (await adminHandlers["admin.listOrgs"](ctx(envBreakGlass, adminUser, {}))) as { orgs: any[] };
  const ids = orgs.orgs.map((o) => o.id);
  check("listOrgs is cross-tenant (sees BOTH seeded orgs)", ids.includes(orgA) && ids.includes(orgB));
  const detail = (await adminHandlers["admin.getOrg"](ctx(envBreakGlass, adminUser, { organizationId: orgA }))) as any;
  check("getOrg reaches any org's subscription", detail.subscription?.plan === "growth");

  // ── user list + ban audit path ──
  await sql`
    INSERT INTO "user" ("id", "email", "name", "emailVerified", "createdAt", "updatedAt", "role", "banned")
    VALUES (${outsider}, ${`${outsider}@t`}, ${"Outsider"}, false, now(), now(), 'user', false)
    ON CONFLICT ("id") DO NOTHING
  `;
  await sql`
    INSERT INTO "user" ("id", "email", "name", "emailVerified", "createdAt", "updatedAt", "role", "banned")
    VALUES (${breakGlass}, ${`${breakGlass}@t`}, ${"Hardcoded"}, false, now(), now(), 'user', false)
    ON CONFLICT ("id") DO NOTHING
  `;
  const listedUsers = (await adminHandlers["admin.listUsers"](
    ctx(envBreakGlass, adminUser, { search: outsider }),
  )) as { users: any[] };
  check("listUsers returns matching users", listedUsers.users.some((u) => u.id === outsider));
  await adminHandlers["admin.setUserBan"](
    ctx(envBreakGlass, adminUser, { userId: outsider, banned: true, reason: "test" }),
  );
  const [bannedUser] = (await sql`SELECT "banned" FROM "user" WHERE "id" = ${outsider}`) as any[];
  check("setUserBan bans the target", bannedUser?.banned === true);
  await adminHandlers["admin.setUserBan"](
    ctx(envBreakGlass, adminUser, { userId: outsider, banned: false }),
  );
  const [unbannedUser] = (await sql`SELECT "banned" FROM "user" WHERE "id" = ${outsider}`) as any[];
  check("setUserBan unbans the target", unbannedUser?.banned === false);

  let hardcodedBanBlocked = false;
  try {
    await adminHandlers["admin.setUserBan"](
      ctx(envBreakGlass, adminUser, { userId: breakGlass, banned: true, reason: "test" }),
    );
  } catch {
    hardcodedBanBlocked = true;
  }
  check("setUserBan blocks hardcoded admins", hardcodedBanBlocked);

  // ── setEntitlements writes custom overrides + applies credits + audits ──
  await adminHandlers["admin.setEntitlements"](
    ctx(envBreakGlass, adminUser, {
      organizationId: orgB,
      plan: "enterprise",
      seatLimit: 50,
      creditAllowance: 25000,
      features: { reportBuilder: true, sso: true },
      applyCredits: true,
    }),
  );
  const [subB] = (await sql`SELECT is_custom, seat_limit, credit_allowance, plan FROM org_subscriptions WHERE organization_id = ${orgB}`) as any[];
  check("setEntitlements → is_custom + overrides", subB?.is_custom === true && Number(subB?.seat_limit) === 50 && subB?.plan === "enterprise");
  const [balB] = (await sql`SELECT allowance_millicredits FROM credit_balances WHERE organization_id = ${orgB}`) as any[];
  check("setEntitlements applyCredits → balance seeded (25000 credits)", Number(balB?.allowance_millicredits) === 25_000_000);

  // ── enterprise leads + report triage ──
  await sql`
    INSERT INTO enterprise_leads
      (id, public_id, company_name, email, status, source, created_at, updated_at)
    VALUES (${uuid()}, ${leadPublicId}, ${"Admin Test Ltd"}, ${`${base}@lead.test`}, 'new', 'test', ${Date.now()}, ${Date.now()})
  `;
  const leads = (await adminHandlers["admin.listLeads"](ctx(envBreakGlass, adminUser, {}))) as { leads: any[] };
  check("listLeads returns enterprise leads", leads.leads.some((l) => l.public_id === leadPublicId));
  await adminHandlers["admin.updateLead"](
    ctx(envBreakGlass, adminUser, { publicId: leadPublicId, status: "contacted", internalNotes: "called" }),
  );
  const [leadAfter] = (await sql`SELECT status, internal_notes FROM enterprise_leads WHERE public_id = ${leadPublicId}`) as any[];
  check("updateLead changes status + notes", leadAfter?.status === "contacted" && leadAfter?.internal_notes === "called");

  await sql`
    INSERT INTO feature_requests
      (id, organization_id, created_at, user_id, title, description, status, priority)
    VALUES (${featureId}, ${orgA}, ${Date.now()}, ${outsider}, 'Feature', 'Feature body', 'open', 'medium')
  `;
  await sql`
    INSERT INTO bug_reports
      (id, organization_id, created_at, user_id, title, description, status, severity)
    VALUES (${bugId}, ${orgA}, ${Date.now()}, ${outsider}, 'Bug', 'Bug body', 'open', 'high')
  `;
  const reports = (await adminHandlers["admin.listReports"](ctx(envBreakGlass, adminUser, {}))) as { reports: any[] };
  check("listReports returns feature and bug reports", reports.reports.some((r) => r.id === featureId) && reports.reports.some((r) => r.id === bugId));
  await adminHandlers["admin.updateReport"](
    ctx(envBreakGlass, adminUser, { kind: "bug", id: bugId, status: "confirmed" }),
  );
  const [bugAfter] = (await sql`SELECT status FROM bug_reports WHERE id = ${bugId}`) as any[];
  check("updateReport changes bug status", bugAfter?.status === "confirmed");

  // ── hardcoded admin impersonation guard ──
  let hardcodedImpersonationBlocked = false;
  try {
    await adminHandlers["admin.logImpersonation"](
      ctx(envBreakGlass, adminUser, { targetUserId: breakGlass, action: "start" }),
    );
  } catch {
    hardcodedImpersonationBlocked = true;
  }
  check("logImpersonation blocks hardcoded admins", hardcodedImpersonationBlocked);

  const auditRequestId = crypto.randomUUID();
  await adminHandlers["admin.logImpersonation"](
    ctx(envBreakGlass, adminUser, {
      targetUserId: outsider,
      action: "start",
      phase: "requested",
      requestId: auditRequestId,
    }),
  );
  const auditIntent = (await sql`
    SELECT metadata FROM admin_audit
    WHERE actor_user_id = ${adminUser} AND action = 'impersonate.start'
    ORDER BY created_at DESC LIMIT 1
  `) as Array<{ metadata: { phase?: string; requestId?: string } | null }>;
  check(
    "impersonation audit records a durable requested phase",
    auditIntent[0]?.metadata?.phase === "requested" && auditIntent[0]?.metadata?.requestId === auditRequestId,
  );

  // ── audit rows written for mutations ──
  const audit = (await adminHandlers["admin.listAudit"](ctx(envBreakGlass, adminUser, {}))) as { audit: any[] };
  const actions = new Set(audit.audit.map((a) => a.action));
  check("audit has entitlements/user/lead/report actions", actions.has("entitlements.set") && actions.has("user.ban") && actions.has("user.unban") && actions.has("lead.update") && actions.has("report.update"));

  // cleanup
  await sql`DELETE FROM enterprise_leads WHERE public_id = ${leadPublicId}`;
  await sql`DELETE FROM feature_requests WHERE id = ${featureId}`;
  await sql`DELETE FROM bug_reports WHERE id = ${bugId}`;
  for (const o of [orgA, orgB]) {
    await sql`DELETE FROM credit_ledger WHERE organization_id = ${o}`;
    await sql`DELETE FROM credit_balances WHERE organization_id = ${o}`;
    await sql`DELETE FROM org_subscriptions WHERE organization_id = ${o}`;
  }
  await sql`DELETE FROM "organization" WHERE id LIKE ${base + "%"}`;
  await sql`DELETE FROM "user" WHERE id LIKE ${base + "%"}`;
  await sql`DELETE FROM admin_audit WHERE actor_user_id LIKE ${base + "%"}`;

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll admin gating tests passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
