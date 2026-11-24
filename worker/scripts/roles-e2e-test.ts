// End-to-end multi-tenant role verification through the REAL HTTP stack:
// sign-up → session cookie → org membership per role → RPC dispatcher gates,
// privileged endpoints, and Better Auth member management.
//   DATABASE_URL=... BASE=http://localhost:8787 bun scripts/roles-e2e-test.ts
import { Pool } from "@neondatabase/serverless";

const BASE = process.env.BASE ?? "http://localhost:8787";
// Better Auth enforces a CSRF origin check on its own mutation endpoints
// (sign-up/create-org/member-mgmt) when a cookie is present. ORIGIN must be a
// trusted origin: the dev server (wrangler dev) can run with prod vars, so this
// defaults to the production URL and is overridable.
const ORIGIN = process.env.ORIGIN ?? "https://app.lmkorvin.com";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now();
const PASSWORD = "RoleCheck-12345";
const ROLES = ["owner", "admin", "editor", "viewer"] as const;
type Role = (typeof ROLES)[number];

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};

const cookies: Record<Role, string> = { owner: "", admin: "", editor: "", viewer: "" };
const emails: Record<Role, string> = {
  owner: `rolecheck-owner-${stamp}@test.gr`,
  admin: `rolecheck-admin-${stamp}@test.gr`,
  editor: `rolecheck-editor-${stamp}@test.gr`,
  viewer: `rolecheck-viewer-${stamp}@test.gr`,
};

const grabCookies = (res: Response, prev = "") => {
  const jar = new Map<string, string>(
    prev.split("; ").filter(Boolean).map((c) => [c.split("=")[0], c] as [string, string]),
  );
  for (const sc of res.headers.getSetCookie?.() ?? []) {
    const pair = sc.split(";")[0];
    jar.set(pair.split("=")[0], pair);
  }
  return [...jar.values()].join("; ");
};

const authPost = async (path: string, body: unknown, cookie: string) => {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: ORIGIN },
    body: JSON.stringify(body),
  });
  return res;
};

const rpc = async (role: Role, name: string, args: Record<string, unknown> = {}) =>
  fetch(`${BASE}/api/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: cookies[role], origin: ORIGIN },
    body: JSON.stringify(args),
  });

let orgId = "";
try {
  // ── 1. sign up all four users ─────────────────────────────────────────────
  for (const role of ROLES) {
    const res = await authPost("/api/auth/sign-up/email", {
      email: emails[role], password: PASSWORD, name: `Role ${role}`,
    }, "");
    check(`sign-up ${role} (HTTP ${res.status})`, res.ok);
    cookies[role] = grabCookies(res);
  }

  // ── 2. owner creates the org ──────────────────────────────────────────────
  const orgRes = await authPost("/api/auth/organization/create", {
    name: `RoleCheck ${stamp}`, slug: `rolecheck-${stamp}`,
  }, cookies.owner);
  const orgBody: any = await orgRes.json().catch(() => ({}));
  orgId = orgBody?.id ?? orgBody?.organization?.id ?? "";
  check(`owner created org (HTTP ${orgRes.status})`, orgRes.ok && !!orgId, JSON.stringify(orgBody).slice(0, 120));

  // ── 3. seed admin/editor/viewer memberships directly (skips email invites) ─
  for (const role of ["admin", "editor", "viewer"] as const) {
    const { rows } = await pool.query('SELECT "id" FROM "user" WHERE "email" = $1', [emails[role]]);
    await pool.query(
      'INSERT INTO "member" ("id","organizationId","userId","role","createdAt") VALUES ($1,$2,$3,$4,NOW())',
      [crypto.randomUUID(), orgId, rows[0].id, role],
    );
  }

  // ── 4. everyone activates the org ─────────────────────────────────────────
  for (const role of ROLES) {
    const res = await authPost("/api/auth/organization/set-active", { organizationId: orgId }, cookies[role]);
    cookies[role] = grabCookies(res, cookies[role]);
    check(`set-active ${role} (HTTP ${res.status})`, res.ok);
  }

  // ── 5. reads: every role can list ─────────────────────────────────────────
  for (const role of ROLES) {
    const res = await rpc(role, "customers.listCustomers", {});
    check(`read customers as ${role} → 200`, res.status === 200, `got ${res.status}`);
  }

  // ── 6. writes: editor+ allowed, viewer rejected at the dispatcher ─────────
  for (const role of ROLES) {
    const res = await rpc(role, "customers.upsertCustomer", {
      customerType: "individual", fullName: `Cust by ${role}`, country: "GR",
      clientMutationId: `role-e2e-${role}-${stamp}`,
    });
    const expected = role === "viewer" ? 403 : 200;
    check(`write customer as ${role} → ${expected}`, res.status === expected, `got ${res.status}`);
  }

  // ── 7. history reversal: owners/admins only (role gate is INSIDE the
  //       handler, so we must send valid args to reach it) ──────────────────
  for (const role of ROLES) {
    const res = await rpc(role, "activity.reverse", { id: "00000000-0000-0000-0000-000000000000" });
    const allowed = role === "owner" || role === "admin";
    if (allowed) {
      const body: any = await res.json().catch(() => ({}));
      check(`reverse as ${role} → allowed (reaches handler)`, res.status === 200 && body?.reversed === false, `got ${res.status} ${JSON.stringify(body).slice(0, 60)}`);
    } else {
      check(`reverse as ${role} → 403`, res.status === 403, `got ${res.status}`);
    }
  }

  // ── 8. settings update: manager-only (owner/admin), matching the AC model
  //       and the canManage-gated settings page. ────────────────────────────
  for (const role of ROLES) {
    const res = await rpc(role, "settings.updateSettings", {
      baseRegisterAmount: 111, currency: "EUR", clientMutationId: `role-set-${role}-${stamp}`,
    });
    const expected = role === "owner" || role === "admin" ? 200 : 403;
    check(`update settings as ${role} → ${expected}`, res.status === expected, `got ${res.status}`);
  }

  // ── 9. data management endpoints: owner-only ──────────────────────────────
  for (const role of ROLES) {
    const res = await fetch(`${BASE}/api/organization/export-data`, {
      headers: { cookie: cookies[role] },
    });
    const expected = role === "owner" ? 200 : 403;
    check(`export-data as ${role} → ${expected}`, res.status === expected, `got ${res.status}`);
  }

  // ── 10. member management via Better Auth AC (member.update statement):
  //       owner/admin may set roles, editor/viewer are rejected. ────────────
  const { rows: viewerRows } = await pool.query('SELECT "id" FROM "member" WHERE "organizationId"=$1 AND "role"=$2', [orgId, "viewer"]);
  const viewerMemberId = viewerRows[0].id;
  for (const role of ROLES) {
    const res = await authPost("/api/auth/organization/update-member-role", {
      organizationId: orgId, memberId: viewerMemberId, role: "viewer",
    }, cookies[role]);
    const allowed = role === "owner" || role === "admin";
    check(`update-member-role as ${role} → ${allowed ? "allowed" : "denied"}`, allowed ? res.ok : !res.ok, `got ${res.status}`);
  }

  // ── 11. destructive org-data endpoints (my code, the ones the UI calls):
  //       delete-with-data + clear-data are owner-only. Test DENIAL for the
  //       non-owners (no side effects); owner success is implied by the
  //       owner-only guard and not exercised here to keep the org intact. ────
  for (const role of ["admin", "editor", "viewer"] as const) {
    const del = await fetch(`${BASE}/api/organization/delete-with-data`, {
      method: "DELETE", headers: { cookie: cookies[role], origin: ORIGIN },
    });
    check(`delete-with-data as ${role} → 403`, del.status === 403, `got ${del.status}`);
    const clear = await fetch(`${BASE}/api/organization/data`, {
      method: "DELETE", headers: { cookie: cookies[role], origin: ORIGIN },
    });
    check(`clear-data as ${role} → 403`, clear.status === 403, `got ${clear.status}`);
  }

  // ── 12. cross-tenant: viewer's read is scoped to THIS org only ────────────
  const listRes = await rpc("viewer", "customers.listCustomers", {});
  const customers: any = await listRes.json().catch(() => []);
  const names = (Array.isArray(customers) ? customers : customers?.customers ?? []).map((c: any) => c.fullName ?? c.full_name);
  check("viewer sees only this org's rows", names.every((n: string) => String(n).startsWith("Cust by")), JSON.stringify(names).slice(0, 80));
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  // cleanup: org data, org, members, users
  if (orgId) {
    for (const t of ["activity_log", "customers", "settings", "mutation_receipts"]) {
      await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [orgId]).catch(() => undefined);
    }
    await pool.query('DELETE FROM "member" WHERE "organizationId"=$1', [orgId]).catch(() => undefined);
    await pool.query('DELETE FROM "invitation" WHERE "organizationId"=$1', [orgId]).catch(() => undefined);
    await pool.query('DELETE FROM "organization" WHERE "id"=$1', [orgId]).catch(() => undefined);
  }
  for (const role of ROLES) {
    const { rows } = await pool.query('SELECT "id" FROM "user" WHERE "email"=$1', [emails[role]]).catch(() => ({ rows: [] as any[] }));
    if (rows[0]?.id) {
      await pool.query('DELETE FROM "session" WHERE "userId"=$1', [rows[0].id]).catch(() => undefined);
      await pool.query('DELETE FROM "account" WHERE "userId"=$1', [rows[0].id]).catch(() => undefined);
      await pool.query('DELETE FROM "user" WHERE "id"=$1', [rows[0].id]).catch(() => undefined);
    }
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
