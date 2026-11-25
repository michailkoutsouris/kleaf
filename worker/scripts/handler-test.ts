// Direct handler test against Neon — bypasses `wrangler dev` (which serves a
// stale bundle in this environment). The stock-count cases of the inventory
// surface, still on Postgres. Run:  DATABASE_URL=... bun scripts/handler-test.ts
import { getDb } from "../src/db/client";
import { stockCountHandlers } from "../src/routes/stockCountsPostgres";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-test",
  organizationId: `test-org-${Date.now()}`,
  role: "owner",
  user: { id: "u-test", email: "t@test" },
};
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  stockCountHandlers[name]({
    db,
    env,
    auth: null as never,
    headers: new Headers(),
    session,
    args,
  });

// Mandatory-location rule: every test org needs a default location before
// creating inventory items.
{
  const { getSql } = await import("../src/db/client");
  const sql = getSql(env);
  await sql`
    INSERT INTO locations (id, organization_id, public_id, created_at, name, type, is_default, is_active)
    VALUES (${crypto.randomUUID()}, ${session.organizationId}, 'LOC-TESTSEED', ${Date.now()}, 'Test HQ', 'warehouse', true, true)
  `;
}

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── items ───────────────────────────────────────────────────────────────────
// Categories, items, movements, the low-stock list and deletes run on the
// business file (tests/local/inventory.test.ts); the stock count below only
// needs an item with 15 in stock, so it is seeded here.
const item = { id: "ITM-TESTSEED" };
{
  const { getSql } = await import("../src/db/client");
  await getSql(env)`
    INSERT INTO inventory_items (id, organization_id, public_id, created_at, sku, item_name, current_stock, location_id)
    VALUES (${crypto.randomUUID()}, ${session.organizationId}, ${item.id}, ${Date.now()}, 'SKU1', 'Bolt', 15, 'LOC-TESTSEED')
  `;
}

// ── stock count reconcile ───────────────────────────────────────────────────
const rc = await call("inventory.reconcileStockCount", {
  syncId: "STK-AAAA1111",
  items: [{ itemId: item.id, countItemId: "SCI-AAAA1111", movementId: "MOV-DDDD4444", countedQuantity: 20 }],
  clientMutationId: "rc1",
});
check("reconcile adjustment", rc.movements?.some((m: any) => m.movementType === "adjustment"));
const stockOf = async () => {
  const { getSql } = await import("../src/db/client");
  const [row] = await getSql(env)`
    SELECT current_stock FROM inventory_items WHERE organization_id = ${session.organizationId} AND public_id = ${item.id}
  `;
  return Number(row?.current_stock);
};
check("item now 20", (await stockOf()) === 20);
await call("inventory.reconcileStockCount", {
  syncId: "STK-AAAA1111",
  items: [{ itemId: item.id, countItemId: "SCI-AAAA1111", countedQuantity: 999 }],
  clientMutationId: "rc2",
});
check("reconcile idempotent (still 20)", (await stockOf()) === 20);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
