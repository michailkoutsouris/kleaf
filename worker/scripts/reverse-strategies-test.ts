// Entity-specific reversal strategies: customer_sale (stock + totals round
// trip), purchase_order / repair_order guards, settings singleton restore,
// inventory_item compensating stock movement.
// Run: DATABASE_URL=... bun scripts/reverse-strategies-test.ts
import { getDb, createPool } from "../src/db/client";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { catalogHandlers } from "../src/routes/catalog";
import { inventoryHandlers } from "../src/routes/inventory";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import { settingsHandlers } from "../src/routes/settings";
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
const stockOf = async (pub: string) =>
  Number((await pool.query(`SELECT current_stock FROM inventory_items WHERE organization_id=$1 AND public_id=$2`, [org, pub])).rows[0]?.current_stock ?? NaN);

try {
  // ── setup: supplier-less tracked item + linked catalog product ────────────
  const item = await call(inventoryHandlers, "inventory.upsertInventoryItem", {
    name: "Steel", sku: "ST-1", trackStock: true, currentStock: 100, costPrice: 2, sellingPrice: 5,
    clientMutationId: "s-item",
  });
  const itemPub = item.id as string;
  const cat = await call(catalogHandlers, "catalog.upsertCatalogItem", {
    customName: "Steel unit", defaultPrice: 10,
    manualTemplate: { categoryCode: "999", categoryLabel: "Test", templateName: "Steel unit", itemType: "product", vatRate: 24 },
    clientMutationId: "s-cat",
  });
  // Create path doesn't accept the link arg (set by the inventory-side flow);
  // wire it directly so the sale resolves a linked_inventory impact.
  await pool.query(
    `UPDATE products_services SET linked_inventory_item_id=$3, linked_inventory_item_public_id=$3
     WHERE organization_id=$1 AND public_id=$2`,
    [org, cat.id, itemPub],
  );

  // ── customer_sale: create → reverse(create) restores stock ────────────────
  await call(customerSaleHandlers, "customerSales.upsertCustomerSale", {
    id: "SAL-RVST0001", date: "2026-07-04", paymentMethod: "cash",
    items: [{ id: "SLI-RVST0001", catalogItemId: cat.id, quantity: 4, unitPrice: 10, discountAmount: 0 }],
    clientMutationId: "s-sale-1",
  });
  const stockAfterSale = await stockOf(itemPub);
  check("sale consumed stock (100→96)", stockAfterSale === 96, String(stockAfterSale));

  const eCreate = await entryId("customer_sale", "SAL-RVST0001", "create");
  check("sale create logged w/ snapshot items", !!eCreate);
  const aCreate = await analyzeReverse(pool, org, eCreate!);
  check("sale create reversible", aCreate.reversible === true && aCreate.canReverse === true, aCreate.reason ?? "");
  const rCreate = await applyReverse(pool, org, eCreate!, actor);
  check("sale create reversed", rCreate.reversed === true, rCreate.reason ?? "");
  check("stock restored to 100", (await stockOf(itemPub)) === 100);
  const saleRow = (await pool.query(`SELECT deleted_at FROM customer_sales WHERE organization_id=$1 AND public_id='SAL-RVST0001'`, [org])).rows[0];
  check("sale tombstoned", saleRow.deleted_at != null);
  const custStock = (await pool.query(`SELECT count(*)::int n FROM inventory_stock_movements WHERE organization_id=$1 AND reference_type='reversal'`, [org])).rows[0].n;
  check("compensating movement written", Number(custStock) >= 1);

  // ── reverse the reversal's delete? No — reverse the DELETE entry instead ──
  // Delete a fresh sale, then reverse the delete → items + stock come back.
  await call(customerSaleHandlers, "customerSales.upsertCustomerSale", {
    id: "SAL-RVST0002", date: "2026-07-04", paymentMethod: "cash",
    items: [{ id: "SLI-RVST0002", catalogItemId: cat.id, quantity: 5, unitPrice: 10, discountAmount: 0 }],
    clientMutationId: "s-sale-2",
  });
  check("second sale consumed (100→95)", (await stockOf(itemPub)) === 95);
  await call(customerSaleHandlers, "customerSales.deleteCustomerSale", { id: "SAL-RVST0002", clientMutationId: "s-del-2" });
  check("delete gave stock back (95→100)", (await stockOf(itemPub)) === 100);
  const eDelete = await entryId("customer_sale", "SAL-RVST0002", "delete");
  const rDelete = await applyReverse(pool, org, eDelete!, actor);
  check("sale delete reversed (restored)", rDelete.reversed === true, rDelete.reason ?? "");
  check("stock re-consumed (100→95)", (await stockOf(itemPub)) === 95);
  const itemsBack = (await pool.query(`SELECT count(*)::int n FROM customer_sale_items WHERE organization_id=$1 AND customer_sale_id='SAL-RVST0002' AND deleted_at IS NULL`, [org])).rows[0].n;
  check("sale line restored", Number(itemsBack) === 1);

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

  // ── settings: singleton restore by organization_id ────────────────────────
  await call(settingsHandlers, "settings.updateSettings", { baseRegisterAmount: 100, currency: "EUR", clientMutationId: "s-set-1" });
  await call(settingsHandlers, "settings.updateSettings", { baseRegisterAmount: 250, currency: "EUR", clientMutationId: "s-set-2" });
  const eSet = (await pool.query(
    `SELECT id FROM activity_log WHERE organization_id=$1 AND entity_type='settings' AND action='update' ORDER BY created_at DESC LIMIT 1`,
    [org],
  )).rows[0]?.id as string;
  check("settings update logged", !!eSet);
  const rSet = await applyReverse(pool, org, eSet, actor);
  check("settings update reversed", rSet.reversed === true, rSet.reason ?? "");
  const setRow = (await pool.query(`SELECT base_register_amount FROM settings WHERE organization_id=$1`, [org])).rows[0];
  check("baseRegisterAmount restored to 100", Number(setRow.base_register_amount) === 100, String(setRow.base_register_amount));

  // ── inventory_item: stock change reverses via compensating movement ───────
  await call(inventoryHandlers, "inventory.createStockMovement", {
    itemId: itemPub, movementType: "out", quantity: 10, syncId: "MOV-RVST0001", clientMutationId: "s-mov-1",
  });
  check("manual movement consumed (95→85)", (await stockOf(itemPub)) === 85);
  const eItem = (await pool.query(
    `SELECT id FROM activity_log WHERE organization_id=$1 AND entity_type='inventory_item' AND action='update' ORDER BY created_at DESC LIMIT 1`,
    [org],
  )).rows[0]?.id as string;
  const movCountBefore = Number((await pool.query(`SELECT count(*)::int n FROM inventory_stock_movements WHERE organization_id=$1`, [org])).rows[0].n);
  const rItem = await applyReverse(pool, org, eItem, actor);
  check("stock update reversed", rItem.reversed === true, rItem.reason ?? "");
  check("stock compensated back (85→95)", (await stockOf(itemPub)) === 95);
  const movCountAfter = Number((await pool.query(`SELECT count(*)::int n FROM inventory_stock_movements WHERE organization_id=$1`, [org])).rows[0].n);
  check("compensating movement appended (not overwritten)", movCountAfter === movCountBefore + 1);
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  for (const t of [
    "activity_log", "inventory_stock_movements", "customer_sale_item_stock_impacts",
    "customer_sale_items", "customer_sales", "purchase_order_items", "purchase_orders",
    "products_services", "product_inventory_components", "inventory_items",
    "inventory_suppliers", "settings", "mutation_receipts",
  ]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]).catch(() => undefined);
  }
  await pool.query(`DELETE FROM product_service_templates WHERE organization_id=$1`, [org]).catch(() => undefined);
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
