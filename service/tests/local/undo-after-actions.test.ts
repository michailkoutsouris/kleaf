// Undoing an older History entry of a record a dedicated action has moved on
// since: a draft issued, a quote accepted, an order received. What that action
// did (a number taken, a sale made, stock moved) is never rewritten from under it.
import { describe, expect, it } from "vitest";

import { addLocation, clientOf, freshBusinessFile, saveCustomer, stockOf } from "./helpers";

type Entry = { id: string; action: string; entityType: string; entityId: string; summary?: string };

async function businessFile() {
  const { service } = await freshBusinessFile();
  const { call, mutate } = clientOf(service);
  await addLocation(service, "Shop");
  await mutate("businessProfile.saveBusinessProfile", { companyName: "Shop Ltd", address: "Ermou 1", city: "Athens", postalCode: "10563", taxId: "094014201" });
  /** One record's History entries, oldest first. */
  const entriesOf = async (entityId: string) =>
    ((await call("activity.list")).entries as Entry[]).filter((entry) => entry.entityId === entityId).reverse();
  const undo = (entry: Entry) => mutate("activity.reverse", { id: entry.id });
  return { service, call, mutate, entriesOf, undo };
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

  it("has nothing to undo on a received order's lines: the service refuses to change them, not its header", async () => {
    const { call, mutate, bolt, order, line } = await ordering();
    await mutate("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: order.version, items: [{ orderItemId: line.id, quantityReceived: 5 }] });
    const { version } = await call("purchaseOrders.getPurchaseOrder", { id: order.id });

    for (const change of [{ items: [{ id: line.id, itemId: bolt.id, quantityOrdered: 50, unitPrice: 1 }] }, { shippingCost: 20 }, { discountAmount: 5 }]) {
      await expect(mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: version, ...change })).rejects.toMatchObject({
        status: 409, message: "This record is closed and cannot be edited",
      });
    }
    expect(await mutate("purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: version, notes: "Two boxes" })).toMatchObject({ total: 50, notes: "Two boxes" });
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
