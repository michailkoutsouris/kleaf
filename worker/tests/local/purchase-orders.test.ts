// Parity fixture ported from scripts/po-test.ts: purchase orders, their items
// and receipts on a fresh business file. Only receiving changes stock.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

/** A business file with a location, a supplier "Acme" and an item "Bolt" with 10 in stock. */
async function procurementFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  const location = await mutate(service, "locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  const supplier = await mutate(service, "inventory.upsertInventorySupplier", { name: "Acme" });
  const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "SKU1", name: "Bolt", currentStock: 10 });
  return { ...file, location, supplier, item };
}

const stockOf = async (service: LocalService, id: string) =>
  (await call(service, "inventory.getInventoryItem", { id })).currentStock as number;

describe("purchase orders (scripts/po-test.ts)", () => {
  it("create, receive in part and in full, cancel, delete a draft, and keep header-only bills", async () => {
    const { service, location, supplier, item } = await procurementFile();

    // One line: 5 at 10 with 24% tax -> base 50, tax 12, total 62.
    const created = {
      supplierId: supplier.id,
      status: "draft",
      items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10, taxRate: 24 }],
      clientMutationId: "po1",
      syncId: "POR-AAAA1111",
    };
    const po = await call(service, "purchaseOrders.upsertPurchaseOrder", created);
    expect(po.id).toMatch(/^POR-/);
    expect(po).toMatchObject({
      status: "draft",
      locationId: location.publicId,
      subtotal: 50,
      taxAmount: 12,
      total: 62,
      items: [{ itemId: item.id, quantityOrdered: 5, quantityReceived: 0 }],
    });
    const orderItemId = po.items[0].id;

    // A repeated client mutation id replays the first result.
    expect(
      await call(service, "purchaseOrders.upsertPurchaseOrder", created),
    ).toEqual(po);

    expect(
      await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, status: "ordered" }),
    ).toMatchObject({ status: "ordered" });

    // Receive 3 of 5: partial, stock 13.
    const firstReceipt = {
      id: po.id,
      receiptId: "RCT-AAAA1111",
      items: [{ orderItemId, receiptItemId: "RCI-AAAA1111", quantityReceived: 3 }],
      clientMutationId: "po-rcv1",
    };
    expect(await call(service, "purchaseOrders.receivePurchaseOrder", firstReceipt)).toEqual({
      receiptId: "RCT-AAAA1111",
      orderStatus: "partial",
    });
    expect(await stockOf(service, item.id)).toBe(13);

    // The same receipt id again receives nothing.
    await mutate(service, "purchaseOrders.receivePurchaseOrder", {
      id: po.id,
      receiptId: "RCT-AAAA1111",
      items: [{ orderItemId, quantityReceived: 999 }],
    });
    expect(await stockOf(service, item.id)).toBe(13);

    // Only 2 remain to receive.
    await expect(
      mutate(service, "purchaseOrders.receivePurchaseOrder", {
        id: po.id,
        receiptId: "RCT-BBBB2222",
        items: [{ orderItemId, quantityReceived: 5 }],
      }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("more than ordered") });

    expect(
      await mutate(service, "purchaseOrders.receivePurchaseOrder", {
        id: po.id,
        receiptId: "RCT-CCCC3333",
        items: [{ orderItemId, quantityReceived: 2 }],
      }),
    ).toEqual({ receiptId: "RCT-CCCC3333", orderStatus: "received" });
    expect(await stockOf(service, item.id)).toBe(15);
    expect(
      (await call(service, "inventory.listStockMovements", { itemId: item.id })).map((m: any) => [m.movementType, m.quantity]),
    ).toEqual(expect.arrayContaining([["initial", 10], ["in", 3], ["in", 2]]));
    expect(await call(service, "inventory.listStockMovements", { itemId: item.id })).toHaveLength(3);

    // Deleting a received order cancels it; deleting a draft deletes it.
    expect(await mutate(service, "purchaseOrders.deletePurchaseOrder", { id: po.id })).toEqual({
      success: true,
      status: "cancelled",
    });
    const draft = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }],
    });
    expect(await mutate(service, "purchaseOrders.deletePurchaseOrder", { id: draft.id })).toEqual({
      success: true,
      status: "deleted",
    });
    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: draft.id })).toBeNull();

    // A header-only bill: no items, a subtotal only.
    const bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      subtotal: 500,
      paymentStatus: "unpaid",
    });
    expect(bill).toMatchObject({ total: 500, items: [] });

    // The Expenses tab's supplier order.
    const core = await mutate(service, "purchaseOrders.upsertCoreSupplierOrder", {
      supplierId: supplier.id,
      date: "2026-01-15",
      amount: 300,
      paidAmount: 100,
      status: "partially_paid",
    });
    expect(core).toMatchObject({ total: 300, paidAmount: 100, paymentStatus: "partial" });
    expect(await call(service, "purchaseOrders.listCoreSupplierOrders")).toContainEqual(
      expect.objectContaining({ id: core.id, status: "partially_paid" }),
    );
    expect(await stockOf(service, item.id)).toBe(15);
  });
});

/** An order for 5 bolts at 10 (no tax), placed, and its one line's id. */
async function placedOrder() {
  const file = await procurementFile();
  const { service, supplier, item } = file;
  const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
    supplierId: supplier.id,
    items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10, taxRate: 0 }],
  });
  await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: order.id, status: "ordered" });
  return { ...file, order, line: order.items[0].id as string };
}

describe("receiving", () => {
  it("changes stock exactly once: not again for a repeated client mutation id, an edit or a status change", async () => {
    const { service, path, supplier, item, order, line } = await placedOrder();
    const receive = { id: order.id, items: [{ orderItemId: line, quantityReceived: 3 }], clientMutationId: "rcv-once" };

    const first = await call(service, "purchaseOrders.receivePurchaseOrder", receive);
    expect(await call(service, "purchaseOrders.receivePurchaseOrder", receive)).toEqual(first);
    expect(await stockOf(service, item.id)).toBe(13);

    // The order is edited after the receipt: its line keeps what was received.
    const edited = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      id: order.id,
      supplierId: supplier.id,
      notes: "Call before delivery",
      items: [{ id: line, itemId: item.id, quantityOrdered: 5, unitPrice: 10, taxRate: 0 }],
    });
    expect(edited.items).toMatchObject([{ id: line, quantityOrdered: 5, quantityReceived: 3 }]);
    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: order.id, status: "partial" });
    expect(await stockOf(service, item.id)).toBe(13);

    // So the 3 already received can't come in a second time.
    await expect(
      mutate(service, "purchaseOrders.receivePurchaseOrder", { id: order.id, items: [{ orderItemId: line, quantityReceived: 5 }] }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("more than ordered") });
    expect(await stockOf(service, item.id)).toBe(13);
    const db = await inspect(path);
    expect(db.all("SELECT movement_type, quantity, reference_type, reference_id FROM inventory_stock_movements ORDER BY rowid")).toEqual([
      { movement_type: "initial", quantity: 10, reference_type: "manual", reference_id: null },
      { movement_type: "in", quantity: 3, reference_type: "purchase_order", reference_id: order.id },
    ]);
  });
});
