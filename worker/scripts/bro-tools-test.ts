// Verifies the B.R.O. read-tool layer end-to-end against dev Neon: every tool
// maps to a real handler, is invoked with a real OrgSession (org-scoped), and
// returns data ONLY for the caller's org. Also checks the budget meter and the
// read-only guarantee (no tool is marked mutating in Phase 2).
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { rpcHandlers } from "../src/routes/registry";
import { BRO_TOOLS, BRO_TOOLS_BY_NAME } from "../src/bro/tools";
import { customerHandlers } from "../src/routes/customers";
import { recordUsage, tokensUsedToday, utcDay } from "../src/bro/usage";

// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });

const orgA = `bro-A-${Date.now()}`;
const orgB = `bro-B-${Date.now()}`;
const now = Date.now();
const session = (org: string, role = "owner") => ({
  organizationId: org,
  userId: `u-${org}`,
  user: { id: `u-${org}`, email: `${role}@t.gr`, name: role },
  role,
});
const ctx = (org: string, args: Record<string, unknown>, role = "owner") =>
  ({ db, pool, env: {} as any, session: session(org, role), args } as any);

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};

try {
  // ── 1. every tool references a real handler + is read-only ────────────────
  for (const tool of BRO_TOOLS) {
    check(`tool ${tool.name} → real handler ${tool.rpc}`, !!rpcHandlers[tool.rpc]);
    check(`tool ${tool.name} is read-only`, tool.mutates !== true);
  }

  // ── 2. seed one customer in each org via the REAL handler ────────────────
  await (customerHandlers as any)["customers.upsertCustomer"](
    ctx(orgA, { customerType: "individual", fullName: "Org A Customer", country: "GR", clientMutationId: "bro-a" }),
  );
  await (customerHandlers as any)["customers.upsertCustomer"](
    ctx(orgB, { customerType: "individual", fullName: "Org B Customer", country: "GR", clientMutationId: "bro-b" }),
  );

  // ── 3. list_customers tool returns ONLY the caller org's rows ────────────
  const listTool = BRO_TOOLS_BY_NAME.get("list_customers")!;
  const handler = rpcHandlers[listTool.rpc];
  const aRows: any = await handler(ctx(orgA, listTool.buildArgs!({})));
  const aList = Array.isArray(aRows) ? aRows : aRows?.customers ?? [];
  const aNames = aList.map((c: any) => c.fullName ?? c.full_name);
  check("list_customers (org A) sees org A only", aNames.includes("Org A Customer") && !aNames.includes("Org B Customer"), JSON.stringify(aNames));

  const bRows: any = await handler(ctx(orgB, listTool.buildArgs!({})));
  const bList = Array.isArray(bRows) ? bRows : bRows?.customers ?? [];
  const bNames = bList.map((c: any) => c.fullName ?? c.full_name);
  check("list_customers (org B) sees org B only", bNames.includes("Org B Customer") && !bNames.includes("Org A Customer"), JSON.stringify(bNames));

  // ── 4. limit clamp: >200 is capped ───────────────────────────────────────
  check("limit clamps to 200", listTool.buildArgs!({ limit: 9999 }).limit === 200);
  check("limit default is 50", listTool.buildArgs!({}).limit === 50);

  // ── 5. a couple more tools execute without throwing ──────────────────────
  for (const name of ["list_inventory_items", "list_invoices", "list_recent_activity"]) {
    const tool = BRO_TOOLS_BY_NAME.get(name)!;
    try {
      await rpcHandlers[tool.rpc](ctx(orgA, tool.buildArgs ? tool.buildArgs({}) : {}));
      check(`tool ${name} executes`, true);
    } catch (e: any) {
      check(`tool ${name} executes`, false, e?.message);
    }
  }

  // ── 6. usage meter increments + reads back per (org, user, day) ──────────
  check("no usage yet", (await tokensUsedToday(db, orgA, `u-${orgA}`, now)) === 0);
  // env {} → BILLING_ENABLED unset → agent_usage telemetry only (no credit ledger).
  await recordUsage(db, {} as any, orgA, `u-${orgA}`, now, 1000, 500);
  await recordUsage(db, {} as any, orgA, `u-${orgA}`, now, 200, 100);
  const used = await tokensUsedToday(db, orgA, `u-${orgA}`, now);
  check("usage sums input+output across turns", used === 1800, String(used));
  check("usage is org-scoped", (await tokensUsedToday(db, orgB, `u-${orgB}`, now)) === 0);
  check("utcDay is YYYY-MM-DD", /^\d{4}-\d{2}-\d{2}$/.test(utcDay(now)));
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  for (const org of [orgA, orgB]) {
    for (const tbl of ["customers", "activity_log", "mutation_receipts", "agent_usage", "agent_messages", "agent_conversations"]) {
      await pool.query(`DELETE FROM "${tbl}" WHERE organization_id=$1`, [org]).catch(() => undefined);
    }
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
