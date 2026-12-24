// Goods a customer brings back from a sale: what they are worth, the stock they put back, what is
// paid back, what is refused meanwhile, their undo and their credit note (src/local/sale-returns.ts).
import { describe, expect, it } from "vitest";

import { documentsFile, seedSecondDocument, VAT_24_ON_TOP } from "./document-fixture";
import { addLocation, call, changeSettings, freshBusinessFile, invoiceSource, mutate, refused, saveCustomer, stockOf } from "./helpers";

type Service = Awaited<ReturnType<typeof freshBusinessFile>>["service"];

/** A stock item, a product sold from it at 12, and a customer; `sell` records a sale of `quantity` of it. */
async function shop(item: Record<string, unknown> = {}) {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service);
  const customer = await saveCustomer(service, "Eleni");
  const filter = await mutate(service, "inventory.upsertInventoryItem", { sku: "F-1", name: "Filter", unit: "pcs", costPrice: 5, currentStock: 10, ...item } as never);
  const product = await mutate(service, "catalog.upsertCatalogItem", { customName: "Oil filter", defaultPrice: 12, itemType: "product", manualTemplate: { templateName: "Oil filter" }, inventoryItemId: filter.id } as never);
  const sell = (quantity: number, line: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.upsertCustomerSale", { customerId: customer.publicId, date: "2026-06-01", paymentMethod: "cash", items: [{ catalogItemId: product.id, quantity, ...line }], ...more } as never) as Promise<any>;
  return { ...file, customer, filter, product, sell, stock: () => stockOf(service, filter.id), ...returning(service) };
}

/** Returning goods of a sale, as the window sends it. */
const returning = (service: Service) => ({
  giveBack: (sale: any, quantity: number, line: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date: "2026-06-10", lines: [{ id: sale.items[0].id, quantity, ...line }], ...more } as never) as Promise<any>,
  remove: (sale: any, returnId = sale.returns.at(-1).id) => mutate(service, "customerSales.deleteReturn", { id: sale.id, expectedVersion: sale.version, returnId }) as Promise<any>,
  saleNow: async (id: string) => (await call(service, "customerSales.listCustomerSales")).find((sale: any) => sale.id === id) as any,
  undo: async (entityType: string, action?: string) => {
    const entry = (await call(service, "activity.list")).entries.find((one: any) => one.entityType === entityType && (action ? one.action === action : one.action !== "reverse"));
    return mutate(service, "activity.reverse", { id: entry!.id }) as Promise<any>;
  },
  movements: async () => (await call(service, "inventory.listStockMovements")).map(({ movementType, quantity, referenceType, referenceId }: any) => [movementType, quantity, referenceType, referenceId]),
  person: async (id: string) => (await call(service, "customers.getCustomer", { id })) as any,
});

describe("a return", () => {
  it("puts the goods back and pays back what they were sold for, on its own day, and the sale stays as it was sold", async () => {
    const { customer, sell, giveBack, stock, movements, person } = await shop();
    const sale = await sell(4);
    const back = await giveBack(sale, 1, {}, { refundMethod: "card", notes: " Wrong size " });
    expect(back).toMatchObject({
      amount: 48, returnedAmount: 12, refundedAmount: 12, paidAmount: 36, paymentStatus: "paid", items: [{ quantity: 4, lineTotal: 48 }],
      returns: [{ id: back.returnId, date: "2026-06-10", amount: 12, refundAmount: 12, refundMethod: "card", notes: "Wrong size", creditNote: null, items: [{ saleItemId: sale.items[0].id, quantity: 1, lineTotal: 12, damaged: false }] }],
    });
    expect(await stock()).toBe(7);
    expect((await movements())[0]).toEqual(["return", 1, "customer_sale", sale.id]);
    expect(await person(customer.publicId)).toMatchObject({ totalPurchases: 36, totalVisits: 1 });
    // The rest, some of it not fit to sell: stock history says it came back and was taken out.
    const all = await giveBack(back, 3, { damaged: true });
    expect(all).toMatchObject({ returnedAmount: 48, refundedAmount: 48, paidAmount: 0, paymentStatus: "paid" });
    expect(await stock()).toBe(7);
    expect((await movements()).slice(0, 2)).toEqual([["damaged", -3, "customer_sale", sale.id], ["return", 3, "customer_sale", sale.id]]);
    expect(await refused(giveBack(all, 1))).toMatchObject({ status: 409, message: 'Of "Oil filter", at most 0 can still come back' });
  });

  it("lowers what is still owed first, and only the rest is paid back", async () => {
    const { service, customer, sell, giveBack } = await shop();
    const owes = async () => (await call(service, "receivables.getAging") as any).totals;
    let sale = await sell(5, {}, { paymentStatus: "partial", paidAmount: 20 });
    sale = await giveBack(sale, 2);
    expect(sale).toMatchObject({ amount: 60, returnedAmount: 24, refundedAmount: 0, paidAmount: 20, paymentStatus: "partial", returns: [{ refundAmount: 0, refundMethod: null }] });
    expect(await owes()).toMatchObject([{ outstanding: 16 }]);
    expect(await refused(mutate(service, "customerSales.recordPayment", { id: sale.id, expectedVersion: sale.version, date: "2026-06-11", amount: 17 }))).toMatchObject({ message: "The payment is more than the 16.00 EUR still owed" });
    sale = await giveBack(sale, 2);
    expect(sale).toMatchObject({ returnedAmount: 48, refundedAmount: 8, paidAmount: 12, paymentStatus: "paid" });
    expect(await owes()).toEqual([]);
    expect(customer.publicId).toBeTruthy();
  });

  it("adds up to exactly the line however it comes back in parts, tax included", async () => {
    const { service, sell, giveBack } = await shop();
    await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
    let sale = await sell(3, { unitPrice: 3.35, discountAmount: 0.05 });
    const { netAmount, taxAmount, lineTotal } = sale.items[0];
    for (const _ of [1, 2, 3]) sale = await giveBack(sale, 1);
    const sum = (of: (one: any) => number) => Math.round(sale.returns.reduce((total: number, one: any) => total + of(one), 0) * 100) / 100;
    expect([sum((one) => one.netAmount), sum((one) => one.taxAmount), sum((one) => one.amount)]).toEqual([netAmount, taxAmount, lineTotal]);
    expect(sale).toMatchObject({ returnedAmount: lineTotal, paidAmount: 0 });
  });

  it("is refused before the sale's day, for more than was sold, or for a line of another sale", async () => {
    const { sell, giveBack } = await shop();
    const [sale, other] = [await sell(2), await sell(1)];
    expect(await refused(giveBack(sale, 1, {}, { date: "2026-05-31" }))).toMatchObject({ status: 400, message: "Goods cannot come back before the day they were sold (2026-06-01)" });
    expect(await refused(giveBack(sale, 3))).toMatchObject({ status: 409 });
    expect(await refused(giveBack(sale, 1, { id: other.items[0].id }))).toMatchObject({ status: 404 });
  });

  it("takes its share of a made-in-house product's parts as they were sold, whatever the recipe is now", async () => {
    const { service, filter, sell, giveBack, stock } = await shop();
    const kit = await mutate(service, "catalog.upsertCatalogItem", { customName: "Kit", defaultPrice: 30, itemType: "product", isMadeInHouse: true, manualTemplate: { templateName: "Kit" } } as never);
    const part = await mutate(service, "productComponents.upsertProductComponent", { productId: kit.id, inventoryItemId: filter.id, quantityRequired: 1, wastePercent: 10 } as never) as any;
    let sale = await sell(3, { catalogItemId: kit.id });
    expect(await stock()).toBe(6.7);
    await mutate(service, "productComponents.deleteProductComponent", { productId: kit.id, componentId: part.id } as never);
    for (const left of [7.8, 8.9, 10]) {
      sale = await giveBack(sale, 1);
      expect(await stock()).toBe(left);
    }
  });
});

describe("a sale with goods back", () => {
  it("keeps its items and its return; its note, day and payments can still change", async () => {
    const { service, customer, product, sell, giveBack } = await shop();
    const sale = await giveBack(await sell(4), 1);
    const edit = (more: Record<string, unknown>) =>
      mutate(service, "customerSales.upsertCustomerSale", {
        id: sale.id, expectedVersion: sale.version, customerId: customer.publicId, date: sale.date, paymentMethod: "cash", items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 4, unitPrice: 12 }], ...more,
      } as never) as Promise<any>;
    const locked = { status: 409, message: "Goods of this sale came back, so its items cannot change. Delete the return first" };
    expect(await refused(edit({ items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 5, unitPrice: 12 }] }))).toMatchObject(locked);
    expect(await refused(edit({ items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 4, unitPrice: 11 }] }))).toMatchObject(locked);
    expect(await refused(mutate(service, "customerSales.deleteCustomerSale", { id: sale.id, expectedVersion: sale.version }))).toMatchObject({ status: 409, details: { manual: [{ key: "returns", count: 1 }] } });
    expect(await refused(mutate(service, "customerSales.deletePayment", { id: sale.id, expectedVersion: sale.version, paymentId: sale.payments[0].id }))).toMatchObject({ status: 409, message: "12.00 EUR of this sale was paid back, so its payments cannot come to less. Delete the return first" });
    // Taxes that changed since do not count: the figures the return came from stay.
    await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
    const jane = await saveCustomer(service, "Jane");
    const noted = await edit({ notes: "Called", customerId: jane.publicId });
    expect(noted).toMatchObject({ amount: 48, returnedAmount: 12, paidAmount: 36, paymentStatus: "paid", notes: "Called" });
    expect([(await call(service, "customers.getCustomer", { id: customer.publicId }) as any).totalPurchases, (await call(service, "customers.getCustomer", { id: jane.publicId }) as any).totalPurchases]).toEqual([0, 36]);
    expect(await edit({ expectedVersion: noted.version, customerId: jane.publicId, paymentStatus: "unpaid" }).catch((error) => error)).toMatchObject({ paidAmount: 0, paymentStatus: "unpaid" });
  });

  it("is not undone from under its return", async () => {
    const { service, customer, product, sell, giveBack, undo } = await shop();
    const sale = await sell(4);
    const more = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId: customer.publicId, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 5 }] } as never);
    await giveBack(more, 5);
    for (const action of ["update", "create"]) expect(await undo("customer_sale", action)).toMatchObject({ reversed: false, blockers: expect.arrayContaining([{ label: "Return", count: 1 }]) });
  });
});

describe("a return that goes away", () => {
  it("takes the goods, the money and the totals back to the sale, removed or undone, and an undone removal brings it back", async () => {
    const { customer, sell, giveBack, remove, undo, stock, saleNow, person } = await shop();
    const sale = await giveBack(await sell(4), 2);
    const whole = { amount: 48, returnedAmount: 0, refundedAmount: 0, paidAmount: 48, paymentStatus: "paid", returns: [] };
    const there = async (gone: boolean) => {
      expect(await saleNow(sale.id)).toMatchObject(gone ? whole : { returnedAmount: 24, refundedAmount: 24, paidAmount: 24, paymentStatus: "paid", returns: [{ amount: 24 }] });
      expect([await stock(), (await person(customer.publicId)).totalPurchases]).toEqual(gone ? [6, 48] : [8, 24]);
    };
    expect(await remove(sale)).toMatchObject(whole);
    await there(true);
    expect(await undo("sale_return")).toMatchObject({ reversed: true });
    await there(false);
    await undo("sale_return", "create");
    await there(true);
  });

  it("does not come back once the sale sold something else", async () => {
    const { service, customer, product, sell, giveBack, remove, undo, stock } = await shop();
    const sale = await remove(await giveBack(await sell(4), 3));
    await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId: customer.publicId, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 2 }] } as never);
    expect(await refused(undo("sale_return", "delete"))).toMatchObject({ status: 409, message: "The sale changed since. Record the return again" });
    expect(await stock()).toBe(8);
  });
});

describe("a deleted return whose line sells other goods by now", () => {
  it("does not come back, at the same number and price: its goods are not out with the sale any more", async () => {
    const { service, customer, product, filter, sell, giveBack, remove, undo, stock } = await shop();
    const other = await mutate(service, "inventory.upsertInventoryItem", { sku: "OTHER", name: "Other", currentStock: 5 } as never) as any;
    const save = (sale: any, catalogItemId: string) =>
      mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId: customer.publicId, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId, quantity: 2, unitPrice: sale.items[0].unitPrice }] } as never) as Promise<any>;
    const catalog = (customName: string, more: Record<string, unknown>) => mutate(service, "catalog.upsertCatalogItem", { customName, defaultPrice: 12, itemType: "product", manualTemplate: { templateName: customName }, ...more } as never) as Promise<any>;
    const [swapped, pair, same] = [await catalog("Swapped", { inventoryItemId: other.id }), await catalog("Pair", { itemType: "bundle" }), await catalog("Same", { inventoryItemId: filter.id })];
    // Twice as many of the same item.
    await mutate(service, "productBundles.upsertBundleComponent", { productId: pair.id, childProductId: product.id, quantityRequired: 2 } as never);
    let sale = await remove(await giveBack(await sell(2), 2));
    for (const { id } of [swapped, pair]) {
      sale = await save(sale, id);
      const before = await stock();
      expect(await refused(undo("sale_return", "delete"))).toMatchObject({ status: 409, message: "The sale changed since. Record the return again" });
      expect(await stock()).toBe(before);
    }
    // Sold under another name, they are the same goods.
    await save(sale, same.id);
    expect(await undo("sale_return", "delete")).toMatchObject({ reversed: true });
    expect(await stock()).toBe(10);
  });
});

describe("serials and lots that come back", () => {
  it("are the ones named, are sold again with the sale, and are out of the register when damaged", async () => {
    const { service, filter, sell, giveBack, remove } = await shop({ trackingMode: "serial", currentStock: 0, warrantyMonths: 12 });
    await mutate(service, "inventory.createStockMovement", { itemId: filter.id, movementType: "in", quantity: 3, serials: ["A1", "A2", "A3"] });
    const register = async () => Object.fromEntries((await call(service, "tracking.listSerials", { itemId: filter.id }) as any[]).map((one) => [one.serialNumber, one.status]));
    let sale = await sell(3);
    expect(await refused(giveBack(sale, 1))).toMatchObject({ status: 400, message: 'Name the 1 serial numbers of "Filter" that came back, out of A1, A2, A3' });
    expect(await refused(giveBack(sale, 1, { serials: ["B9"] }))).toMatchObject({ status: 400 });
    sale = await giveBack(sale, 1, { serials: ["A2"] });
    expect(await register()).toEqual({ A1: "sold", A2: "in_stock", A3: "sold" });
    expect(sale.returns[0].items[0].serials).toEqual(["A2"]);
    // With no choice left, they need no naming.
    sale = await giveBack(sale, 2, { damaged: true });
    expect(await register()).toEqual({ A1: "removed", A2: "in_stock", A3: "removed" });
    sale = await remove(sale);
    await remove(sale);
    expect(await register()).toEqual({ A1: "sold", A2: "sold", A3: "sold" });
    const warranty = (await call(service, "tracking.listSerials", { itemId: filter.id }) as any[]).map((one) => one.warrantyUntil);
    expect(warranty).toEqual(["2027-06-01", "2027-06-01", "2027-06-01"]);
  });

  it("go back to the lot they left, which did not receive more for it", async () => {
    const { service, filter, sell, giveBack } = await shop({ trackingMode: "lot", currentStock: 0 });
    await mutate(service, "inventory.createStockMovement", { itemId: filter.id, movementType: "in", quantity: 10, lots: [{ lotNumber: "L1", quantity: 4 }, { lotNumber: "L2", quantity: 6 }] });
    const register = async () => (await call(service, "tracking.listLots", { itemId: filter.id }) as any[]).map((one) => [one.lotNumber, one.quantityReceived, one.quantityRemaining]).sort();
    let sale = await sell(6);
    expect(await register()).toEqual([["L2", 6, 4]]);
    expect(await refused(giveBack(sale, 3))).toMatchObject({ status: 400, message: 'Say how much of the 3 of "Filter" came back from each lot, out of L1 (4), L2 (2)' });
    expect(await refused(giveBack(sale, 3, { lots: [{ lotNumber: "L2", quantity: 3 }] }))).toMatchObject({ status: 400 });
    sale = await giveBack(sale, 3, { lots: [{ lotNumber: "L1", quantity: 2 }, { lotNumber: "L2", quantity: 1 }] });
    expect(await register()).toEqual([["L1", 4, 2], ["L2", 6, 5]]);
    await giveBack(sale, 3);
    expect(await register()).toEqual([["L1", 4, 4], ["L2", 6, 6]]);
  });

  it("do not come back a second time when a deleted return is undone after another brought them back", async () => {
    const lots = (quantity: number) => ({ lots: [{ lotNumber: "L1", quantity }] });
    const ofLots = await shop({ trackingMode: "lot", currentStock: 0 });
    await mutate(ofLots.service, "inventory.createStockMovement", { itemId: ofLots.filter.id, movementType: "in", quantity: 10, lots: [{ lotNumber: "L1", quantity: 4 }, { lotNumber: "L2", quantity: 6 }] });
    await ofLots.giveBack(await ofLots.remove(await ofLots.giveBack(await ofLots.sell(8), 3, lots(3))), 3, lots(3));
    const fits = { status: 409, message: "The sale changed since. Record the return again" };
    expect(await refused(ofLots.undo("sale_return", "delete"))).toMatchObject(fits);

    const ofSerials = await shop({ trackingMode: "serial", currentStock: 0 });
    await mutate(ofSerials.service, "inventory.createStockMovement", { itemId: ofSerials.filter.id, movementType: "in", quantity: 3, serials: ["A", "B", "C"] });
    const sale = await ofSerials.giveBack(await ofSerials.remove(await ofSerials.giveBack(await ofSerials.sell(3), 1, { serials: ["A"] })), 1, { serials: ["A"] });
    // Sold on, A is out again, but not with this sale.
    await ofSerials.sell(1);
    expect(sale.returns).toHaveLength(1);
    expect(await refused(ofSerials.undo("sale_return", "delete"))).toMatchObject(fits);
  });
});

describe("units of more than one item in a line", () => {
  it("are told apart by the lots each item left from, and by the item where two share a lot number", async () => {
    const { service, filter, sell, giveBack } = await shop({ trackingMode: "lot", currentStock: 0 });
    const receive = (itemId: string, lots: Array<{ lotNumber: string; quantity: number }>) =>
      mutate(service, "inventory.createStockMovement", { itemId, movementType: "in", quantity: lots.reduce((n, lot) => n + lot.quantity, 0), lots });
    await receive(filter.id, [{ lotNumber: "F1", quantity: 2 }, { lotNumber: "L1", quantity: 6 }]);
    const milk = await mutate(service, "inventory.upsertInventoryItem", { sku: "M-1", name: "Milk", unit: "pcs", currentStock: 0, trackingMode: "lot" } as never);
    await receive(milk.id, [{ lotNumber: "L1", quantity: 3 }, { lotNumber: "M2", quantity: 9 }]);
    const cake = await mutate(service, "catalog.upsertCatalogItem", { customName: "Cake", defaultPrice: 10, itemType: "product", isMadeInHouse: true, manualTemplate: { templateName: "Cake" } } as never);
    for (const [inventoryItemId, quantityRequired] of [[filter.id, 1], [milk.id, 2]] as const) await mutate(service, "productComponents.upsertProductComponent", { productId: cake.id, inventoryItemId, quantityRequired } as never);
    let sale = await sell(4, { catalogItemId: cake.id });
    const left = async (itemId: string) => (await call(service, "tracking.listLots", { itemId }) as any[]).map((one) => [one.lotNumber, one.quantityRemaining]).sort();
    expect([await left(filter.id), await left(milk.id)]).toEqual([[["L1", 4]], [["M2", 4]]]);
    // One cake: a filter of F1, and two of milk, one from each of its lots, one of which is numbered as a filter's.
    expect(await refused(giveBack(sale, 1, { lots: [{ lotNumber: "F1", quantity: 1 }] }))).toMatchObject({ message: 'Say how much of the 2 of "Milk" came back from each lot, out of L1 (3), M2 (5)' });
    expect(await refused(giveBack(sale, 1, { lots: [{ lotNumber: "F1", quantity: 1 }, { lotNumber: "M2", quantity: 2 }, { lotNumber: "X9", quantity: 1 }] }))).toMatchObject({ message: "Lot X9 did not leave with this line" });
    sale = await giveBack(sale, 1, { items: [{ itemId: filter.id, lots: [{ lotNumber: "F1", quantity: 1 }] }, { itemId: milk.id, lots: [{ lotNumber: "L1", quantity: 1 }, { lotNumber: "M2", quantity: 1 }] }] });
    expect([await left(filter.id), await left(milk.id)]).toEqual([[["F1", 1], ["L1", 4]], [["L1", 1], ["M2", 5]]]);
    await giveBack(sale, 3);
    expect([await left(filter.id), await left(milk.id)]).toEqual([[["F1", 2], ["L1", 6]], [["L1", 3], ["M2", 9]]]);
  });

  it("are told apart by their item where two of a set share a serial number", async () => {
    const { service, filter, sell, giveBack } = await shop({ trackingMode: "serial", currentStock: 0 });
    const cap = await mutate(service, "inventory.upsertInventoryItem", { sku: "C-1", name: "Cap", unit: "pcs", currentStock: 0, trackingMode: "serial" } as never);
    for (const [itemId, serials] of [[filter.id, ["1", "2"]], [cap.id, ["1", "3"]]] as const) await mutate(service, "inventory.createStockMovement", { itemId, movementType: "in", quantity: 2, serials: [...serials] });
    const set = await mutate(service, "catalog.upsertCatalogItem", { customName: "Set", defaultPrice: 10, itemType: "product", isMadeInHouse: true, manualTemplate: { templateName: "Set" } } as never);
    for (const inventoryItemId of [filter.id, cap.id]) await mutate(service, "productComponents.upsertProductComponent", { productId: set.id, inventoryItemId, quantityRequired: 1 } as never);
    const sale = await sell(2, { catalogItemId: set.id });
    expect(await refused(giveBack(sale, 1, { serials: ["1"] }))).toMatchObject({ status: 400, message: "Serial 1 is of two items of this line: say which came back in items" });
    await giveBack(sale, 1, { items: [{ itemId: filter.id, serials: ["1"] }, { itemId: cap.id, serials: ["3"] }] });
    const inStock = async (itemId: string) => (await call(service, "tracking.listSerials", { itemId }) as any[]).filter((one) => one.status === "in_stock").map((one) => one.serialNumber);
    expect([await inStock(filter.id), await inStock(cap.id)]).toEqual([["1"], ["3"]]);
  });

  it("are typed where the goods were sold before their item was tracked", async () => {
    const { service, filter, sell, giveBack } = await shop({ currentStock: 2 });
    const sale = await sell(2);
    const item = (await call(service, "inventory.getInventoryItem", { id: filter.id }))!;
    await mutate(service, "inventory.upsertInventoryItem", { id: filter.id, expectedVersion: item.version, sku: "F-1", name: "Filter", unit: "pcs", costPrice: 5, currentStock: 0, trackingMode: "serial" } as never);
    expect(await call(service, "customerSales.getReturnOptions", { id: sale.id })).toMatchObject({ lines: [{ stock: [{ trackingMode: "serial", known: false, serials: [] }] }] });
    expect(await refused(giveBack(sale, 1))).toMatchObject({ status: 400 });
    await giveBack(sale, 1, { serials: ["NEW-1"] });
    expect((await call(service, "tracking.listSerials", { itemId: filter.id }) as any[]).map((one) => [one.serialNumber, one.status])).toEqual([["NEW-1", "in_stock"]]);
  });
});

describe("the days and the stock around a return", () => {
  it("keep the sale before its return, edited or undone, and a serial's warranty on the sale's day", async () => {
    const { service, filter, customer, product, sell, giveBack, remove, undo, saleNow } = await shop({ trackingMode: "serial", currentStock: 0, warrantyMonths: 12 });
    await mutate(service, "inventory.createStockMovement", { itemId: filter.id, movementType: "in", quantity: 2, serials: ["A1", "A2"] });
    const redate = (sale: any, date: string) =>
      mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId: customer.publicId, date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 2 }] } as never) as Promise<any>;
    const warranty = async () => (await call(service, "tracking.listSerials", { itemId: filter.id }) as any[]).map((one) => one.warrantyUntil);
    let sale = await redate(await sell(2, {}, { date: "2026-06-20" }), "2026-06-01");
    expect(await warranty()).toEqual(["2027-06-20", "2027-06-20"]);
    sale = await giveBack(sale, 1, { serials: ["A1"] });
    const late = { status: 409, message: "Goods of this sale came back on 2026-06-10, so it cannot be dated later" };
    expect(await refused(redate(sale, "2026-07-01"))).toMatchObject(late);
    expect(await refused(undo("customer_sale", "update"))).toMatchObject(late);
    await remove(sale);
    expect(await warranty()).toEqual(["2027-06-01", "2027-06-20"]);
    expect((await saleNow(sale.id)).date).toBe("2026-06-01");
  });

  it("take damaged goods back even while the item's stock is below zero, and lock the sale for free goods too", async () => {
    const { service, filter, customer, sell, giveBack, remove, stock } = await shop({ currentStock: 1, allowNegativeStock: true });
    const sale = await sell(3, { unitPrice: 12, discountAmount: 0 });
    const item = (await call(service, "inventory.getInventoryItem", { id: filter.id }))!;
    await mutate(service, "inventory.upsertInventoryItem", { id: filter.id, expectedVersion: item.version, sku: "F-1", name: "Filter", unit: "pcs", costPrice: 5, currentStock: -2, allowNegativeStock: false } as never);
    const back = await giveBack(sale, 1, { damaged: true });
    expect(await stock()).toBe(-2);
    await remove(back);
    expect(await stock()).toBe(-2);

    // Free goods that came back lock the sale as any others do.
    const gift = await mutate(service, "catalog.upsertCatalogItem", { customName: "Gift", defaultPrice: 0, itemType: "service", manualTemplate: { templateName: "Gift" } } as never);
    const wash = await mutate(service, "catalog.upsertCatalogItem", { customName: "Wash", defaultPrice: 5, itemType: "service", manualTemplate: { templateName: "Wash" } } as never);
    const items = (quantity: number) => [{ catalogItemId: gift.id, quantity: 1, unitPrice: 0 }, { catalogItemId: wash.id, quantity, unitPrice: 5 }];
    const both = await mutate(service, "customerSales.upsertCustomerSale", { customerId: customer.publicId, date: "2026-06-01", paymentMethod: "cash", items: items(1) } as never) as any;
    const free = await giveBack(both, 1);
    expect(free).toMatchObject({ returnedAmount: 0, returns: [{ amount: 0, refundAmount: 0 }] });
    expect(await refused(mutate(service, "customerSales.upsertCustomerSale", { id: free.id, expectedVersion: free.version, customerId: customer.publicId, date: "2026-06-01", paymentMethod: "cash", items: items(2).map((item, index) => ({ ...item, id: both.items[index].id })) } as never))).toMatchObject({ status: 409 });
  });
});

describe("where returns count", () => {
  it("on their own day, below zero where more came back than was sold: the tax tab, the register closure and reports", async () => {
    const { service, product, sell, giveBack } = await shop();
    const today = (await call(service, "pageData.getReportsPageData") as any).vat.year;
    const [sold, came] = [`${today}-02-10`, `${today}-05-20`];
    const sale = await giveBack(await sell(4, {}, { date: sold }), 1, {}, { date: came });
    const page = (await call(service, "pageData.getReportsPageData")) as any;
    expect(page.metrics).toMatchObject({ revenue: [{ amount: 36 }], totalTransactions: 1 });
    expect(page.vat.quarters.map((q: any) => [q.lines, q.gross.map((one: any) => one.amount), q.days])).toEqual([
      [1, [48], [{ date: sold, currency: "EUR", total: 48 }]], [0, [-12], [{ date: came, currency: "EUR", total: -12 }]], [0, [], []], [0, [], []],
    ]);
    const closures = async () => (await call(service, "registerClosures.listRegisterClosures")) as any;
    expect((await closures()).suggestions).toEqual([{ date: came, cashSales: -12, cardSales: 0, totalSales: -12 }, { date: sold, cashSales: 48, cardSales: 0, totalSales: 48 }]);
    await mutate(service, "registerClosures.upsertRegisterClosure", { date: came, openingCash: 100, cashSales: -12, cardSales: 0, totalSales: -12, closingCash: 88 } as never);
    expect((await closures()).items[0]).toMatchObject({ totalSales: -12, expectedCashSales: -12, warnings: [] });

    const report = async (source: string, field: string, agg = "sum", groupBy = "month") =>
      ((await call(service, "reports.getReportData", { source, metric: { field, agg }, groupBy, chartType: "table" } as never)) as any).rows.map((row: any) => [row.label ?? row.key, row.value]);
    // A report of what was sold has no empty month for a return.
    expect(await report("customer_sales", "amount")).toEqual([[`${today}-02`, 48]]);
    expect(await report("customer_sales", "__count", "count")).toEqual([[`${today}-02`, 1]]);
    expect(await report("customer_sales", "returned")).toEqual([[`${today}-05`, 12]]);
    expect(await report("customer_sales", "kept")).toEqual([[`${today}-02`, 48], [`${today}-05`, -12]]);
    expect(await report("customer_sales", "__count", "count", "payment_method")).toEqual([["Cash", 1]]);
    expect(await report("customer_sales", "amount", "avg", "payment_method")).toEqual([["Cash", 48]]);
    expect(await report("sold_items", "quantity", "sum", "item")).toEqual([["Oil filter", 4]]);
    expect(await report("sold_items", "kept_quantity", "sum", "item")).toEqual([["Oil filter", 3]]);
    expect(await report("sold_items", "kept_net", "sum", "customer")).toEqual([["Eleni", 36]]);
    expect([sale.id, product.id].every(Boolean)).toBe(true);
  });

  it("in the accountant's journal by their credit note, or on their own for a sale whose document was issued outside kleaf", async () => {
    const { service, sell, giveBack } = await shop();
    const journal = async () => ((await call(service, "accountant.getExport", { from: "2026-06-05", to: "2026-06-30" })) as any).salesRows.map((row: any) => [row.issueDate, row.kind, row.grossAmount]);
    const sale = await giveBack(await sell(4), 1);
    expect(await journal()).toEqual([]);
    await mutate(service, "fiscalDocuments.upsertFiscalDocument", { saleId: sale.id, channel: "fiscal_device", documentNumber: "77", authorityMark: "M-77" } as never);
    expect(await journal()).toEqual([["2026-06-10", "sale_return", -12]]);
  });
});

describe("the credit note of a return", () => {
  it("credits only what came back, once, and keeps the return until it is cancelled", async () => {
    const { service, business, consulting } = await documentsFile();
    await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
    const { giveBack, remove, undo } = returning(service);
    const sold = (await mutate(service, "customerSales.upsertCustomerSale", { customerId: business.publicId, date: "2026-06-01", paymentMethod: "card", items: [{ catalogItemId: consulting.id, quantity: 3, unitPrice: 100, discountAmount: 30 }] } as never)) as any;
    const invoice = (await mutate(service, "invoices.createCustomerSaleInvoice", { id: sold.id } as never)) as any;
    const sale = await giveBack(sold, 1);
    expect(await call(service, "customerSales.getReturnOptions", { id: sale.id })).toMatchObject({ document: { id: invoice.id, kind: "invoice" }, lines: [{ quantity: 3, returned: [{ quantity: 1 }], stock: [] }] });
    const note = (await mutate(service, "invoices.createCreditNote", { id: invoice.id, returnId: sale.returnId } as never)) as any;
    expect(note).toMatchObject({
      documentKind: "credit_note", sourceType: "sale_return", sourceId: sale.returnId, relatedInvoiceId: invoice.id, issueDate: "2026-06-10",
      lineItems: [{ quantity: 1, unitPrice: 100, discountAmount: 10, netAmount: 90, vatAmount: 21.6, grossAmount: 111.6 }], totals: { netAmount: 90, vatAmount: 21.6, grossAmount: 111.6 },
    });
    expect(await mutate(service, "invoices.createCreditNote", { id: invoice.id, returnId: sale.returnId } as never)).toMatchObject({ id: note.id });
    expect(await refused(mutate(service, "invoices.createCreditNote", { id: invoice.id } as never))).toMatchObject({ status: 409 });
    expect(await refused(remove(sale))).toMatchObject({ status: 409, details: { manual: [{ key: "credit_note", count: 1 }] } });
    expect(await undo("sale_return")).toMatchObject({ reversed: false, blockers: [{ label: "Credit note", count: 1 }] });
    // Cancelled, it keeps its number and another can be issued.
    await undo("invoice");
    const again = (await mutate(service, "invoices.createCreditNote", { id: invoice.id, returnId: sale.returnId } as never)) as any;
    expect(again.id).not.toBe(note.id);
    await undo("invoice");
    expect(await remove(sale)).toMatchObject({ returns: [] });
  });

  it("words a rental's own line as its invoice does, for the days given back", async () => {
    const { service, individual } = await documentsFile();
    const { giveBack } = returning(service);
    const vehicle = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "VW", model: "Golf" });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: vehicle.id, customerId: individual.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-05", dailyRate: 50 } as never);
    const invoice = await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05" });
    const [sale] = (await call(service, "customerSales.listCustomerSales")) as any[];
    const back = await giveBack(sale, 0.5);
    const note = (await mutate(service, "invoices.createCreditNote", { id: invoice.publicId, returnId: back.returnId } as never)) as any;
    const [line] = invoice.lineItems;
    expect(note.lineItems).toMatchObject([{ description: line.description, unit: line.unit, unitPrice: line.unitPrice, quantity: line.quantity / 2, grossAmount: line.grossAmount / 2 }]);
  });

  it("credits one of two live invoices of a sale (a file from 1.0.4) by itself, and none that was cancelled", async () => {
    const { service, path, individual } = await documentsFile();
    const vehicle = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "VW", model: "Golf" });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: vehicle.id, customerId: individual.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-05", dailyRate: 50 } as never);
    const first = await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05" });
    const [sale] = (await call(service, "customerSales.listCustomerSales")) as any[];
    const second = await seedSecondDocument(path, first.id, "RCT-00099");
    await mutate(service, "invoices.createCreditNote", { id: second.id } as never);
    expect(await call(service, "customerSales.getReturnOptions", { id: sale.id })).toMatchObject({ document: { id: first.publicId } });
    // A draft credit note is not issued for an invoice cancelled since.
    const draft = (await mutate(service, "invoices.createCreditNote", { id: first.publicId, draft: true } as never)) as any;
    const issued = (await call(service, "activity.list")).entries.find((one: any) => one.entityType === "invoice" && one.entityId === first.publicId && one.action === "create")!;
    await mutate(service, "activity.reverse", { id: issued.id });
    expect(await refused(mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: draft.version }))).toMatchObject({ status: 409, message: "Cancelled documents cannot be credited" });
  });

  it("never credits more than was invoiced: beside a whole credit, for a deleted return, or on the document issued after a cancellation", async () => {
    const { service, business, consulting } = await documentsFile();
    const { giveBack, remove, undo } = returning(service);
    const sold = (await mutate(service, "customerSales.upsertCustomerSale", { customerId: business.publicId, date: "2026-06-01", paymentMethod: "card", items: [{ catalogItemId: consulting.id, quantity: 4, unitPrice: 10 }] } as never)) as any;
    const issue = () => mutate(service, "invoices.createCustomerSaleInvoice", { id: sold.id, issueDate: "2026-06-20" } as never) as Promise<any>;
    const credit = (id: string, returnId?: string) => mutate(service, "invoices.createCreditNote", { id, ...(returnId ? { returnId } : {}) } as never) as Promise<any>;
    const invoice = await issue();
    const whole = await credit(invoice.id);
    await mutate(service, "invoices.deleteInvoice", { id: whole.id });
    const sale = await giveBack(sold, 1);
    const part = await credit(invoice.id, sale.returnId);
    // Dated on the invoice it credits when the goods came back before that was issued.
    expect(part.issueDate).toBe("2026-06-20");
    const removal = (await call(service, "activity.list")).entries.find((one: any) => one.entityType === "invoice" && one.action === "delete")!;
    expect(await refused(mutate(service, "activity.reverse", { id: removal.id }))).toMatchObject({ status: 409, message: "Items of this document were returned and credited. Credit the rest by recording what else comes back" });

    // Cancelled and issued again: the return's credit note still counts against the sale.
    const issued = (await call(service, "activity.list")).entries.find((one: any) => one.entityType === "invoice" && one.entityId === invoice.id && one.action === "create")!;
    expect(await mutate(service, "activity.reverse", { id: issued.id })).toMatchObject({ reversed: true });
    const second = await issue();
    expect(second.id).not.toBe(invoice.id);
    expect(await refused(credit(second.id))).toMatchObject({ status: 409 });

    await mutate(service, "invoices.deleteInvoice", { id: part.id });
    await remove(sale);
    expect(await refused(undo("invoice", "delete"))).toMatchObject({ status: 409, message: "The return this credit note is for was deleted" });
  });
});
