// Direct handler test for serial/lot tracking (Tier 1 #7, full scope, strict).
//   DATABASE_URL=... bun scripts/tracking-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { inventoryHandlers } from "../src/routes/inventory";
import { locationHandlers } from "../src/routes/locations";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import { buildExpiringLotsEmail } from "../src/routes/schedules";
import { fefoSort, listExpiringLots, trackingHandlers } from "../src/routes/tracking";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `trk-org-${Date.now()}`;
const session = { userId: "u-trk", organizationId: orgId, role: "owner", user: { id: "u-trk", email: "t@test" } };
const all = { ...catalogHandlers, ...customerHandlers, ...customerSaleHandlers, ...inventoryHandlers, ...locationHandlers, ...purchaseOrderHandlers, ...trackingHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectErr = async (label: string, fn: () => Promise<unknown>, re: RegExp) => {
  try { await fn(); check(label, false, "no error thrown"); }
  catch (e: any) { check(label, re.test(e.message), e.message); }
};

// ── fefoSort (pure) ──────────────────────────────────────────────────────────
const sorted = fefoSort([
  { expiryDate: null, receivedAt: 1 },
  { expiryDate: "2026-09-01", receivedAt: 3 },
  { expiryDate: "2026-08-01", receivedAt: 2 },
]);
check("FEFO: earliest expiry first, null last", sorted[0].expiryDate === "2026-08-01" && sorted[2].expiryDate === null);

// ── seed ─────────────────────────────────────────────────────────────────────
const loc = await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const loc2 = await call("locations.upsertLocation", { name: "Shop", type: "store", clientMutationId: "l2" });

// mode rules
await expectErr(
  "tracked item cannot start with stock",
  () => call("inventory.upsertInventoryItem", { sku: "SER-1", name: "Camera", currentStock: 5, trackingMode: "serial", locationId: loc.publicId, clientMutationId: "i-bad" }),
  /start at 0 stock/,
);
const serItem = await call("inventory.upsertInventoryItem", { sku: "SER-1", name: "Camera", currentStock: 0, trackingMode: "serial", warrantyMonths: 12, locationId: loc.publicId, clientMutationId: "i1" });
check("serial item created (mode + warranty)", serItem.trackingMode === "serial" && serItem.warrantyMonths === 12);
const lotItem = await call("inventory.upsertInventoryItem", { sku: "LOT-1", name: "Oil 5W30", currentStock: 0, trackingMode: "lot", locationId: loc.publicId, clientMutationId: "i2" });
check("lot item created", lotItem.trackingMode === "lot");

// ── serial intake (strict) ───────────────────────────────────────────────────
await expectErr(
  "serial intake without serials rejected",
  () => call("inventory.createStockMovement", { itemId: serItem.id, movementType: "in", quantity: 3, clientMutationId: "m-bad1" }),
  /provide exactly 3 serial/,
);
await expectErr(
  "serial intake with wrong count rejected",
  () => call("inventory.createStockMovement", { itemId: serItem.id, movementType: "in", quantity: 3, serials: ["A1", "A2"], clientMutationId: "m-bad2" }),
  /provide exactly 3/,
);
const mvIn = await call("inventory.createStockMovement", { itemId: serItem.id, movementType: "in", quantity: 3, serials: ["A1", "A2", "A3"], clientMutationId: "m1" });
check("serial intake ok (stock 3)", mvIn.stockAfter === 3);
const serials1 = await call("tracking.listSerials", { itemId: serItem.id });
check("3 serials in stock", serials1.length === 3 && serials1.every((s: any) => s.status === "in_stock"));
await expectErr(
  "duplicate serial re-receive rejected",
  () => call("inventory.createStockMovement", { itemId: serItem.id, movementType: "in", quantity: 1, serials: ["A1"], clientMutationId: "m-dup" }),
  /already in stock/,
);

// serial consume (manual = strict explicit)
await expectErr(
  "manual serial out without pick rejected",
  () => call("inventory.createStockMovement", { itemId: serItem.id, movementType: "out", quantity: 1, clientMutationId: "m-bad3" }),
  /pick 1 serial/,
);
const mvOut = await call("inventory.createStockMovement", { itemId: serItem.id, movementType: "out", quantity: 1, serials: ["A2"], clientMutationId: "m2" });
check("explicit serial out ok (stock 2)", mvOut.stockAfter === 2);
const a2 = (await call("tracking.listSerials", { itemId: serItem.id })).find((s: any) => s.serialNumber === "A2");
check("A2 marked removed", a2.status === "removed");

// ── lot intake + FEFO ───────────────────────────────────────────────────────
await expectErr(
  "lot intake without allocations rejected",
  () => call("inventory.createStockMovement", { itemId: lotItem.id, movementType: "in", quantity: 10, clientMutationId: "m-bad4" }),
  /lot allocations totalling 10/,
);
await call("inventory.createStockMovement", { itemId: lotItem.id, movementType: "in", quantity: 10, lots: [{ lotNumber: "L-SEP", quantity: 10, expiryDate: "2026-09-15" }], clientMutationId: "m3" });
await call("inventory.createStockMovement", { itemId: lotItem.id, movementType: "in", quantity: 5, lots: [{ lotNumber: "L-AUG", quantity: 5, expiryDate: "2026-08-01" }], clientMutationId: "m4" });
const lots1 = await call("tracking.listLots", { itemId: lotItem.id });
check("two lots, FEFO order (AUG first)", lots1.length === 2 && lots1[0].lotNumber === "L-AUG");
await expectErr(
  "explicit over-allocation rejected",
  () => call("inventory.createStockMovement", { itemId: lotItem.id, movementType: "out", quantity: 6, lots: [{ lotNumber: "L-AUG", quantity: 6 }], clientMutationId: "m-bad5" }),
  /has only 5 remaining/,
);

// expiring digest (within ~30d of 2026-07-12: only L-AUG)
const expiring = await listExpiringLots(db, orgId, 30);
check("expiring digest lists L-AUG only", expiring.length === 1 && expiring[0].lotNumber === "L-AUG");
check("expiring email subject counts lots", buildExpiringLotsEmail("2026-07-12", expiring).subject.includes("1 lot"));

// ── sale auto-pick (FIFO serial + FEFO lot) + warranty + reversal ───────────
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Buyer", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const catSer = await call("catalog.upsertCatalogItem", { customName: "Camera (retail)", defaultPrice: 200, vatRate: 24, unitLabel: "pc", manualTemplate: { categoryCode: "46", categoryLabel: "Trade", templateName: "Camera" }, locationId: loc.publicId, clientMutationId: "p1" });
const catLot = await call("catalog.upsertCatalogItem", { customName: "Oil (retail)", defaultPrice: 30, vatRate: 24, unitLabel: "lt", manualTemplate: { categoryCode: "46", categoryLabel: "Trade", templateName: "Oil" }, locationId: loc.publicId, clientMutationId: "p2" });
await sql`UPDATE products_services SET linked_inventory_item_id = ${serItem.id} WHERE organization_id = ${orgId} AND public_id = ${catSer.id}`;
await sql`UPDATE products_services SET linked_inventory_item_id = ${lotItem.id} WHERE organization_id = ${orgId} AND public_id = ${catLot.id}`;

const sale = await call("customerSales.upsertCustomerSale", {
  id: "SAL-TRKT0001", syncId: "SAL-TRKT0001",
  customerId: cust.publicId, saleDate: "2026-07-12", paymentMethod: "cash", paymentStatus: "paid",
  items: [
    { catalogItemId: catSer.id, quantity: 1, unitPrice: 200 },
    { catalogItemId: catLot.id, quantity: 7, unitPrice: 30 },
  ],
  clientMutationId: "s1",
});
check("sale saved", sale.success === true || sale.id != null);
const serAfterSale = await call("tracking.listSerials", { itemId: serItem.id, status: "sold" });
check("FIFO auto-picked oldest serial (A1) sold", serAfterSale.length === 1 && serAfterSale[0].serialNumber === "A1", JSON.stringify(serAfterSale.map((s: any) => s.serialNumber)));
check("warranty stamped ~12 months out", serAfterSale[0].warrantyUntil >= "2027-07-01" && serAfterSale[0].warrantyActive === true, serAfterSale[0].warrantyUntil);
const lotsAfterSale = await call("tracking.listLots", { itemId: lotItem.id });
const aug = lotsAfterSale.find((l: any) => l.lotNumber === "L-AUG");
const sep = lotsAfterSale.find((l: any) => l.lotNumber === "L-SEP");
check("FEFO consumed AUG fully then SEP (0 + 8 left)", (aug?.quantityRemaining ?? 0) === 0 && sep?.quantityRemaining === 8, `${aug?.quantityRemaining}/${sep?.quantityRemaining}`);

// warranty lookup
const lookup = await call("tracking.lookupSerial", { serialNumber: "A1" });
check("lookup finds sold serial with item context", lookup.found === true && lookup.matches[0].sku === "SER-1" && lookup.matches[0].soldRefType === "customer_sale");

// reversal: delete the sale → registers restock exactly
await call("customerSales.deleteCustomerSale", { id: "SAL-TRKT0001", clientMutationId: "s1-del" });
const serAfterRev = await call("tracking.listSerials", { itemId: serItem.id });
check("serial A1 back in stock after reversal", serAfterRev.find((s: any) => s.serialNumber === "A1")?.status === "in_stock");
const lotsAfterRev = await call("tracking.listLots", { itemId: lotItem.id });
check("lots restocked after reversal (5 + 10)",
  lotsAfterRev.find((l: any) => l.lotNumber === "L-AUG")?.quantityRemaining === 5 &&
  lotsAfterRev.find((l: any) => l.lotNumber === "L-SEP")?.quantityRemaining === 10);

// ── PO receive (strict) ─────────────────────────────────────────────────────
const sup = await call("inventory.upsertInventorySupplier", { name: "Cams Ltd", clientMutationId: "sup1" });
const po = await call("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, orderDate: "2026-07-12", locationId: loc.publicId,
  items: [{ itemId: serItem.id, quantityOrdered: 2, unitPrice: 100 }],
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
const serAfterPo = await call("tracking.listSerials", { itemId: serItem.id, status: "in_stock" });
check("PO receive registered B1/B2 (4 in stock)", serAfterPo.length === 4, String(serAfterPo.length));

// ── transfer moves registers ─────────────────────────────────────────────────
await call("inventory.transferStock", { itemId: serItem.id, toLocationId: loc2.publicId, quantity: 1, serials: ["B1"], clientMutationId: "tr1" });
const siblingSer = await sql`SELECT public_id FROM inventory_items WHERE organization_id = ${orgId} AND sku = 'SER-1' AND location_id = ${loc2.publicId} AND deleted_at IS NULL`;
const sibId = siblingSer[0]?.public_id;
const sibSerials = await call("tracking.listSerials", { itemId: sibId, status: "in_stock" });
check("transferred serial B1 lives at the sibling item", sibSerials.length === 1 && sibSerials[0].serialNumber === "B1");
await expectErr(
  "transfer of tracked item without detail rejected",
  () => call("inventory.transferStock", { itemId: serItem.id, toLocationId: loc2.publicId, quantity: 1, clientMutationId: "tr-bad" }),
  /pick 1 serial/,
);

// ── stock count blocked ─────────────────────────────────────────────────────
await expectErr(
  "stock count on tracked item rejected",
  () => call("inventory.reconcileStockCount", { syncId: "STC-TRKT0001", items: [{ itemId: serItem.id, countedQuantity: 10 }], clientMutationId: "sc1" }),
  /serial\/lot-tracked/,
);

// ── mode change guard ───────────────────────────────────────────────────────
await expectErr(
  "mode change with stock rejected",
  () => call("inventory.upsertInventoryItem", { id: serItem.id, sku: "SER-1", name: "Camera", trackingMode: null, locationId: loc.publicId, clientMutationId: "i1-untrack" }),
  /only change while the item's stock is 0/,
);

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
await sql`DELETE FROM inventory_item_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM products_services WHERE organization_id = ${orgId}`;
await sql`DELETE FROM product_service_templates WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
