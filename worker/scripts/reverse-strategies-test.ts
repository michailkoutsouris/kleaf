// Entity-specific reversal strategies: the purchase_order guards. The settings,
// inventory_item and customer_sale cases run on the business file
// (tests/local/settings.test.ts, tests/local/inventory.test.ts,
// tests/local/sales.test.ts).
// Run: DATABASE_URL=... bun scripts/reverse-strategies-test.ts
import { getDb, createPool } from "../src/db/client";
import { inventoryHandlers } from "../src/routes/inventory";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import { analyzeReverse, applyReverse } from "../src/lib/activityReverse";

const env = { DATABASE_URL: process.env.DATABASE_URL } as any;
const db = getDb(env);
const pool = createPool(env);
const org = `revstrat-${Date.now()}`;
const session = { organizationId: org, userId: "u1", user: { id: "u1", email: "o@t.gr", name: "Op" }, role: "owner" };
const actor = { userId: "u1", name: "Op" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (h: Record<string, any>, name: string, args: Record<string, any>) =>
  h[name]({ db, env, session, args, pool });

let failed = 0;
const check = (l: string, c: boolean, x = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${x ? " — " + x : ""}`);
  if (!c) failed += 1;
};
const entryId = async (type: string, pub: string, action: string) =>
  (await pool.query(
    `SELECT id FROM activity_log WHERE organization_id=$1 AND entity_type=$2 AND entity_public_id=$3 AND action=$4 ORDER BY created_at DESC LIMIT 1`,
    [org, type, pub, action],
  )).rows[0]?.id as string | undefined;

try {
  // ── purchase_order: draft reversible; received blocked ────────────────────
  const sup = await call(inventoryHandlers, "inventory.upsertInventorySupplier", { name: "REV Sup", clientMutationId: "s-sup" });
  const po2 = await call(purchaseOrderHandlers, "purchaseOrders.upsertCoreSupplierOrder", {
    supplierId: sup.id, amount: 50, status: "unpaid", date: "2026-07-04", clientMutationId: "s-po-2",
  });
  const poPub: string = po2.id;
  const ePo = await entryId("purchase_order", poPub!, "create");
  check("PO create logged", !!ePo);
  const aPo = await analyzeReverse(pool, org, ePo!);
  check("draft PO reversible", aPo.canReverse === true, JSON.stringify(aPo.blockers));
  // simulate received status → selfBlock kicks in
  await pool.query(`UPDATE purchase_orders SET status='received' WHERE organization_id=$1 AND public_id=$2`, [org, poPub]);
  const aPo2 = await analyzeReverse(pool, org, ePo!);
  check("received PO blocked", aPo2.canReverse === false && aPo2.blockers.some((b) => b.label === "received stock"), JSON.stringify(aPo2.blockers));
  await pool.query(`UPDATE purchase_orders SET status='draft' WHERE organization_id=$1 AND public_id=$2`, [org, poPub]);
  const rPo = await applyReverse(pool, org, ePo!, actor);
  check("draft PO create reversed", rPo.reversed === true, rPo.reason ?? "");
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  for (const t of [
    "activity_log", "purchase_order_items", "purchase_orders", "inventory_suppliers", "mutation_receipts",
  ]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]).catch(() => undefined);
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
