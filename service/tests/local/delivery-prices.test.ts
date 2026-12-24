// What a delivery really cost, and what each supplier charges: kept as goods come in.
import { describe, expect, it } from "vitest";

import { addLocation, call, changeSettings, freshBusinessFile, inspect, mutate } from "./helpers";

async function shop() {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service);
  const [aegean, ionian] = [await mutate(service, "suppliers.upsertSupplier", { name: "Aegean Parts" }), await mutate(service, "suppliers.upsertSupplier", { name: "Ionian Parts" })];
  const filter = await mutate(service, "inventory.upsertInventoryItem", { sku: "F-1", name: "Filter", unit: "pcs", costPrice: 7, currentStock: 0, minimumStock: 5, primarySupplierId: aegean.id });
  /** Orders and receives `quantity` filters from a supplier. */
  const deliver = async (supplierId: string, quantity: number, line: Record<string, unknown>, order: Record<string, unknown> = {}) => {
    const placed = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId, status: "ordered", items: [{ itemId: filter.id, quantityOrdered: quantity, ...line }], ...order } as never);
    await mutate(service, "purchaseOrders.receivePurchaseOrder", { id: placed.id, expectedVersion: placed.version, items: [{ orderItemId: placed.items![0]!.id, quantityReceived: quantity }] });
    return placed;
  };
  const prices = async (supplierId: string) => call(service, "inventory.listSupplierPrices", { supplierId });
  const movements = async () => (await call(service, "inventory.listStockMovements", { itemId: filter.id })).map(({ quantity, unitCost, costBasis }: any) => ({ quantity, unitCost, costBasis }));
  return { ...file, aegean, ionian, filter, deliver, prices, movements };
}

describe("a delivery", () => {
  it("keeps what it cost, whichever supplier it came from, and leaves the item's typed cost alone", async () => {
    const { service, filter, aegean, ionian, deliver, movements } = await shop();
    await deliver(aegean.id, 10, { unitPrice: 5 });
    await deliver(ionian.id, 10, { unitPrice: 8, discountPercent: 25 });
    expect(await movements()).toEqual([{ quantity: 10, unitCost: 6, costBasis: "net" }, { quantity: 10, unitCost: 5, costBasis: "net" }]);
    expect((await call(service, "inventory.getInventoryItem", { id: filter.id }))!.costPrice).toBe(7);
  });

  it("costs what its line comes to without tax, and what the item is said to cost when the order is in another currency", async () => {
    const { service, path, aegean, deliver, movements } = await shop();
    await changeSettings(service, "settings.updateCountrySettings", {
      pricesIncludeTax: true,
      taxCodes: [{ id: "vat-25", label: { en: "VAT 25%" }, rate: 25, kind: "standard", note: {}, applyOnTop: false }],
      taxGroups: [{ id: "vat-25", label: { en: "VAT 25%" }, codes: ["vat-25"] }],
      defaultTaxGroup: "vat-25",
    });
    await deliver(aegean.id, 4, { unitPrice: 10 });
    await deliver(aegean.id, 4, { unitPrice: 10 }, { currency: "USD" });
    expect(await movements()).toEqual([{ quantity: 4, unitCost: 7, costBasis: undefined }, { quantity: 4, unitCost: 8, costBasis: "net" }]);
    expect((await inspect(path)).all("SELECT DISTINCT cost_basis FROM inventory_stock_movements ORDER BY cost_basis")).toEqual([{ cost_basis: null }, { cost_basis: "net" }]);
  });

  it("takes its share of the order's own discount, to parts of a cent, and tells free goods from a price nobody gave", async () => {
    const { aegean, deliver, movements } = await shop();
    await deliver(aegean.id, 10, { unitPrice: 10 }, { discountAmount: 20, shippingCost: 5 });
    await deliver(aegean.id, 10_000, { unitPrice: 0.01, discountPercent: 25 });
    await deliver(aegean.id, 2, { unitPrice: 5, discountPercent: 100 });
    await deliver(aegean.id, 1, { unitPrice: 0 });
    expect(await movements()).toEqual([
      { quantity: 1, unitCost: 7, costBasis: undefined }, { quantity: 2, unitCost: 0, costBasis: "net" }, { quantity: 10_000, unitCost: 0.0075, costBasis: "net" }, { quantity: 10, unitCost: 8, costBasis: "net" },
    ]);
  });

  it("follows a correction of its order while the rest is still to come, and so does the supplier's price", async () => {
    const { service, filter, aegean, prices, movements } = await shop();
    const placed = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: aegean.id, status: "ordered", items: [{ itemId: filter.id, quantityOrdered: 10, unitPrice: 5 }] } as never);
    const line = placed.items![0]!;
    const part = await mutate(service, "purchaseOrders.receivePurchaseOrder", { id: placed.id, expectedVersion: placed.version, items: [{ orderItemId: line.id, quantityReceived: 4 }] });
    // The bill says 6, and that nothing more is coming.
    const { version } = (await call(service, "purchaseOrders.getPurchaseOrder", { id: part.id ?? placed.id }))!;
    await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: placed.id, expectedVersion: version, items: [{ id: line.id, itemId: filter.id, quantityOrdered: 4, unitPrice: 6 }] } as never);
    expect(await movements()).toEqual([{ quantity: 4, unitCost: 6, costBasis: "net" }]);
    expect(await prices(aegean.id)).toEqual([{ itemId: filter.id, costPrice: 6 }]);
  });
});

describe("a supplier's price", () => {
  it("is after the line's discount, and is what a line sent without a price costs", async () => {
    const { service, filter, aegean, ionian, deliver, prices } = await shop();
    const priceOf = async (supplierId: string, order: Record<string, unknown> = {}) =>
      (await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId, items: [{ itemId: filter.id, quantityOrdered: 1 }], ...order } as never)).items![0]!.unitPrice;
    expect(await priceOf(ionian.id)).toBe(7);
    await deliver(ionian.id, 1, { unitPrice: 8, discountPercent: 25 });
    await deliver(ionian.id, 1, { unitPrice: 9, discountPercent: 100 });
    expect(await prices(ionian.id)).toEqual([{ itemId: filter.id, costPrice: 6 }]);
    expect([await priceOf(ionian.id), await priceOf(aegean.id), await priceOf(ionian.id, { currency: "USD" })]).toEqual([6, 7, 0]);
  });

  it("keeps the item's preferred supplier preferred, renews the first of two links, and goes along to another location", async () => {
    const { service, filter, aegean, ionian, deliver, prices } = await shop();
    const links = async (id: string) => (await call(service, "inventory.getInventoryItem", { id }))!.suppliers!.map((link: any) => [link.supplierId, link.costPrice, link.isPrimary]);
    await deliver(ionian.id, 1, { unitPrice: 6 });
    await deliver(aegean.id, 4, { unitPrice: 5 });
    expect((await links(filter.id)).sort()).toEqual([[aegean.id, 5, true], [ionian.id, 6, false]].sort());

    const item = (await call(service, "inventory.getInventoryItem", { id: filter.id }))!;
    const warehouse = await addLocation(service, "Warehouse", "warehouse");
    const { destinationItemId } = await mutate(service, "inventory.transferStock", { itemId: filter.id, toLocationId: warehouse.id, quantity: 2, expectedVersion: item.version });
    expect((await links(destinationItemId)).sort()).toEqual([[aegean.id, 5, true], [ionian.id, 6, false]].sort());

    const box = await mutate(service, "inventory.upsertInventoryItem", { sku: "B-1", name: "Bulb", unit: "pcs", costPrice: 4, currentStock: 0, primarySupplierId: aegean.id, suppliers: [{ supplierId: aegean.id, costPrice: 4, isPrimary: true }, { supplierId: aegean.id, supplierSku: "BOX", costPrice: 40 }] } as never);
    await deliver(aegean.id, 1, { itemId: box.id, unitPrice: 4.5 });
    expect(await links(box.id)).toEqual([[aegean.id, 4.5, true], [aegean.id, 40, false]]);
    expect(await prices(aegean.id)).toContainEqual({ itemId: box.id, costPrice: 4.5 });
  });

  it("is that of their latest delivery, theirs alone, and is what the next order to them starts from", async () => {
    const { service, filter, aegean, ionian, deliver, prices } = await shop();
    await deliver(aegean.id, 2, { unitPrice: 5 });
    await deliver(ionian.id, 1, { unitPrice: 6 });
    expect(await prices(aegean.id)).toEqual([{ itemId: filter.id, costPrice: 5 }]);
    await deliver(aegean.id, 1, { unitPrice: 5.5 });
    expect(await prices(aegean.id)).toEqual([{ itemId: filter.id, costPrice: 5.5 }]);
    expect(await prices(ionian.id)).toEqual([{ itemId: filter.id, costPrice: 6 }]);
    // Another currency, or goods sent free, say nothing of the price.
    await deliver(aegean.id, 1, { unitPrice: 9 }, { currency: "USD" });
    await deliver(aegean.id, 1, { unitPrice: 0 });
    expect(await prices(aegean.id)).toEqual([{ itemId: filter.id, costPrice: 5.5 }]);

    const item = (await call(service, "inventory.getInventoryItem", { id: filter.id }))!;
    expect(item.suppliers!.map((link: any) => [link.supplierId, link.costPrice]).sort()).toEqual([[aegean.id, 5.5], [ionian.id, 6]].sort());
    await mutate(service, "inventory.createStockMovement", { itemId: filter.id, movementType: "out", quantity: 4, expectedVersion: item.version });
    const { createdOrders } = await mutate(service, "purchaseOrders.createReplenishmentDraft", {});
    expect((await call(service, "purchaseOrders.getPurchaseOrder", { id: createdOrders[0]!.purchaseOrderId }))!.items![0]).toMatchObject({ unitPrice: 5.5 });
  });
});
