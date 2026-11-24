// Direct handler test for the PO approval workflow (Tier 2 #3).
//   DATABASE_URL=... bun scripts/po-approval-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { inventoryHandlers } from "../src/routes/inventory";
import { locationHandlers } from "../src/routes/locations";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import { settingsHandlers } from "../src/routes/settings";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `poa-org-${Date.now()}`;
const owner = { userId: "u-owner", organizationId: orgId, role: "owner", user: { id: "u-owner", email: "o@test" } };
const editor = { userId: "u-editor", organizationId: orgId, role: "editor", user: { id: "u-editor", email: "e@test" } };
const all = { ...inventoryHandlers, ...locationHandlers, ...purchaseOrderHandlers, ...settingsHandlers };
const as = (session: typeof owner) => (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });
const asOwner = as(owner);
const asEditor = as(editor);

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectErr = async (label: string, fn: () => Promise<unknown>, re: RegExp) => {
  try { await fn(); check(label, false, "no error"); }
  catch (e: any) { check(label, re.test(e.message), e.message); }
};

// ── seed ─────────────────────────────────────────────────────────────────────
const loc = await asOwner("locations.upsertLocation", { name: "WH", type: "warehouse", clientMutationId: "l1" });
const sup = await asOwner("inventory.upsertInventorySupplier", { name: "Big Supplier", clientMutationId: "s1" });
const item = await asOwner("inventory.upsertInventoryItem", { sku: "PA-1", name: "Widget", currentStock: 0, costPrice: 10, locationId: loc.publicId, clientMutationId: "i1" });

// threshold 500 (owner only)
await expectErr(
  "editor cannot set the threshold",
  () => asEditor("settings.updateProcurementSettings", { poApprovalThreshold: 500, clientMutationId: "th-e" }),
  /Only owners and admins/,
);
await asOwner("settings.updateProcurementSettings", { poApprovalThreshold: 500, clientMutationId: "th-1" });
const settings = await asOwner("settings.getSettings", {});
check("threshold stored + exposed", settings.procurement?.poApprovalThreshold === 500);

// big PO (2 x 300 = 600 net + VAT ≥ 500) by the editor
const po = await asEditor("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, orderDate: "2026-07-12", locationId: loc.publicId,
  items: [{ itemId: item.id, quantityOrdered: 2, unitPrice: 300 }],
  clientMutationId: "po1",
});
check("PO total over threshold", po.total >= 500, String(po.total));

// blocked paths while unapproved
await expectErr(
  "status advance blocked before approval",
  () => asEditor("purchaseOrders.updatePurchaseOrderStatus", { id: po.id, status: "ordered", clientMutationId: "st-1" }),
  /requires approval/,
);
await expectErr(
  "receiving blocked before approval",
  () => asEditor("purchaseOrders.receivePurchaseOrder", { id: po.id, receiptId: "PRC-POA00001", items: [{ orderItemId: po.items[0].id, quantityReceived: 1 }], clientMutationId: "rc-1" }),
  /requires approval/,
);
// cancel stays allowed
const cancelled = await asEditor("purchaseOrders.updatePurchaseOrderStatus", { id: po.id, status: "cancelled", clientMutationId: "st-c" });
check("cancel allowed without approval", cancelled.status === "cancelled");
await asEditor("purchaseOrders.updatePurchaseOrderStatus", { id: po.id, status: "draft", clientMutationId: "st-d" });

// editor cannot approve; owner can
await expectErr(
  "editor cannot approve",
  () => asEditor("purchaseOrders.approvePurchaseOrder", { id: po.id, clientMutationId: "ap-e" }),
  /Only owners and admins/,
);
const approved = await asOwner("purchaseOrders.approvePurchaseOrder", { id: po.id, clientMutationId: "ap-1" });
check("approval stamps approvedAt + status", Boolean(approved.approvedAt) && approved.status === "approved", approved.status);
const again = await asOwner("purchaseOrders.approvePurchaseOrder", { id: po.id, clientMutationId: "ap-1" });
check("approve replay idempotent", again.approvedAt === approved.approvedAt);

// approved order flows normally
const ordered = await asEditor("purchaseOrders.updatePurchaseOrderStatus", { id: po.id, status: "ordered", clientMutationId: "st-2" });
check("status advances after approval", ordered.status === "ordered");
const received = await asEditor("purchaseOrders.receivePurchaseOrder", { id: po.id, receiptId: "PRC-POA00002", items: [{ orderItemId: po.items[0].id, quantityReceived: 2 }], clientMutationId: "rc-2" });
check("receiving works after approval", Boolean(received.receiptId));

// small PO under threshold needs no approval
const small = await asEditor("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, orderDate: "2026-07-12", locationId: loc.publicId,
  items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 50 }],
  clientMutationId: "po2",
});
const smallOrdered = await asEditor("purchaseOrders.updatePurchaseOrderStatus", { id: small.id, status: "ordered", clientMutationId: "st-3" });
check("under-threshold PO advances freely", smallOrdered.status === "ordered");

// clearing the threshold disables approvals
await asOwner("settings.updateProcurementSettings", { poApprovalThreshold: null, clientMutationId: "th-2" });
const big2 = await asEditor("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, orderDate: "2026-07-12", locationId: loc.publicId,
  items: [{ itemId: item.id, quantityOrdered: 3, unitPrice: 400 }],
  clientMutationId: "po3",
});
const big2Ordered = await asEditor("purchaseOrders.updatePurchaseOrderStatus", { id: big2.id, status: "ordered", clientMutationId: "st-4" });
check("approvals off after clearing the threshold", big2Ordered.status === "ordered");

// ── cleanup ──
await sql`DELETE FROM purchase_order_receipt_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_order_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_order_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_orders WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_stock_movements WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_item_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM settings WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
