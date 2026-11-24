// Direct handler test for reorder-driven draft POs (Tier 1).
//   DATABASE_URL=... bun scripts/replenishment-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { inventoryHandlers } from "../src/routes/inventory";
import { locationHandlers } from "../src/routes/locations";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `repl-org-${Date.now()}`;
const session = { userId: "u-repl", organizationId: orgId, role: "owner", user: { id: "u-repl", email: "r@test" } };
const all = { ...inventoryHandlers, ...locationHandlers, ...purchaseOrderHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// seed: TWO locations (so resolveRequiredLocation would 400 without the
// item-location fallback), two suppliers, items.
const locWh = await call("locations.upsertLocation", { name: "WH", type: "warehouse", clientMutationId: "l1" });
await call("locations.upsertLocation", { name: "Store", type: "store", clientMutationId: "l2" });
const supA = await call("inventory.upsertInventorySupplier", { name: "Supplier A", clientMutationId: "sa" });
const supB = await call("inventory.upsertInventorySupplier", { name: "Supplier B", clientMutationId: "sb" });

const mkItem = (sku: string, stock: number, min: number, reorder: number, sup: string | undefined, cid: string) =>
  call("inventory.upsertInventoryItem", {
    sku, name: sku, currentStock: stock, minimumStock: min, reorderQuantity: reorder,
    costPrice: 10, primarySupplierId: sup, locationId: locWh.publicId, clientMutationId: cid,
  });

await mkItem("A-1", 2, 5, 8, supA.id, "i1");   // low, supplier A → order 8
await mkItem("A-2", 0, 3, 0, supA.id, "i2");   // low, supplier A, no reorderQty → order shortfall 3
await mkItem("B-1", 1, 4, 10, supB.id, "i3");  // low, supplier B → order 10
await mkItem("N-1", 0, 2, 5, undefined, "i4"); // low, NO supplier → skipped
await mkItem("H-1", 20, 5, 5, supA.id, "i5");  // healthy → not included

const res = await call("purchaseOrders.createReplenishmentDraft", { clientMutationId: "repl-1" });
check("two draft POs (one per supplier)", res.ordersCreated === 2, String(res.ordersCreated));
check("one item skipped (no supplier)", res.skipped.length === 1 && res.skipped[0].itemName === "N-1");

// inspect the POs
const orders = await Promise.all(res.createdOrders.map((o: any) => call("purchaseOrders.getPurchaseOrder", { id: o.purchaseOrderId })));
const poA = orders.find((o: any) => o.supplierId === supA.id);
const poB = orders.find((o: any) => o.supplierId === supB.id);
check("supplier A PO has 2 lines", poA?.items?.length === 2, String(poA?.items?.length));
check("supplier B PO has 1 line", poB?.items?.length === 1);
check("PO status draft", poA?.status === "draft");
check("PO receiving location = item location", poA?.locationId === locWh.publicId, poA?.locationId);
const a1 = poA.items.find((l: any) => l.itemName === "A-1");
const a2 = poA.items.find((l: any) => l.itemName === "A-2");
check("A-1 orders reorderQuantity 8", a1?.quantityOrdered === 8, String(a1?.quantityOrdered));
check("A-2 orders shortfall 3 (no reorderQty)", a2?.quantityOrdered === 3, String(a2?.quantityOrdered));
check("line uses cost price 10", a1?.unitPrice === 10);
check("PO total computed (>0)", poA.total > 0);

// idempotent replay → same result, no new POs
const replay = await call("purchaseOrders.createReplenishmentDraft", { clientMutationId: "repl-1" });
const idsOf = (r: any) => r.createdOrders.map((o: any) => o.purchaseOrderId).sort();
check(
  "idempotent replay (same order ids)",
  replay.ordersCreated === 2 && JSON.stringify(idsOf(replay)) === JSON.stringify(idsOf(res)),
);
const listed = await call("purchaseOrders.listPurchaseOrders", {});
check("only 2 POs exist total", (listed || []).length === 2, String((listed || []).length));

// scoped run: only A-1
const scoped = await call("purchaseOrders.createReplenishmentDraft", { itemIds: [poA.items[0].itemId], clientMutationId: "repl-2" });
check("scoped run creates 1 PO", scoped.ordersCreated === 1);

// ── cleanup ──
await sql`DELETE FROM purchase_order_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_orders WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
