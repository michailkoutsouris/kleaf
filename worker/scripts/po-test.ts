// Direct handler test for purchase orders + receiving (bypasses wrangler).
//   DATABASE_URL=... bun scripts/po-test.ts
import { getDb } from "../src/db/client";
import { inventoryHandlers } from "../src/routes/inventory";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-po", organizationId: `po-org-${Date.now()}`, role: "owner",
  user: { id: "u-po", email: "po@test" },
};
const all = { ...inventoryHandlers, ...purchaseOrderHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// seed supplier + item (stock 10)
const sup = await call("inventory.upsertInventorySupplier", { name: "Acme", clientMutationId: "sup1" });
const item = await call("inventory.upsertInventoryItem", {
  sku: "SKU1", name: "Bolt", currentStock: 10, clientMutationId: "itm1",
});

// create PO with one line: qty 5 @ 10, tax 24%  -> base 50, tax 12, total 62
const po = await call("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, status: "draft",
  items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10, taxRate: 24 }],
  clientMutationId: "po1", syncId: "POR-AAAA1111",
});
check("PO created", /^POR-/.test(po.id) && po.status === "draft");
check("PO subtotal 50", po.subtotal === 50, String(po.subtotal));
check("PO tax 12", po.taxAmount === 12, String(po.taxAmount));
check("PO total 62", po.total === 62, String(po.total));
check("PO item linked", po.items?.[0]?.itemId === item.id);
const orderItemId = po.items[0].id;

// idempotent re-create
const poDup = await call("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, items: [{ itemId: item.id, quantityOrdered: 999, unitPrice: 1 }],
  clientMutationId: "po1", syncId: "POR-AAAA1111",
});
check("PO upsert idempotent", poDup.total === 62);

// status update
const st = await call("purchaseOrders.updatePurchaseOrderStatus", {
  id: po.id, status: "ordered", clientMutationId: "po-st1",
});
check("PO status ordered", st.status === "ordered");

// receive 3 of 5 -> partial, stock 13
const rcv1 = await call("purchaseOrders.receivePurchaseOrder", {
  id: po.id, receiptId: "RCT-AAAA1111",
  items: [{ orderItemId, receiptItemId: "RCI-AAAA1111", quantityReceived: 3 }],
  clientMutationId: "po-rcv1", syncId: "RCT-AAAA1111",
});
check("receive partial status", rcv1.orderStatus === "partial");
let inv = await call("inventory.getInventoryItem", { id: item.id });
check("stock 13 after receive 3", inv.currentStock === 13, String(inv.currentStock));

// idempotent receive (same receiptId) -> no double stock
await call("purchaseOrders.receivePurchaseOrder", {
  id: po.id, receiptId: "RCT-AAAA1111",
  items: [{ orderItemId, quantityReceived: 999 }],
  clientMutationId: "po-rcv1b", syncId: "RCT-AAAA1111",
});
inv = await call("inventory.getInventoryItem", { id: item.id });
check("receive idempotent (still 13)", inv.currentStock === 13, String(inv.currentStock));

// over-receive guard (try to receive 5 more; only 2 remain)
let overBlocked = false;
try {
  await call("purchaseOrders.receivePurchaseOrder", {
    id: po.id, receiptId: "RCT-BBBB2222",
    items: [{ orderItemId, quantityReceived: 5 }], clientMutationId: "po-over",
  });
} catch (e: any) { overBlocked = /more than ordered/.test(e.message); }
check("over-receive blocked", overBlocked);

// receive remaining 2 -> received, stock 15
const rcv2 = await call("purchaseOrders.receivePurchaseOrder", {
  id: po.id, receiptId: "RCT-CCCC3333",
  items: [{ orderItemId, quantityReceived: 2 }], clientMutationId: "po-rcv2",
});
check("receive complete -> received", rcv2.orderStatus === "received");
inv = await call("inventory.getInventoryItem", { id: item.id });
check("stock 15 after full receipt", inv.currentStock === 15, String(inv.currentStock));

// movements: initial + 2 receipts = 3 "in"-type
const movs = await call("inventory.listStockMovements", { itemId: item.id });
check("3 movements recorded", movs.length === 3, String(movs.length));

// delete a received order -> cancelled
const del = await call("purchaseOrders.deletePurchaseOrder", { id: po.id, clientMutationId: "po-del" });
check("delete received -> cancelled", del.status === "cancelled");

// draft delete -> deleted
const draft = await call("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }],
  clientMutationId: "po-draft",
});
const delDraft = await call("purchaseOrders.deletePurchaseOrder", { id: draft.id, clientMutationId: "po-del2" });
check("delete draft -> deleted", delDraft.status === "deleted");
check("draft gone", (await call("purchaseOrders.getPurchaseOrder", { id: draft.id })) === null);

// header-only bill (no items, subtotal only)
const bill = await call("purchaseOrders.upsertPurchaseOrder", {
  supplierId: sup.id, subtotal: 500, paymentStatus: "unpaid", clientMutationId: "po-bill",
});
check("header-only total 500", bill.total === 500, String(bill.total));
check("header-only no items", (bill.items?.length ?? 0) === 0);

// Core supplier order (bill view)
const core = await call("purchaseOrders.upsertCoreSupplierOrder", {
  supplierId: sup.id, date: "2026-01-15", amount: 300, paidAmount: 100,
  status: "partially_paid", clientMutationId: "core1",
});
check("core bill total 300", core.total === 300, String(core.total));
check("core bill partial paid", core.paidAmount === 100 && core.paymentStatus === "partial");
const coreList = await call("purchaseOrders.listCoreSupplierOrders", {});
check("core list shows partially_paid", coreList.some((b: any) => b.id === core.id && b.status === "partially_paid"));

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
