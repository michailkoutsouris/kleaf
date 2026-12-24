// Purchase orders, their items and receipts on a fresh business file. Only
// receiving changes stock.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { VAT_24_ON_TOP } from "./document-fixture";
import { call, mutate, stockOf, freshBusinessFile, inspect, changeSettings, versionOf, addLocation } from "./helpers";

/** A business file with a location, a supplier "Acme" and an item "Bolt" with 10 in stock. */
async function procurementFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  const location = await addLocation(service, "Central Warehouse", "warehouse");
  const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Acme" });
  const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "SKU1", name: "Bolt", currentStock: 10 });
  return { ...file, location, supplier, item };
}

describe("purchase orders", () => {
  it("name each line's barcode, which a receipt's scan looks for", async () => {
    const { service, supplier, item } = await procurementFile();
    const nut = await mutate(service, "inventory.upsertInventoryItem", { sku: "SKU2", name: "Nut", barcode: "5201234567890" });
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id, items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }, { itemId: nut.id, quantityOrdered: 1, unitPrice: 1 }],
    });
    const { items } = await call(service, "purchaseOrders.getPurchaseOrder", { id: order.id });
    expect(items.map((line: { sku: string; barcode?: string }) => [line.sku, line.barcode])).toEqual([["SKU1", undefined], ["SKU2", "5201234567890"]]);
  });

  it("create, receive in part and in full, cancel, delete a draft, and keep header-only bills", async () => {
    const { service, location, supplier, item } = await procurementFile();
    // A line's tax comes from its tax group (#45), here the business default.
    await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);

    // One line: 5 at 10 with 24% tax -> base 50, tax 12, total 62.
    const created = {
      supplierId: supplier.id,
      status: "draft",
      items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10 }],
      clientMutationId: "po1",
      id: "POR-AAAA1111",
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

    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "approved" });
    expect(
      await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "ordered" }),
    ).toMatchObject({ status: "ordered" });

    // Receive 3 of 5: partial, stock 13.
    const firstReceipt = {
      id: po.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
      items: [{ orderItemId, quantityReceived: 3 }],
      clientMutationId: "po-rcv1",
    };
    expect(await call(service, "purchaseOrders.receivePurchaseOrder", firstReceipt)).toEqual({
      receiptId: expect.stringMatching(/^RCT-/),
      orderStatus: "partial",
    });
    expect(await stockOf(service, item.id)).toBe(13);

    // The same call again receives nothing.
    await call(service, "purchaseOrders.receivePurchaseOrder", firstReceipt);
    expect(await stockOf(service, item.id)).toBe(13);

    // Only 2 remain to receive.
    await expect(
      mutate(service, "purchaseOrders.receivePurchaseOrder", {
        id: po.id,
        expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
        items: [{ orderItemId, quantityReceived: 5 }],
      }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("more than was ordered") });

    expect(
      await mutate(service, "purchaseOrders.receivePurchaseOrder", {
        id: po.id,
        expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
        items: [{ orderItemId, quantityReceived: 2 }],
      }),
    ).toEqual({ receiptId: expect.stringMatching(/^RCT-/), orderStatus: "received" });
    expect(await stockOf(service, item.id)).toBe(15);
    expect(
      (await call(service, "inventory.listStockMovements", { itemId: item.id })).map((m: any) => [m.movementType, m.quantity]),
    ).toEqual(expect.arrayContaining([["initial", 10], ["in", 3], ["in", 2]]));
    expect(await call(service, "inventory.listStockMovements", { itemId: item.id })).toHaveLength(3);

    // A received order is final: deleting it would cancel it, which its machine refuses. A draft is deleted.
    await expect(mutate(service, "purchaseOrders.deletePurchaseOrder", { id: po.id })).rejects.toMatchObject({ status: 409 });
    expect((await call(service, "purchaseOrders.getPurchaseOrder", { id: po.id })).status).toBe("received");
    const draft = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }],
    });
    expect(await mutate(service, "purchaseOrders.deletePurchaseOrder", { id: draft.id })).toEqual({
      success: true,
      status: "deleted",
    });
    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: draft.id })).toBeNull();

    // An expense: no items, a subtotal only.
    const bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      kind: "expense",
      subtotal: 500,
      paymentStatus: "unpaid",
    });
    expect(bill).toMatchObject({ kind: "expense", total: 500, items: [] });
    // The kind is what it was created as: an expense takes no lines, an order needs them.
    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: bill.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", bill.id), items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }] }),
    ).rejects.toMatchObject({ status: 400, message: "An expense has no lines" });
    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, subtotal: 500 }),
    ).rejects.toMatchObject({ status: 400, message: "At least one item is required" });
    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, kind: "expense" }),
    ).rejects.toMatchObject({ status: 400, message: "An expense needs an amount" });

    // The Expenses tab's supplier order.
    const core = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      kind: "expense",
      orderDate: "2026-01-15",
      subtotal: 300,
      paidAmount: 100,
      paymentStatus: "partial",
    });
    expect(core).toMatchObject({ total: 300, paidAmount: 100, paymentStatus: "partial" });
    expect((await call(service, "pageData.getExpensesPageData")).bills).toContainEqual(
      expect.objectContaining({ id: core.id, status: "partial" }),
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
    status: "ordered",
    items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10 }],
  });
  return { ...file, order, line: order.items[0].id as string };
}

describe("receiving", () => {
  it("changes stock exactly once: not again for a repeated client mutation id, an edit or a status change", async () => {
    const { service, path, supplier, item, order, line } = await placedOrder();
    const receive = { id: order.id, expectedVersion: order.version, items: [{ orderItemId: line, quantityReceived: 3 }], clientMutationId: "rcv-once" };

    const first = await call(service, "purchaseOrders.receivePurchaseOrder", receive);
    expect(await call(service, "purchaseOrders.receivePurchaseOrder", receive)).toEqual(first);
    expect(await stockOf(service, item.id)).toBe(13);

    // The order is edited after the receipt: its line keeps what was received.
    const edited = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      id: order.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", order.id),
      supplierId: supplier.id,
      notes: "Call before delivery",
      items: [{ id: line, itemId: item.id, quantityOrdered: 5, unitPrice: 10 }],
    });
    expect(edited.items).toMatchObject([{ id: line, quantityOrdered: 5, quantityReceived: 3 }]);
    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: order.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", order.id), status: "partial" });
    expect(await stockOf(service, item.id)).toBe(13);

    // So the 3 already received can't come in a second time.
    await expect(
      mutate(service, "purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", order.id), items: [{ orderItemId: line, quantityReceived: 5 }] }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("more than was ordered") });
    expect(await stockOf(service, item.id)).toBe(13);
    const db = await inspect(path);
    expect(db.all("SELECT movement_type, quantity, reference_type, reference_id FROM inventory_stock_movements ORDER BY rowid")).toEqual([
      { movement_type: "initial", quantity: 10, reference_type: "manual", reference_id: null },
      { movement_type: "in", quantity: 3, reference_type: "purchase_order", reference_id: order.id },
    ]);
  });
  it("records each partial receipt and adds only what it received; a later receipt adds the rest", async () => {
    const { service, path, item, order, line } = await placedOrder();

    const first = await mutate(service, "purchaseOrders.receivePurchaseOrder", {
      id: order.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", order.id),
      notes: "First pallet",
      items: [{ orderItemId: line, quantityReceived: 2 }],
    });
    expect(first.orderStatus).toBe("partial");
    expect(await stockOf(service, item.id)).toBe(12);
    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: order.id })).toMatchObject({
      status: "partial",
      receivedDate: undefined,
      items: [{ id: line, quantityOrdered: 5, quantityReceived: 2 }],
      receipts: [{ id: first.receiptId, notes: "First pallet", items: [{ itemId: item.id, quantityReceived: 2 }] }],
    });

    const rest = await mutate(service, "purchaseOrders.receivePurchaseOrder", {
      id: order.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", order.id),
      items: [{ orderItemId: line, quantityReceived: 3 }],
    });
    expect(rest.orderStatus).toBe("received");
    expect(await stockOf(service, item.id)).toBe(15);
    const received = await call(service, "purchaseOrders.getPurchaseOrder", { id: order.id });
    expect(received).toMatchObject({ status: "received", items: [{ quantityReceived: 5 }] });
    expect(received.receivedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(received.receipts.map((r: any) => r.items[0].quantityReceived).sort()).toEqual([2, 3]);
    const db = await inspect(path);
    expect(db.all("SELECT quantity, stock_before, stock_after FROM inventory_stock_movements WHERE movement_type = 'in' ORDER BY rowid")).toEqual([
      { quantity: 2, stock_before: 10, stock_after: 12 },
      { quantity: 3, stock_before: 12, stock_after: 15 },
    ]);
  });
});

describe("editing a partly received order", () => {
  /** An order of 5 bolts with 4 received, and 2 nuts still to come. */
  async function partlyReceived() {
    const file = await procurementFile();
    const { service, supplier, item } = file;
    const nut = await mutate(service, "inventory.upsertInventoryItem", { sku: "SKU2", name: "Nut", currentStock: 0 });
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id, status: "ordered", items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10 }, { itemId: nut.id, quantityOrdered: 2, unitPrice: 1 }],
    });
    const [bolts, nuts] = order.items;
    const version = () => versionOf(service, "purchaseOrders.getPurchaseOrder", order.id);
    await mutate(service, "purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: await version(), items: [{ orderItemId: bolts.id, quantityReceived: 4 }] });
    const edit = async (items: unknown[]) => mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: await version(), items });
    return { ...file, nut, order, edit, bolts: { id: bolts.id, itemId: item.id, quantityOrdered: 5, unitPrice: 10 }, nuts: { id: nuts.id, itemId: nut.id, quantityOrdered: 2, unitPrice: 1 } };
  }

  it("keeps what came in: its line is not removed, given another item or ordered for less", async () => {
    const { service, order, nut, edit, bolts, nuts } = await partlyReceived();
    const before = await call(service, "purchaseOrders.getPurchaseOrder", { id: order.id });
    for (const items of [[nuts], [{ ...bolts, itemId: nut.id }, nuts], [{ ...bolts, quantityOrdered: 3 }, nuts]]) {
      await expect(edit(items)).rejects.toMatchObject({ status: 409, message: 'Already received of "Bolt": 4. The line cannot be removed or order less', params: { received: 4, item: "Bolt" } });
    }
    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: order.id })).toEqual(before);
  });

  // Regression: such an order stayed partial for good, with nothing left to receive and only a cancel to end it.
  it("ends it once nothing is still to come: it is received, and History leaves it so", async () => {
    const { service, item, order, edit, bolts, nuts } = await partlyReceived();
    expect(await edit([{ ...bolts, quantityOrdered: 4 }, nuts])).toMatchObject({ status: "partial" });
    const done = await edit([{ ...bolts, quantityOrdered: 4 }]);
    expect(done).toMatchObject({ status: "received", receivedDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), items: [{ quantityOrdered: 4, quantityReceived: 4 }] });
    expect(await stockOf(service, item.id)).toBe(14);
    const { entries } = await call(service, "activity.list");
    const edited = entries.find((entry: any) => entry.entityId === order.id);
    expect(await call(service, "activity.reverseAnalyze", { id: edited.id })).toMatchObject({ canReverse: false, blockers: [{ label: "Received stock" }] });
  });

  it("leaves it waiting for the approval its new total needs, and ends it with that", async () => {
    const { service, order, edit, bolts } = await partlyReceived();
    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });
    expect(await edit([{ ...bolts, quantityOrdered: 4, unitPrice: 200 }])).toMatchObject({ status: "partial", needsApproval: true });
    const approved = await mutate(service, "purchaseOrders.approvePurchaseOrder", { id: order.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", order.id) });
    expect(approved).toMatchObject({ status: "received", needsApproval: false, receivedDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });
});

// No role-denial cases (an editor setting the threshold or approving): a
// business file has no roles.
describe("an order's lines and status", () => {
  it("are its own, each once and never none, and a status it has already changes nothing", async () => {
    const { service, supplier, item, path } = await procurementFile();
    const line = { itemId: item.id, quantityOrdered: 5, unitPrice: 10 };
    const save = (args: Record<string, unknown>) => mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, ...args });
    const [first, second] = [await save({ items: [line] }), await save({ items: [line] })];
    const own = { ...line, id: second.items[0].id };
    const edit = (items: unknown[]) => save({ id: second.id, expectedVersion: second.version, items });
    const foreign = first.items[0].id;
    await expect(edit([own, { ...line, id: foreign }])).rejects.toMatchObject({ status: 409, message: `Line ${foreign} belongs to another record` });
    await expect(edit([own, own])).rejects.toMatchObject({ status: 400, message: `Line ${own.id} appears more than once` });
    await expect(edit([])).rejects.toMatchObject({ status: 400, message: "At least one item is required" });
    // No list at all is an edit of the rest.
    expect((await save({ id: second.id, expectedVersion: second.version, notes: "Call first" })).items).toHaveLength(1);

    const db = await inspect(path);
    const entries = () => db.all("SELECT count(*) AS n FROM activity_log")[0].n;
    const before = entries();
    expect(await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: first.id, expectedVersion: first.version, status: first.status })).toMatchObject({ status: first.status, version: first.version });
    expect(entries()).toBe(before);
    await expect(mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: first.id, expectedVersion: first.version + 1, status: first.status })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  });
});

describe("approval", () => {
  it("holds an order at or over the threshold until it is approved, with no role check", async () => {
    const { service, path, location, supplier, item } = await procurementFile();
    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });
    expect((await call(service, "settings.getSettings")).procurement).toEqual({ poApprovalThreshold: 500, costsIncludeTax: null });

    // 2 x 300 = 600 before tax: over the threshold.
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      orderDate: "2026-07-12",
      locationId: location.publicId,
      items: [{ itemId: item.id, quantityOrdered: 2, unitPrice: 300 }],
    });
    expect(po.total).toBeGreaterThanOrEqual(500);

    const refusal = { status: 409, message: "This purchase order requires approval first" };
    // A draft may be placed directly, but not over the threshold before its approval.
    await expect(
      mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "ordered" }),
    ).rejects.toMatchObject(refusal);
    // Marking it approved by hand is not an approval: it still may not be placed.
    expect(
      await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "approved" }),
    ).toMatchObject({ status: "approved", approvedAt: undefined });
    await expect(
      mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "ordered" }),
    ).rejects.toMatchObject(refusal);
    await expect(
      mutate(service, "purchaseOrders.receivePurchaseOrder", {
        id: po.id,
        expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
        items: [{ orderItemId: po.items[0].id, quantityReceived: 1 }],
      }),
    ).rejects.toMatchObject(refusal);
    expect(await stockOf(service, item.id)).toBe(10);

    // Cancelling needs no approval. A second order, as a cancelled one is final.
    const other = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      locationId: location.publicId,
      items: [{ itemId: item.id, quantityOrdered: 2, unitPrice: 300 }],
    });
    expect(
      await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: other.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", other.id), status: "cancelled" }),
    ).toMatchObject({ status: "cancelled" });
    await expect(
      mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: other.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", other.id), status: "draft" }),
    ).rejects.toMatchObject({ status: 409, message: "A purchase order cannot move from cancelled to draft" });

    // Regression: the plain save once set any status, approval or not.
    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "ordered" }),
    ).rejects.toMatchObject(refusal);
    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", {
        supplierId: supplier.id,
        locationId: location.publicId,
        status: "ordered",
        items: [{ itemId: item.id, quantityOrdered: 2, unitPrice: 300 }],
      }),
    ).rejects.toMatchObject(refusal);
    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "received" }),
    ).rejects.toMatchObject({ status: 409, message: "A purchase order becomes received only through its receive action" });

    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: po.id })).toMatchObject({ needsApproval: true });
    const approve = { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), clientMutationId: "ap-1" };
    const approved = await call(service, "purchaseOrders.approvePurchaseOrder", approve);
    expect(approved).toMatchObject({ status: "approved", approvedAt: expect.any(Number), needsApproval: false });
    expect(await call(service, "purchaseOrders.approvePurchaseOrder", approve)).toEqual(approved);

    expect(
      await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), status: "ordered" }),
    ).toMatchObject({ status: "ordered" });
    expect(
      await mutate(service, "purchaseOrders.receivePurchaseOrder", {
        id: po.id,
        expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
        items: [{ orderItemId: po.items[0].id, quantityReceived: 2 }],
      }),
    ).toEqual({ receiptId: expect.stringMatching(/^RCT-/), orderStatus: "received" });
    expect(await stockOf(service, item.id)).toBe(12);

    // The approval is in History, from the desktop app, with no user.
    const db = await inspect(path);
    const entries = db.all(
      "SELECT action, change_source, before, after FROM activity_log WHERE entity_type = 'purchase_order' ORDER BY rowid",
    );
    const approval = entries.find((e) => e.before && !JSON.parse(e.before).approved_at && JSON.parse(e.after).approved_at);
    expect(approval).toMatchObject({ action: "update", change_source: "desktop" });
    expect(JSON.parse(approval.after)).toMatchObject({ status: "approved" });
    expect((await call(service, "activity.list")).entries).toContainEqual(
      expect.objectContaining({ entityType: "purchase_order", entityId: po.id, changeSource: "desktop" }),
    );
  });

  it("lets an order under the threshold, or any order once the threshold is cleared, advance freely, straight from draft or pending", async () => {
    const { service, location, supplier, item } = await procurementFile();
    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });
    const order = (unitPrice: number, quantityOrdered: number) =>
      mutate(service, "purchaseOrders.upsertPurchaseOrder", {
        supplierId: supplier.id,
        locationId: location.publicId,
        items: [{ itemId: item.id, quantityOrdered, unitPrice }],
      });
    const advance = async (id: string) => {
      await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", id), status: "approved" });
      return mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", id), status: "ordered" });
    };
    // Straight from draft, or from pending, to ordered.
    const place = async (id: string) => mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", id), status: "ordered" });

    expect(await advance((await order(50, 1)).id)).toMatchObject({ status: "ordered" });
    expect(await place((await order(50, 1)).id)).toMatchObject({ status: "ordered" });
    const pending = await order(50, 2);
    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: pending.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", pending.id), status: "pending" });
    expect(await place(pending.id)).toMatchObject({ status: "ordered" });

    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: null });
    expect(await advance((await order(400, 3)).id)).toMatchObject({ status: "ordered" });
    expect(await place((await order(400, 3)).id)).toMatchObject({ status: "ordered" });
  });
});

describe("replenishment drafts", () => {
  it("drafts one order per preferred supplier from low-stock items, and changes no stock", async () => {
    const { service, path } = await freshBusinessFile();
    // Two locations, so only an item's own location can say where its order is received.
    const warehouse = await addLocation(service, "WH", "warehouse");
    await addLocation(service, "Store", "store");
    const supplierA = await mutate(service, "suppliers.upsertSupplier", { name: "Supplier A" });
    const supplierB = await mutate(service, "suppliers.upsertSupplier", { name: "Supplier B" });
    const stocked = (sku: string, currentStock: number, minimumStock: number, reorderQuantity: number, supplierId?: string) =>
      mutate(service, "inventory.upsertInventoryItem", {
        sku,
        name: sku,
        currentStock,
        minimumStock,
        reorderQuantity,
        costPrice: 10,
        ...(supplierId ? { primarySupplierId: supplierId } : {}),
        locationId: warehouse.publicId,
      });
    await stocked("A-1", 2, 5, 8, supplierA.id); // low: orders 8
    await stocked("A-2", 0, 3, 0, supplierA.id); // low, no reorder quantity: orders the shortfall, 3
    await stocked("B-1", 1, 4, 10, supplierB.id); // low: orders 10
    await stocked("N-1", 0, 2, 5); // low, no supplier: skipped
    await stocked("H-1", 20, 5, 5, supplierA.id); // healthy: left out
    const stockBefore = (await inspect(path)).all("SELECT public_id, current_stock FROM inventory_items ORDER BY rowid");

    const draft = { clientMutationId: "repl-1" };
    const result = await call(service, "purchaseOrders.createReplenishmentDraft", draft);
    expect(result.ordersCreated).toBe(2);
    expect(result.skipped).toEqual([{ itemId: expect.stringMatching(/^ITM-/), itemName: "N-1" }]);

    const orders = await Promise.all(
      result.createdOrders.map((o: any) => call(service, "purchaseOrders.getPurchaseOrder", { id: o.purchaseOrderId })),
    );
    const poA = orders.find((o: any) => o.supplierId === supplierA.id);
    const poB = orders.find((o: any) => o.supplierId === supplierB.id);
    expect(poA).toMatchObject({ status: "draft", locationId: warehouse.publicId, receipts: [], sourceType: "auto_replenishment" });
    expect(poA.notes).toBeUndefined();
    expect(poA.total).toBeGreaterThan(0);
    expect(poA.items.map((l: any) => [l.itemName, l.quantityOrdered, l.unitPrice]).sort()).toEqual([
      ["A-1", 8, 10],
      ["A-2", 3, 10],
    ]);
    expect(poB.items.map((l: any) => [l.itemName, l.quantityOrdered])).toEqual([["B-1", 10]]);

    // A repeated client mutation id drafts nothing more.
    const replay = await call(service, "purchaseOrders.createReplenishmentDraft", draft);
    expect(replay).toEqual(result);
    expect(await call(service, "purchaseOrders.listPurchaseOrders")).toHaveLength(2);

    // What the open drafts bring in is not ordered again.
    const again = await mutate(service, "purchaseOrders.createReplenishmentDraft", {});
    expect(again).toMatchObject({ ordersCreated: 0, skipped: [{ itemName: "N-1" }] });
    expect(again.alreadyOrdered.map((i: any) => [i.itemName, i.quantityOnOrder]).sort()).toEqual([["A-1", 8], ["A-2", 3], ["B-1", 10]]);

    // A run scoped to one item drafts one order, once the first is cancelled.
    const a1 = poA.items.find((l: any) => l.itemName === "A-1").itemId;
    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: poA.id, status: "cancelled", expectedVersion: poA.version });
    const scoped = await mutate(service, "purchaseOrders.createReplenishmentDraft", { itemIds: [a1] });
    expect(scoped).toMatchObject({ ordersCreated: 1, createdOrders: [{ supplierName: "Supplier A", items: [{ itemName: "A-1", quantityOrdered: 8 }], total: poA.items.find((l: any) => l.itemName === "A-1").lineTotal }] });

    const db = await inspect(path);
    expect(db.all("SELECT public_id, current_stock FROM inventory_items ORDER BY rowid")).toEqual(stockBefore);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements WHERE movement_type <> 'initial'")).toEqual([{ n: 0 }]);
    expect(db.all("SELECT count(*) AS n FROM purchase_order_receipts")).toEqual([{ n: 0 }]);
  });
});

describe("a replenishment line", () => {
  it("orders at least what brings the item up to its minimum, counting what is on its way", async () => {
    const { service, supplier } = await procurementFile();
    const item = await mutate(service, "inventory.upsertInventoryItem", {
      sku: "LOW", name: "Low", currentStock: 1, minimumStock: 20, reorderQuantity: 5, costPrice: 2, primarySupplierId: supplier.id,
    });
    await mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, items: [{ itemId: item.id, quantityOrdered: 4, unitPrice: 2 }] });

    const drafted = await mutate(service, "purchaseOrders.createReplenishmentDraft", { itemIds: [item.id] });

    expect(drafted.createdOrders[0].items).toEqual([{ itemId: item.id, itemName: "Low", quantityOrdered: 15 }]); // 20 - 1 - 4
  });
});

describe("the payment of a purchase", () => {
  it("is told by what was paid when no status is sent", async () => {
    const { service, supplier } = await procurementFile();
    const expense = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "expense", supplierId: supplier.id, subtotal: 100, paidAmount: 40 });
    expect(expense).toMatchObject({ paymentStatus: "partial", paidAmount: 40 });

    const settled = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: expense.id, expectedVersion: expense.version, paidAmount: 100 });
    expect(settled).toMatchObject({ paymentStatus: "paid", paidAmount: 100 });
    const kept = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: expense.id, expectedVersion: settled.version, notes: "Paid in cash" });
    expect(kept).toMatchObject({ paymentStatus: "paid", paidAmount: 100 });
  });
});

describe("stored values", () => {
  it("keep money at 2 decimals and quantities at 3, rounding half away from zero", async () => {
    const { service, path, supplier, item } = await procurementFile();
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      shippingCost: 2.675,
      status: "ordered",
      items: [{ itemId: item.id, quantityOrdered: 2.0005, unitPrice: 1.005 }],
    });
    // 2.001 x 1.01 = 2.02101 -> 2.02; plus 2.68 shipping.
    expect(po).toMatchObject({ subtotal: 2.02, shippingCost: 2.68, total: 4.7 });
    expect(po.items).toMatchObject([{ quantityOrdered: 2.001, unitPrice: 1.01, lineTotal: 2.02 }]);
    await mutate(service, "purchaseOrders.receivePurchaseOrder", {
      id: po.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
      items: [{ orderItemId: po.items[0].id, quantityReceived: 1.0004 }],
    });

    const db = await inspect(path);
    expect(db.all("SELECT subtotal, shipping_cost, total_amount, typeof(total_amount) AS kind FROM purchase_orders")).toEqual([
      { subtotal: 2.02, shipping_cost: 2.68, total_amount: 4.7, kind: "real" },
    ]);
    expect(db.all("SELECT quantity_ordered, quantity_received, unit_price, line_total FROM purchase_order_items")).toEqual([
      { quantity_ordered: 2.001, quantity_received: 1, unit_price: 1.01, line_total: 2.02 },
    ]);
    expect(db.all("SELECT current_stock FROM inventory_items")).toEqual([{ current_stock: 11 }]);
  });

  it("refuse an order edit made on a stale version, and keep the newer one", async () => {
    const { service, path, supplier, item } = await procurementFile();
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10 }],
    });
    const edit = (notes: string, quantityOrdered: number) =>
      mutate(service, "purchaseOrders.upsertPurchaseOrder", {
        id: po.id,
        notes,
        expectedVersion: po.version,
        items: [{ id: po.items[0].id, itemId: item.id, quantityOrdered, unitPrice: 10 }],
      });

    const newer = await edit("Window A", 6);
    expect(newer.version).toBe(po.version + 1);
    await expect(edit("Window B", 7)).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
      details: { expectedVersion: po.version, currentVersion: newer.version },
    });

    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: po.id })).toMatchObject({
      notes: "Window A",
      version: newer.version,
      items: [{ quantityOrdered: 6 }],
    });
    const db = await inspect(path);
    expect(db.all("SELECT quantity_ordered FROM purchase_order_items")).toEqual([{ quantity_ordered: 6 }]);
  });
});

describe("delete guards that waited for purchase orders", () => {
  it("refuse deleting the location an order is received at, and the database refuses an order to a location that does not exist", async () => {
    const { service, path, location, supplier, item } = await procurementFile();
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }],
    });
    expect(po.locationId).toBe(location.publicId);
    await mutate(service, "inventory.deleteInventoryItem", { id: item.id, cascade: true }); // the item is not what blocks

    await expect(mutate(service, "locations.deleteLocation", { id: location.publicId })).rejects.toMatchObject({
      code: "DELETE_BLOCKED",
      details: { manual: [{ key: "purchase_orders", label: "Purchase order", kind: "manual", count: 1 }] },
    });

    const db = await inspect(path, { writable: true });
    expect(() => db.run("UPDATE purchase_orders SET location_id = 'LOC-NOPE0000'")).toThrow(
      expect.objectContaining({ code: "SQLITE_CONSTRAINT_FOREIGNKEY" }),
    );
  });

  it("report an inventory item's lines on open orders, and with cascade remove them, never a closed order's", async () => {
    const { service, path, supplier, item } = await procurementFile();
    const order = (status: string) =>
      mutate(service, "purchaseOrders.upsertPurchaseOrder", {
        supplierId: supplier.id,
        status,
        items: [{ itemId: item.id, quantityOrdered: 1, unitPrice: 1 }],
      });
    const open = await order("ordered");
    // Only a status change closes an order: none starts closed.
    const closed = await order("ordered");
    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: closed.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", closed.id), status: "cancelled" });
    const OPEN_LINES = { key: "open_po_items", label: "Open purchase order", kind: "cascade", count: 1 };

    expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_item", id: item.id })).toMatchObject({
      blockers: [OPEN_LINES],
      canDelete: false,
      canCascade: true,
    });
    await expect(mutate(service, "inventory.deleteInventoryItem", { id: item.id })).rejects.toMatchObject({
      code: "DELETE_BLOCKED",
      message: "Cannot delete — still referenced by 1 open purchase order",
    });

    expect(await mutate(service, "inventory.deleteInventoryItem", { id: item.id, cascade: true })).toEqual({ success: true });
    const db = await inspect(path);
    expect(
      db.all("SELECT purchase_order_id, deleted_at IS NOT NULL AS deleted FROM purchase_order_items ORDER BY purchase_order_id = ?", closed.id),
    ).toEqual([
      { purchase_order_id: open.id, deleted: 1 },
      { purchase_order_id: closed.id, deleted: 0 },
    ]);
  });
});

describe("purchase orders in History", () => {
  type Entry = { id: string; action: string; entityType: string; entityId: string };
  const entriesFor = async (service: LocalService, id: string) =>
    ((await call(service, "activity.list")).entries as Entry[]).filter((e) => e.entityId === id).reverse();

  it("undo a draft's creation, but not while the order has received stock", async () => {
    const { service, path, supplier } = await procurementFile();
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      kind: "expense",
      subtotal: 50,
      paymentStatus: "unpaid",
      orderDate: "2026-07-04",
    });
    const [created] = await entriesFor(service, po.id);
    expect(created).toMatchObject({ action: "create", entityType: "purchase_order" });
    expect(await call(service, "activity.reverseAnalyze", { id: created.id })).toMatchObject({ canReverse: true, blockers: [] });

    // The order is marked received behind the handlers' back.
    const db = await inspect(path, { writable: true });
    db.run("UPDATE purchase_orders SET status = 'received' WHERE public_id = ?", po.id);
    expect(await call(service, "activity.reverseAnalyze", { id: created.id })).toMatchObject({
      canReverse: false,
      blockers: [{ label: "Received stock", count: 1 }],
    });
    db.run("UPDATE purchase_orders SET status = 'draft' WHERE public_id = ?", po.id);

    expect(await mutate(service, "activity.reverse", { id: created.id })).toEqual({ reversed: true });
    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: po.id })).toBeNull();
  });

  it("refuse to undo an order's creation once it has a receipt", async () => {
    const { service, supplier, item } = await procurementFile();
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      status: "ordered",
      items: [{ itemId: item.id, quantityOrdered: 4, unitPrice: 1 }],
    });
    await mutate(service, "purchaseOrders.receivePurchaseOrder", {
      id: po.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id),
      items: [{ orderItemId: po.items[0].id, quantityReceived: 1 }],
    });
    const [created] = await entriesFor(service, po.id);

    expect(await call(service, "activity.reverseAnalyze", { id: created.id })).toMatchObject({
      canReverse: false,
      blockers: expect.arrayContaining([{ label: "Receipt", count: 1 }, { label: "Received stock", count: 1 }]),
    });
    expect(await mutate(service, "activity.reverse", { id: created.id })).toMatchObject({ reversed: false, reason: "blocked" });
    expect(await stockOf(service, item.id)).toBe(11);
  });
});

describe("tracked items", () => {
  it("are received only with their serial or lot detail, which the registers take in", async () => {
    const { service, path, supplier, location } = await procurementFile();
    const db = await inspect(path, { writable: true });
    const tracked = (publicId: string, mode: string) =>
      db.run(
        "INSERT INTO inventory_items (id, created_at, updated_at, public_id, sku, name, location_id, current_stock, tracking_mode) VALUES (?, 1, 1, ?, ?, ?, ?, 0, ?)",
        crypto.randomUUID(),
        publicId,
        publicId,
        `Tracked ${mode}`,
        location.publicId,
        mode,
      );
    tracked("ITM-SERIAL01", "serial");
    tracked("ITM-LOTLOT01", "lot");
    const po = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      status: "ordered",
      items: [
        { itemId: "ITM-SERIAL01", quantityOrdered: 2, unitPrice: 100 },
        { itemId: "ITM-LOTLOT01", quantityOrdered: 10, unitPrice: 1 },
      ],
    });
    const line = (itemId: string) => po.items.find((l: any) => l.itemId === itemId).id;
    const receive = async (items: unknown[]) => mutate(service, "purchaseOrders.receivePurchaseOrder", { id: po.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", po.id), items });

    await expect(receive([{ orderItemId: line("ITM-SERIAL01"), quantityReceived: 2 }])).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("give 2 serial numbers"),
    });
    await expect(receive([{ orderItemId: line("ITM-LOTLOT01"), quantityReceived: 10 }])).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("lot allocations must total 10"),
    });
    expect(db.all("SELECT count(*) AS n FROM purchase_order_receipts")).toEqual([{ n: 0 }]);

    await receive([
      { orderItemId: line("ITM-SERIAL01"), quantityReceived: 2, serials: ["B1", "B2"] },
      { orderItemId: line("ITM-LOTLOT01"), quantityReceived: 10, lots: [{ lotNumber: "L-1", quantity: 10, expiryDate: "2027-01-31" }] },
    ]);
    expect(db.all("SELECT public_id, current_stock FROM inventory_items WHERE tracking_mode IS NOT NULL ORDER BY public_id")).toEqual([
      { public_id: "ITM-LOTLOT01", current_stock: 10 },
      { public_id: "ITM-SERIAL01", current_stock: 2 },
    ]);
    expect(db.all("SELECT serial_number, status, source_type, source_id FROM inventory_serials ORDER BY serial_number")).toEqual([
      { serial_number: "B1", status: "in_stock", source_type: "purchase_order", source_id: po.id },
      { serial_number: "B2", status: "in_stock", source_type: "purchase_order", source_id: po.id },
    ]);
    expect(db.all("SELECT lot_number, quantity_remaining, expiry_date FROM inventory_lots")).toEqual([
      { lot_number: "L-1", quantity_remaining: 10, expiry_date: "2027-01-31" },
    ]);
    // Each receipt movement records the units it brought in.
    expect(
      db.all("SELECT tracking_detail FROM inventory_stock_movements WHERE reference_type = 'purchase_order' ORDER BY inventory_item_id"),
    ).toEqual([
      { tracking_detail: JSON.stringify({ lots: [{ lotNumber: "L-1", quantity: 10, expiryDate: "2027-01-31" }] }) },
      { tracking_detail: JSON.stringify({ serials: ["B1", "B2"] }) },
    ]);
  });
});

describe("whole-list reads", () => {
  it("count every live order: the procurement totals and the order list are not cut at a page size", async () => {
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    for (let n = 0; n < 250; n += 1) {
      db.run(
        `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, order_date, total_amount, status)
         VALUES (?, 0, 0, ?, 'SUP-WHOLE001', '2026-06-01', 1, 'ordered')`,
        crypto.randomUUID(), `POR-W${String(n).padStart(7, "0")}`,
      );
    }
    db.close();

    const page = await call(service, "pageData.getProcurementPageData");
    expect(page.orders).toHaveLength(250);
    expect(page.metrics).toMatchObject({ totalOrders: 250, activeOrders: 250 });
    expect(await call(service, "purchaseOrders.listPurchaseOrders", { limit: 10 })).toHaveLength(10);
  });
});
