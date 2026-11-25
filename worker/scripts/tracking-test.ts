// Direct handler test for serial/lot tracking: the cases that still need
// modules on Postgres (customer sales, purchase-order receiving and the
// expiring-lots digest). The register rules, serial lookup, transfers, stock
// counts and History undo run on the business file
// (tests/local/tracking.test.ts); these join that run when customer sales and
// purchase orders are ported. The items, customer, catalog products and
// supplier they need moved to the business file, so they are seeded here.
//   DATABASE_URL=... bun scripts/tracking-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import { buildExpiringLotsEmail } from "../src/routes/schedules";
import { applyTrackedIncrease, listExpiringLots } from "../src/routes/trackingPostgres";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `trk-org-${Date.now()}`;
const session = { userId: "u-trk", organizationId: orgId, role: "owner", user: { id: "u-trk", email: "t@test" } };
const all = { ...customerSaleHandlers, ...purchaseOrderHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectErr = async (label: string, fn: () => Promise<unknown>, re: RegExp) => {
  try { await fn(); check(label, false, "no error thrown"); }
  catch (e: any) { check(label, re.test(e.message), e.message); }
};
const serialsOf = (itemId: string) =>
  sql`SELECT serial_number, status, sold_ref_type, warranty_until FROM inventory_serials WHERE organization_id = ${orgId} AND inventory_item_id = ${itemId} AND deleted_at IS NULL`;
const lotsOf = (itemId: string) =>
  sql`SELECT lot_number, quantity_remaining FROM inventory_lots WHERE organization_id = ${orgId} AND inventory_item_id = ${itemId} AND deleted_at IS NULL`;

// ── seed: a location, a serial item holding A1-A3, a lot item holding L-SEP (10) and L-AUG (5) ──
const now = Date.now();
await sql`INSERT INTO locations (id, organization_id, public_id, created_at, name, type, is_default, is_active)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'LOC-TRKTSEED', ${now}, 'HQ', 'warehouse', true, true)`;
const serItem = { publicId: "ITM-TRKTSER1", itemName: "Camera", trackingMode: "serial", warrantyMonths: 12 };
const lotItem = { publicId: "ITM-TRKTLOT1", itemName: "Oil 5W30", trackingMode: "lot", warrantyMonths: null };
await sql`INSERT INTO inventory_items (id, organization_id, public_id, created_at, sku, item_name, current_stock, location_id, tracking_mode, warranty_months)
  VALUES (${crypto.randomUUID()}, ${orgId}, ${serItem.publicId}, ${now}, 'SER-1', 'Camera', 3, 'LOC-TRKTSEED', 'serial', 12),
         (${crypto.randomUUID()}, ${orgId}, ${lotItem.publicId}, ${now}, 'LOT-1', 'Oil 5W30', 15, 'LOC-TRKTSEED', 'lot', null)`;
const seedArgs = { organizationId: orgId, userId: "u-trk", sourceType: "manual" };
await applyTrackedIncrease(db, { ...seedArgs, item: serItem, quantity: 3, detail: { serials: ["A1", "A2", "A3"] } });
await applyTrackedIncrease(db, { ...seedArgs, item: lotItem, quantity: 10, detail: { lots: [{ lotNumber: "L-SEP", quantity: 10, expiryDate: "2026-09-15" }] } });
await applyTrackedIncrease(db, { ...seedArgs, item: lotItem, quantity: 5, detail: { lots: [{ lotNumber: "L-AUG", quantity: 5, expiryDate: "2026-08-01" }] } });

// expiring digest (within 30 days of 2026-07-12: only L-AUG)
const expiring = await listExpiringLots(db, orgId, 30, "2026-07-12");
check("expiring digest lists L-AUG only", expiring.length === 1 && expiring[0].lotNumber === "L-AUG");
check("expiring email subject counts lots", buildExpiringLotsEmail("2026-07-12", expiring).subject.includes("1 lot"));

// ── sale auto-pick (FIFO serial + FEFO lot) + warranty + reversal ───────────
await sql`INSERT INTO customers (id, organization_id, public_id, created_at, full_name)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'CUS-TRKTSEED', ${now}, 'Buyer')`;
await sql`INSERT INTO products_services (id, organization_id, public_id, created_at, template_public_id, custom_name, default_price, vat_rate, item_type, unit_label, location_id, linked_inventory_item_id, is_active)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'PSV-TRKTSER1', ${now}, 'TPL-TRKTSEED', 'Camera (retail)', 200, 24, 'product', 'pc', 'LOC-TRKTSEED', ${serItem.publicId}, true),
         (${crypto.randomUUID()}, ${orgId}, 'PSV-TRKTLOT1', ${now}, 'TPL-TRKTSEED', 'Oil (retail)', 30, 24, 'product', 'lt', 'LOC-TRKTSEED', ${lotItem.publicId}, true)`;

const sale = await call("customerSales.upsertCustomerSale", {
  id: "SAL-TRKT0001", syncId: "SAL-TRKT0001",
  customerId: "CUS-TRKTSEED", saleDate: "2026-07-12", paymentMethod: "cash", paymentStatus: "paid",
  items: [
    { catalogItemId: "PSV-TRKTSER1", quantity: 1, unitPrice: 200 },
    { catalogItemId: "PSV-TRKTLOT1", quantity: 7, unitPrice: 30 },
  ],
  clientMutationId: "s1",
});
check("sale saved", sale.success === true || sale.id != null);
const sold = (await serialsOf(serItem.publicId)).filter((s: any) => s.status === "sold");
check("FIFO auto-picked oldest serial (A1) sold", sold.length === 1 && sold[0].serial_number === "A1", JSON.stringify(sold));
check("warranty stamped ~12 months out", sold[0]?.warranty_until >= "2027-07-01", sold[0]?.warranty_until);
check("sold serial refers to the sale", sold[0]?.sold_ref_type === "customer_sale");
const lotsAfterSale = Object.fromEntries((await lotsOf(lotItem.publicId)).map((l: any) => [l.lot_number, Number(l.quantity_remaining)]));
check("FEFO consumed AUG fully then SEP (0 + 8 left)", lotsAfterSale["L-AUG"] === 0 && lotsAfterSale["L-SEP"] === 8, JSON.stringify(lotsAfterSale));

// reversal: delete the sale → registers restock exactly
await call("customerSales.deleteCustomerSale", { id: "SAL-TRKT0001", clientMutationId: "s1-del" });
check("serial A1 back in stock after reversal", (await serialsOf(serItem.publicId)).find((s: any) => s.serial_number === "A1")?.status === "in_stock");
const lotsAfterRev = Object.fromEntries((await lotsOf(lotItem.publicId)).map((l: any) => [l.lot_number, Number(l.quantity_remaining)]));
check("lots restocked after reversal (5 + 10)", lotsAfterRev["L-AUG"] === 5 && lotsAfterRev["L-SEP"] === 10, JSON.stringify(lotsAfterRev));

// ── PO receive (strict) ─────────────────────────────────────────────────────
await sql`INSERT INTO inventory_suppliers (id, organization_id, public_id, created_at, company_name)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'SUP-TRKTSEED', ${now}, 'Cams Ltd')`;
const po = await call("purchaseOrders.upsertPurchaseOrder", {
  supplierId: "SUP-TRKTSEED", orderDate: "2026-07-12", locationId: "LOC-TRKTSEED",
  items: [{ itemId: serItem.publicId, quantityOrdered: 2, unitPrice: 100 }],
  clientMutationId: "po1",
});
const poItems = po.items ?? po.orderItems ?? [];
const poItemId = poItems[0]?.id ?? poItems[0]?.publicId;
await expectErr(
  "PO receive of tracked item without serials rejected",
  () => call("purchaseOrders.receivePurchaseOrder", { id: po.id, receiptId: "PRC-TRKT0001", items: [{ orderItemId: poItemId, quantityReceived: 2 }], clientMutationId: "po1-r-bad" }),
  /provide exactly 2 serial/,
);
await call("purchaseOrders.receivePurchaseOrder", { id: po.id, receiptId: "PRC-TRKT0002", items: [{ orderItemId: poItemId, quantityReceived: 2, serials: ["B1", "B2"] }], clientMutationId: "po1-r" });
const inStock = (await serialsOf(serItem.publicId)).filter((s: any) => s.status === "in_stock");
check("PO receive registered B1/B2 (5 in stock)", inStock.length === 5, String(inStock.length));

// ── cleanup ──
await sql`DELETE FROM inventory_serials WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_lots WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sale_item_stock_impacts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sale_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sales WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_order_receipt_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_order_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_order_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_orders WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_stock_movements WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM products_services WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
