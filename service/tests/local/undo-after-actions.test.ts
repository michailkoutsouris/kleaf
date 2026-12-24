// Undoing an older History entry of a record a dedicated action has moved on
// since: a draft issued, a quote accepted, an order received. What that action
// did (a number taken, a sale made, stock moved) is never rewritten from under it.
import { describe, expect, it } from "vitest";

import { addLocation, clientOf, freshBusinessFile, inspect, saveCustomer, stockOf } from "./helpers";

type Entry = { id: string; action: string; entityType: string; entityId: string; summary?: string };

async function businessFile() {
  const { service, path } = await freshBusinessFile();
  const { call, mutate } = clientOf(service);
  await addLocation(service, "Shop");
  await mutate("businessProfile.saveBusinessProfile", { companyName: "Shop Ltd", address: "Ermou 1", city: "Athens", postalCode: "10563", taxId: "094014201" });
  /** One record's History entries, oldest first. */
  const entriesOf = async (entityId: string) =>
    ((await call("activity.list")).entries as Entry[]).filter((entry) => entry.entityId === entityId).reverse();
  const undo = (entry: Entry) => mutate("activity.reverse", { id: entry.id });
  return { service, path, call, mutate, entriesOf, undo };
}

describe("undoing a draft document's creation once it is issued", () => {
  it("cancels the document and keeps its number, as undoing its issue does", async () => {
    const { service, call, mutate, entriesOf, undo } = await businessFile();
    const customer = await saveCustomer(service, "Buyer");
    const work = await mutate("catalog.upsertCatalogItem", { customName: "Work", defaultPrice: 100, itemType: "service", manualTemplate: { templateName: "Work" } });
    await mutate("customerSales.upsertCustomerSale", {
      customerId: customer.publicId, date: "2026-06-01", paymentMethod: "card", items: [{ catalogItemId: work.id, quantity: 1, unitPrice: 100 }],
    });
    const [sale] = await call("customerSales.listCustomerSales");
    const draft = await mutate("invoices.createCustomerSaleInvoice", { id: sale.id, draft: true, kind: "receipt" });
    const [created] = await entriesOf(draft.id);
    expect(await call("activity.reverseAnalyze", { id: created.id })).toMatchObject({ effect: "remove_created" });
    const { documentNumber } = await mutate("invoices.issueInvoice", { id: draft.id, expectedVersion: draft.version });
    expect(documentNumber).toBeTruthy();

    expect(await call("activity.reverseAnalyze", { id: created.id })).toMatchObject({ canReverse: true, effect: "cancel_invoice" });
    expect(await undo(created)).toEqual({ reversed: true });

    expect(await call("invoices.getInvoice", { id: draft.id })).toMatchObject({ documentNumber, cancelledAt: expect.any(Number) });
  });
});

describe("undoing an older change of an accepted quote", () => {
  it("is refused for its lines and for its status, so the quote stays what its sale was made from", async () => {
    const { service, call, mutate, entriesOf, undo } = await businessFile();
    const customer = await saveCustomer(service, "Buyer");
    const work = await mutate("catalog.upsertCatalogItem", { customName: "Work", defaultPrice: 100, itemType: "service", manualTemplate: { templateName: "Work" } });
    const quoteArgs = { customerId: customer.publicId, items: [{ catalogItemId: work.id, quantity: 1, unitPrice: 100 }] };
    const quote = await mutate("quotes.upsertQuote", quoteArgs);
    const edited = await mutate("quotes.upsertQuote", {
      ...quoteArgs, id: quote.id, expectedVersion: quote.version, items: [{ catalogItemId: work.id, quantity: 3, unitPrice: 80 }],
    });
    const sent = await mutate("quotes.updateQuoteStatus", { id: quote.id, expectedVersion: edited.version, status: "sent" });
    await mutate("quotes.convertToSale", { id: quote.id, expectedVersion: sent.version });

    const [, edit, send] = await entriesOf(quote.id);
    for (const entry of [edit, send]) {
      expect(await call("activity.reverseAnalyze", { id: entry.id })).toMatchObject({ canReverse: false, reason: "blocked", blockers: [{ label: "Accepted quote", count: 1 }] });
      expect(await undo(entry)).toMatchObject({ reversed: false, reason: "blocked" });
    }
    expect(await call("quotes.getQuote", { id: quote.id })).toMatchObject({ status: "accepted", items: [{ quantity: 3, unitPrice: 80 }] });
  });
});

describe("undoing a purchase order's change", () => {
  async function ordering() {
    const file = await businessFile();
    const { mutate } = file;
    const supplier = await mutate("suppliers.upsertSupplier", { name: "Acme" });
    const bolt = await mutate("inventory.upsertInventoryItem", { sku: "BOLT", name: "Bolt", currentStock: 0 });
    const nut = await mutate("inventory.upsertInventoryItem", { sku: "NUT", name: "Nut", currentStock: 0 });
    const order = await mutate("purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id, status: "ordered", items: [{ itemId: bolt.id, quantityOrdered: 5, unitPrice: 10, notes: "Zinc" }],
    });
    const [line] = order.items!;
    return { ...file, supplier, bolt, nut, order, line };
  }

  it("puts its lines back with its totals", async () => {
    const { call, mutate, entriesOf, undo, bolt, nut, order, line } = await ordering();
    await mutate("purchaseOrders.upsertPurchaseOrder", {
      id: order.id, expectedVersion: order.version,
      items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 7, unitPrice: 8 }, { itemId: nut.id, quantityOrdered: 100, unitPrice: 0.1 }],
    });
    const [, edit] = await entriesOf(order.id);

    expect(await undo(edit)).toEqual({ reversed: true });

    const restored = await call("purchaseOrders.getPurchaseOrder", { id: order.id });
    expect(restored).toMatchObject({ total: 50, items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 5, unitPrice: 10, lineTotal: 50, notes: "Zinc" }] });
    expect(restored.items).toHaveLength(1);
  });

  it("is refused for its lines and its status once goods came in, while a payment can still be undone", async () => {
    const { service, call, mutate, entriesOf, undo, bolt, order, line } = await ordering();
    const edited = await mutate("purchaseOrders.upsertPurchaseOrder", {
      id: order.id, expectedVersion: order.version, items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 4, unitPrice: 10 }],
    });
    await mutate("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: edited.version, items: [{ orderItemId: line.id, quantityReceived: 4 }] });
    const received = await call("purchaseOrders.getPurchaseOrder", { id: order.id });
    await mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: received.version, paymentStatus: "paid", paidAmount: 40 });

    const entries = await entriesOf(order.id);
    expect(await undo(entries[1])).toMatchObject({ reversed: false, blockers: [{ label: "Received stock", count: 1 }] });
    expect(await undo(entries.at(-1)!)).toEqual({ reversed: true });
    expect(await call("purchaseOrders.getPurchaseOrder", { id: order.id })).toMatchObject({
      status: "received", paymentStatus: "unpaid", total: 40, items: [{ quantityOrdered: 4, quantityReceived: 4 }],
    });
    expect(await stockOf(service, bolt.id)).toBe(4);
  });

  it("leaves the lines to later edits when it changed only a note, though the lines were sent with it", async () => {
    const { call, mutate, entriesOf, undo, bolt, order, line } = await ordering();
    const lines = (quantityOrdered: number) => [{ id: line.id, itemId: bolt.id, quantityOrdered, unitPrice: 10, notes: "Zinc" }];
    const noted = await mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: order.version, notes: "Ring first", items: lines(5) });
    await mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: noted.version, items: lines(8) });

    const [, note] = await entriesOf(order.id);
    expect(await undo(note)).toEqual({ reversed: true });

    const after = await call("purchaseOrders.getPurchaseOrder", { id: order.id });
    expect(after).toMatchObject({ total: 80, items: [{ quantityOrdered: 8, lineTotal: 80 }] });
    expect(after!.notes).toBeUndefined();
  });

  it("can undo a note of a partly received order, though the lines were sent with it", async () => {
    const { call, mutate, entriesOf, undo, bolt, order, line } = await ordering();
    await mutate("purchaseOrders.upsertPurchaseOrder", {
      id: order.id, expectedVersion: order.version, notes: "Ring first", items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 5, unitPrice: 10, notes: "Zinc" }],
    });
    const { version } = (await call("purchaseOrders.getPurchaseOrder", { id: order.id }))!;
    await mutate("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: version, items: [{ orderItemId: line.id, quantityReceived: 2 }] });

    expect(await undo((await entriesOf(order.id))[1])).toEqual({ reversed: true });
    expect(await call("purchaseOrders.getPurchaseOrder", { id: order.id })).toMatchObject({ status: "partial", items: [{ quantityOrdered: 5, quantityReceived: 2 }] });
  });

  it("is refused for its lines and its status while goods are in, though the order was cancelled since", async () => {
    const { service, call, mutate, entriesOf, undo, bolt, order, line } = await ordering();
    const edited = await mutate("purchaseOrders.upsertPurchaseOrder", {
      id: order.id, expectedVersion: order.version, items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 4, unitPrice: 10 }],
    });
    await mutate("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: edited.version, items: [{ orderItemId: line.id, quantityReceived: 3 }] });
    const { version } = (await call("purchaseOrders.getPurchaseOrder", { id: order.id }))!;
    await mutate("purchaseOrders.updatePurchaseOrderStatus", { id: order.id, expectedVersion: version, status: "cancelled" });

    expect(await undo((await entriesOf(order.id))[1])).toMatchObject({ reversed: false, blockers: [{ label: "Received stock", count: 1 }] });
    expect(await call("purchaseOrders.getPurchaseOrder", { id: order.id })).toMatchObject({ status: "cancelled", total: 40, items: [{ quantityOrdered: 4, quantityReceived: 3 }] });
    expect(await stockOf(service, bolt.id)).toBe(3);
  });

  it("is refused when 1.0.4 logged the change without its lines, which would keep the new lines under the old total", async () => {
    const { path, call, mutate, entriesOf, undo, bolt, order, line } = await ordering();
    const edited = await mutate("purchaseOrders.upsertPurchaseOrder", {
      id: order.id, expectedVersion: order.version, items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 7, unitPrice: 10 }],
    });
    await mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: edited.version, shippingCost: 5 });
    const [, edit, shipping] = await entriesOf(order.id);
    (await inspect(path, { writable: true })).run(`UPDATE activity_log SET before = json_remove(before, '$.items'), after = json_remove(after, '$.items') WHERE id = '${edit.id}'`);

    expect(await call("activity.reverseAnalyze", { id: edit.id })).toMatchObject({ canReverse: false, reason: "entity_not_reversible" });
    expect(await undo(edit)).toMatchObject({ reversed: false, reason: "entity_not_reversible" });
    expect(await call("purchaseOrders.getPurchaseOrder", { id: order.id })).toMatchObject({ total: 75, items: [{ quantityOrdered: 7 }] });
    // A change of the charges alone never listed lines, and can be undone.
    expect(await undo(shipping)).toEqual({ reversed: true });
    expect(await call("purchaseOrders.getPurchaseOrder", { id: order.id })).toMatchObject({ total: 70 });
  });

  it("has nothing to undo on a received order's lines: the service refuses to change them, not its header", async () => {
    const { call, mutate, bolt, order, line } = await ordering();
    await mutate("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: order.version, items: [{ orderItemId: line.id, quantityReceived: 5 }] });
    const { version } = await call("purchaseOrders.getPurchaseOrder", { id: order.id });

    for (const change of [{ items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 50, unitPrice: 1 }] }, { shippingCost: 20 }, { discountAmount: 5 }]) {
      await expect(mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: version, ...change })).rejects.toMatchObject({
        status: 409, message: "This record is closed and cannot be edited",
      });
    }
    // The whole order sent back as it is, as an agent does, changes only what differs.
    const { items, shippingCost, discountAmount, currency } = (await call("purchaseOrders.getPurchaseOrder", { id: order.id }))!;
    const whole = {
      shippingCost, discountAmount, currency,
      items: items!.map((item: Record<string, unknown>) =>
        Object.fromEntries(["id", "itemId", "quantityOrdered", "unitPrice", "discountPercent", "taxGroupId", "notes"].map((field) => [field, item[field]]))),
    };
    expect(await mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: version, ...whole, notes: "Two boxes" })).toMatchObject({
      total: 50, notes: "Two boxes", items: [{ quantityOrdered: 5, quantityReceived: 5, notes: "Zinc" }],
    });
  });

  it("keeps the supplier and the items of a partly received order from being deleted", async () => {
    const { call, mutate, supplier, bolt, order, line } = await ordering();
    await mutate("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: order.version, items: [{ orderItemId: line.id, quantityReceived: 2 }] });

    for (const [entityType, id, remove] of [
      ["inventory_supplier", supplier.id, "suppliers.deleteSupplier"],
      ["inventory_item", bolt.id, "inventory.deleteInventoryItem"],
    ] as const) {
      expect(await call("entities.deleteAnalyze", { entityType, id })).toMatchObject({
        manual: [{ label: "Partly received purchase order", count: 1 }], canDelete: false, canCascade: false,
      });
      await expect(mutate(remove, { id, cascade: true })).rejects.toMatchObject({ status: 409 });
    }

    const { version } = await call("purchaseOrders.getPurchaseOrder", { id: order.id });
    await mutate("purchaseOrders.updatePurchaseOrderStatus", { id: order.id, expectedVersion: version, status: "cancelled" });
    expect(await call("entities.deleteAnalyze", { entityType: "inventory_supplier", id: supplier.id })).toMatchObject({ manual: [] });
  });
});

describe("undoing a repair order's note", () => {
  it("leaves the lines to later edits, and is allowed once the order is completed", async () => {
    const { service, call, mutate, entriesOf, undo } = await businessFile();
    const customer = await saveCustomer(service, "Owner");
    const vehicle = await mutate("vehicles.upsertVehicle", { plate: "ABC1234", make: "Fiat", model: "Doblo", ownership: "customer", customerId: customer.publicId });
    const labor = (quantity: number) => [{ lineType: "labor" as const, description: "Brakes", quantity, unitPrice: 40 }];
    const order = await mutate("repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, customerId: customer.publicId, items: labor(1) });
    const noted = await mutate("repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: order.version, vehicleId: vehicle.id, customerId: customer.publicId, notes: "Squeaks", items: labor(1) });
    const longer = await mutate("repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: noted.version, vehicleId: vehicle.id, customerId: customer.publicId, notes: "Squeaks", items: labor(3) });
    await mutate("repairOrders.completeRepairOrder", { id: order.id, expectedVersion: longer.version });

    const [, note, lines] = await entriesOf(order.id);
    expect(await undo(note)).toEqual({ reversed: true });
    expect(await undo(lines)).toMatchObject({ reversed: false, reason: "blocked" });

    const after = await call("repairOrders.getRepairOrder", { id: order.id });
    expect(after).toMatchObject({ status: "completed", notes: null, totalAmount: 120, items: [{ quantity: 3 }] });
  });
});
