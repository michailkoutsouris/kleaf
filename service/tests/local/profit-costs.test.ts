// What a sale's goods are said to have cost after everything that can happen to them: undone in
// History, brought back, corrected, deleted, or bought before the business said how it types costs.
import { describe, expect, it } from "vitest";

import { VAT_24_ON_TOP } from "./document-fixture";
import { addLocation, call, changeSettings, inspect, invoiceSource, mutate, versionOf } from "./helpers";
import { shop } from "./profit-shop";

/** Reads what a period made, as [known net, cost, profit]. */
const made = ({ totals }: any) => [totals.knownNet, totals.cost, totals.profit];

describe("what sold goods cost once something is undone in History", () => {
  it("is what was bought and no more: a sale's creation, an edit and a deletion undone", async () => {
    const { aegean, filter, oilFilter, buy, sell, resell, cancel, giveBack, undo, latest, profit } = await shop();
    const ten = [{ catalogItemId: oilFilter.id, quantity: 10 }];
    await buy(aegean, filter.id, 10, 5);
    await buy(aegean, filter.id, 10, 9);
    await sell(ten);
    const creation = await latest("customer_sale");
    const kept = await sell(ten);
    await undo(creation);
    const last = await sell(ten);
    expect(made(await profit())).toEqual([200, 140, 60]);
    // Deleted and brought back, a sale has its own goods again, and gives them back at what they cost.
    await cancel(kept.id);
    await cancel(last.id);
    await undo("customer_sale");
    expect(made(await profit())).toEqual([100, 50, 50]);
    await giveBack(last.id, 10);
    expect(made(await profit())).toEqual([0, 0, 0]);
    // An edit undone: the two at 5 it had, not two of the ten it was raised to.
    const small = await sell([{ catalogItemId: oilFilter.id, quantity: 2 }], { date: "2026-08-01" });
    await resell(small.id, 12);
    expect(made(await profit("2026-08-01"))).toEqual([120, 68, 52]);
    await undo("customer_sale");
    expect(made(await profit("2026-08-01"))).toEqual([20, 10, 10]);
  });

  it("forgets a stock-in that was a mistake, also where some of it was sold, and a count's correction", async () => {
    const { service, aegean, filter, oilFilter, buy, sell, moveStock, undo, latest, profit } = await shop();
    await moveStock(filter.id, "in", 5, { unitCost: 99 });
    const mistake = await latest("inventory_item");
    await buy(aegean, filter.id, 10, 5);
    await sell([{ catalogItemId: oilFilter.id, quantity: 7 }]);
    expect((await profit()).totals.cost).toBe(505);
    await undo(mistake);
    expect(made(await profit())).toEqual([70, 35, 35]);
    await buy(aegean, filter.id, 5, 6);
    // Counted as gone, and found again: the three at 5 are on the shelf as before.
    await mutate(service, "inventory.reconcileStockCount", { items: [{ itemId: filter.id, countedQuantity: 5, expectedVersion: await versionOf(service, "inventory.getInventoryItem", filter.id) }] });
    await undo("inventory_item");
    await sell([{ catalogItemId: oilFilter.id, quantity: 4 }], { date: "2026-08-01" });
    expect((await profit("2026-08-01")).totals.cost).toBe(21);
  });

  it("forgets it too where its goods were moved to another location or came back, and knows goods moved before their delivery", async () => {
    const { service, aegean, item, product, buy, sell, giveBack, moveStock, undo, latest, profit } = await shop();
    const { id: toLocationId } = await addLocation(service, "Warehouse", "warehouse");
    const belt = await item("BELT", { allowNegativeStock: true });
    const transfer = async (quantity: number) =>
      (await mutate(service, "inventory.transferStock", { itemId: belt.id, toLocationId, quantity, expectedVersion: await versionOf(service, "inventory.getInventoryItem", belt.id) }) as any).destinationItemId;
    await moveStock(belt.id, "in", 10, { unitCost: 99 });
    const mistake = await latest("inventory_item");
    const [here, there] = [await product("Belt", { inventoryItemId: belt.id }), await product("Belt, warehouse", { inventoryItemId: await transfer(5) })];
    const sale = await sell([{ catalogItemId: here.id, quantity: 2 }]);
    await giveBack(sale.id, 1, { damaged: true });
    await sell([{ catalogItemId: there.id, quantity: 5 }]);
    await buy(aegean, belt.id, 10, 5);
    expect((await profit()).totals.cost).toBe(693);
    await undo(mistake);
    expect((await profit()).totals).toMatchObject({ net: 60, unknownNet: 0, cost: 35, profit: 25 });

    // Three are left; three more go to the warehouse and are sold there before they are delivered.
    await transfer(6);
    await sell([{ catalogItemId: there.id, quantity: 6 }], { date: "2026-08-01" });
    await buy(aegean, belt.id, 3, 8);
    expect(made(await profit("2026-08-01"))).toEqual([60, 39, 21]);
  });

  it("keeps the price of an order some of which came in: that edit cannot be undone, only corrected again", async () => {
    const { service, aegean, filter, oilFilter, order, orderOf, receive, sell, undo, profit } = await shop();
    const placed = await order(aegean, filter.id, 10, 5);
    await receive(placed.id, 4);
    await sell([{ catalogItemId: oilFilter.id, quantity: 4 }]);
    const price = async (unitPrice: number) =>
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: placed.id, expectedVersion: (await orderOf(placed.id)).version, items: [{ id: placed.items[0].id, itemId: filter.id, quantityOrdered: 10, unitPrice }] } as never);
    await price(7);
    expect((await profit()).totals.cost).toBe(28);
    // The order still says 7, and so does its delivery.
    expect(await undo("purchase_order")).toMatchObject({ reversed: false, reason: "blocked" });
    expect([(await orderOf(placed.id)).items[0].unitPrice, (await profit()).totals.cost]).toEqual([7, 28]);
    await price(5);
    expect((await profit()).totals.cost).toBe(20);
    expect(await call(service, "inventory.listSupplierPrices", { supplierId: aegean.id })).toEqual([{ itemId: filter.id, costPrice: 5 }]);
  });
});

describe("what goods that came back cost", () => {
  it("is their own lot's price, and each line of a sale has its own lots'", async () => {
    const { service, aegean, item, product, buy, sell, giveBack, profit } = await shop();
    const oil = await item("OIL", { trackingMode: "lot" });
    const [p, q] = [await product("Pint", { inventoryItemId: oil.id }), await product("Quart", { inventoryItemId: oil.id })];
    await buy(aegean, oil.id, 5, 2, { lots: [{ lotNumber: "CHEAP", quantity: 5 }] });
    await buy(aegean, oil.id, 5, 10, { lots: [{ lotNumber: "DEAR", quantity: 5 }] });
    const sale = await sell([{ catalogItemId: p.id, quantity: 5, lots: [{ lotNumber: "CHEAP", quantity: 5 }] }, { catalogItemId: q.id, quantity: 5, lots: [{ lotNumber: "DEAR", quantity: 5 }] }]);
    expect((await profit()).byItem.map((one: any) => [one.name, one.cost])).toEqual([["Pint", 10], ["Quart", 50]]);
    await mutate(service, "customerSales.deleteCustomerSale", { id: sale.id, expectedVersion: sale.version });
    const both = await sell([{ catalogItemId: p.id, quantity: 10 }]);
    await giveBack(both.id, 5, { lots: [{ lotNumber: "CHEAP", quantity: 5 }] });
    expect(made(await profit())).toEqual([50, 50, 0]);
  });

  it("is the goods' own where they get a lot or a serial number only as they come back", async () => {
    for (const [trackingMode, units] of [["lot", { lots: [{ lotNumber: "L1", quantity: 2 }] }], ["serial", { serials: ["A", "B"] }]] as const) {
      const { service, aegean, filter, oilFilter, buy, sell, giveBack, profit } = await shop();
      await buy(aegean, filter.id, 5, 5);
      const sale = await sell([{ catalogItemId: oilFilter.id, quantity: 5, unitPrice: 20 }]);
      await mutate(service, "inventory.upsertInventoryItem", { id: filter.id, sku: "FILTER", name: "FILTER", trackingMode, expectedVersion: await versionOf(service, "inventory.getInventoryItem", filter.id) } as never);
      await giveBack(sale.id, 2, units);
      expect(made(await profit())).toEqual([60, 15, 45]);
    }
  });

  it("adds up to the line to the last cent, however many parts it comes back in", async () => {
    const { service, aegean, filter, item, oilFilter, product, order, receive, sell, giveBack, profit } = await shop();
    // Three for 10 together, and a mix that takes 0.3663 of an item.
    await receive((await order(aegean, filter.id, 3, 5, { discountAmount: 5 })).id, 3);
    const paint = await item("PAINT");
    await receive((await order(aegean, paint.id, 10, 1)).id, 10);
    const mix = await product("Mix", { isMadeInHouse: true });
    await mutate(service, "productComponents.upsertProductComponent", { productId: mix.id, inventoryItemId: paint.id, quantityRequired: 0.333, wastePercent: 10 } as never);
    for (const [line, parts] of [[{ catalogItemId: oilFilter.id, quantity: 3 }, [1, 1, 1]], [{ catalogItemId: mix.id, quantity: 7, unitPrice: 1 }, [3, 4]]] as const) {
      const sale = await sell([line]);
      for (const part of parts) await giveBack(sale.id, part);
      expect((await profit()).totals).toMatchObject({ net: 0, knownNet: 0, cost: 0, profit: 0 });
    }
  });

  it("is what it was said to be in the same table, where two products of one sale are sold from one item", async () => {
    const { aegean, filter, oilFilter, product, buy, sell, giveBack, profit } = await shop();
    const boxed = await product("Boxed", { inventoryItemId: filter.id });
    await buy(aegean, filter.id, 5, 2);
    await buy(aegean, filter.id, 5, 10);
    const sale = await sell([oilFilter, boxed].map((one) => ({ catalogItemId: one.id, quantity: 5 })));
    await giveBack(sale.id, 5);
    expect((await profit()).byItem.map((one: any) => [one.name, one.quantity, one.cost, one.profit])).toEqual([["Oil filter", 0, 0, 0], ["Boxed", 5, 10, 40]]);
  });

  it("stays a loss where they are damaged, and leaves the rest of the shelf alone", async () => {
    const { aegean, filter, oilFilter, buy, sell, giveBack, undoReturn, undo, profit } = await shop();
    const of = (quantity: number) => [{ catalogItemId: oilFilter.id, quantity }];
    await buy(aegean, filter.id, 10, 5);
    await buy(aegean, filter.id, 10, 9);
    const [a, b] = [await sell(of(10)), await sell(of(5), { date: "2026-06-02" })];
    await giveBack(a.id, 10);
    const { returnId } = await giveBack(b.id, 3, { damaged: true });
    // A later one in good order brings back the two left, not one of the three that are lost.
    await giveBack(b.id, 2, { date: "2026-07-02" });
    expect((await profit("2026-07-02")).totals.cost).toBe(-18);
    const rest = await sell(of(17), { date: "2026-08-01" });
    expect((await profit("2026-08-01")).totals.cost).toBe(113);
    expect((await profit()).totals.cost).toBe(140);
    // Deleted, and that undone: the three go to their sale and are lost again, whatever else was sold.
    await undoReturn(b.id, returnId);
    expect([(await profit("2026-06-02", "2026-06-02")).totals.cost, (await profit("2026-08-01")).totals.cost]).toEqual([45, 113]);
    await undo("sale_return");
    expect((await profit()).totals).toMatchObject({ net: 170, cost: 140 });
    await giveBack(rest.id, 17, { date: "2026-08-02" });
    expect((await profit("2026-08-01")).totals).toMatchObject({ net: 0, cost: 0 });
  });

  it("is that of the delivery that filled a sale made before it", async () => {
    const { aegean, item, product, buy, sell, cancel, profit } = await shop();
    const bolt = await item("BOLT", { allowNegativeStock: true });
    const line = [{ catalogItemId: (await product("Bolt", { inventoryItemId: bolt.id })).id, quantity: 3, unitPrice: 20 }];
    const early = await sell(line);
    expect((await profit()).totals).toMatchObject({ unknownNet: 60, cost: 0, profit: 0 });
    await buy(aegean, bolt.id, 3, 8);
    await cancel(early.id);
    await sell(line);
    expect(made(await profit())).toEqual([60, 24, 36]);
  });
});

describe("what a past sale is said to have cost", () => {
  it("does not follow a recipe, a kind of item or a stock link changed later, also when an edit is undone", async () => {
    const { service, path, aegean, filter, oilFilter, product, buy, sell, resell, undo, profit } = await shop();
    await buy(aegean, filter.id, 9, 5);
    const [plain, set, mixed] = [await product("Plain"), await product("Set", { itemType: "bundle" }), await product("Mixed", { itemType: "bundle" })];
    const hold = (bundle: any, child: any) => mutate(service, "productBundles.upsertBundleComponent", { productId: bundle.id, childProductId: child.id, quantityRequired: 1 } as never) as Promise<any>;
    await hold(set, oilFilter);
    await hold(mixed, oilFilter);
    const without = await hold(mixed, plain);
    const alone = await sell([{ catalogItemId: plain.id, quantity: 1, unitPrice: 20 }]);
    await sell([set, mixed].map((one) => ({ catalogItemId: one.id, quantity: 1, unitPrice: 40 })));
    const before = (await profit()).byItem.map((one: any) => [one.name, one.knownNet, one.serviceNet, one.unknownNet, one.cost]);
    expect(before).toEqual([["Plain", 0, 0, 20, 0], ["Set", 40, 0, 0, 5], ["Mixed", 0, 0, 40, 0]]);

    await hold(set, plain);
    await mutate(service, "productBundles.deleteBundleComponent", { productId: mixed.id, componentId: without.id } as never);
    await mutate(service, "catalog.upsertCatalogItem", { id: plain.id, customName: "Plain", defaultPrice: 10, itemType: "service", manualTemplate: { templateName: "Plain" }, expectedVersion: await versionOf(service, "catalog.getCatalogItem", plain.id) } as never);
    const now = async () => (await profit()).byItem.map((one: any) => [one.name, one.knownNet, one.serviceNet, one.unknownNet, one.cost]);
    expect(await now()).toEqual(before);
    // Sold anew it is what it is today, and undone what it was.
    await resell(alone.id, 2, { unitPrice: 20 });
    expect((await profit()).totals.serviceNet).toBe(40);
    await undo("customer_sale");
    expect((await now()).sort()).toEqual([...before].sort());
    // A line of a file from before lines said what goods took no stock has only today's catalog to go by.
    (await inspect(path, { writable: true })).run("UPDATE customer_sale_items SET other_goods = NULL");
    expect((await now()).sort()).toEqual([["Mixed", 40, 0, 0, 5], ["Plain", 0, 20, 0, 0], ["Set", 40, 0, 0, 5]]);
  });

  it("does not follow a stock item deleted later, in its repairs or where its goods were moved", async () => {
    const { service, eleni, aegean, filter, item, product, buy, sell, profit } = await shop();
    await buy(aegean, filter.id, 5, 5);
    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: eleni.publicId, make: "VW", model: "Golf" } as never);
    const repair = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: car.id, customerId: eleni.publicId, status: "in_progress", items: [{ lineType: "part", inventoryItemId: filter.id, quantity: 5, unitPrice: 12 }] } as never);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: repair.id, paymentMethod: "card", draft: true });
    const all = () => profit("2020-01-01", "2099-12-31");
    expect(made(await all())).toEqual([60, 25, 35]);

    const belt = await item("BELT", { costPrice: 1 });
    await buy(aegean, belt.id, 5, 5);
    const { destinationItemId } = (await mutate(service, "inventory.transferStock", { itemId: belt.id, toLocationId: (await addLocation(service, "Warehouse", "warehouse")).id, quantity: 5, expectedVersion: await versionOf(service, "inventory.getInventoryItem", belt.id) })) as any;
    await sell([{ catalogItemId: (await product("Belt", { inventoryItemId: destinationItemId })).id, quantity: 5, unitPrice: 20 }]);
    for (const { id } of [filter, belt]) await mutate(service, "inventory.deleteInventoryItem", { id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", id), cascade: true });
    expect(made(await all())).toEqual([160, 50, 110]);
  });

  it("is the cost typed on an item that was never received, or whose stock is not counted, a repair's part too", async () => {
    const { service, eleni, item, product, sell, profit } = await shop();
    const [screws, soon, untyped] = [await item("SCREWS", { trackStock: false, costPrice: 5 }), await item("SOON", { allowNegativeStock: true, costPrice: 7 }), await item("UNTYPED", { trackStock: false })];
    for (const [one, quantity] of [[screws, 2], [soon, 1], [untyped, 1]] as const) await sell([{ catalogItemId: (await product(one.sku, { inventoryItemId: one.id })).id, quantity, unitPrice: 20 }]);
    expect((await profit()).byItem.map((one: any) => [one.name, one.knownNet, one.cost, one.unknownNet])).toEqual([["SCREWS", 40, 10, 0], ["SOON", 20, 7, 0], ["UNTYPED", 0, 0, 20]]);

    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: eleni.publicId, make: "VW", model: "Golf" } as never);
    const repair = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: car.id, customerId: eleni.publicId, status: "in_progress", items: [screws, untyped].map((one) => ({ lineType: "part", inventoryItemId: one.id, quantity: 2, unitPrice: 12 })) } as never);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: repair.id, paymentMethod: "card", draft: true });
    const repaired = async () => (await profit("2020-01-01", "2099-12-31")).byItem.slice(3).map((one: any) => [one.name, one.knownNet, one.cost, one.unknownNet]);
    expect(await repaired()).toEqual([["SCREWS", 24, 10, 0], ["UNTYPED", 0, 0, 24]]);
    // Another price typed on it later is for later repairs.
    await mutate(service, "inventory.upsertInventoryItem", { id: screws.id, sku: "SCREWS", name: "SCREWS", costPrice: 50, trackStock: false, expectedVersion: await versionOf(service, "inventory.getInventoryItem", screws.id) } as never);
    expect(await repaired()).toEqual([["SCREWS", 24, 10, 0], ["UNTYPED", 0, 0, 24]]);
  });
});

describe("a repair's part", () => {
  /** A repair of `items`, invoiced; its sale's lines and `save` to change them. */
  const repaired = async ({ service, eleni, saleNow, sell }: Awaited<ReturnType<typeof shop>>, items: Array<Record<string, unknown>>) => {
    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: eleni.publicId, make: "VW", model: "Golf" } as never);
    const repair = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: car.id, customerId: eleni.publicId, status: "in_progress", items: items.map((one) => ({ lineType: "part", ...one })) } as never);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: repair.id, paymentMethod: "card", draft: true });
    const [{ id }] = (await call(service, "customerSales.listCustomerSales")) as any[];
    const { date, customerId, items: lines } = await saleNow(id);
    return { id, date, save: async (quantity: number) => sell([{ id: lines[0].id, quantity }], { id, expectedVersion: (await saleNow(id)).version, date, customerId, paymentStatus: "paid" }) };
  };
  const ALL = ["2020-01-01", "2099-12-31"] as const;

  it("counts the parts the sale sells and no more, where its line was lowered since", async () => {
    const it = await shop();
    await it.buy(it.aegean, it.filter.id, 9, 5);
    const sale = await repaired(it, [{ inventoryItemId: it.filter.id, quantity: 5, unitPrice: 12 }]);
    await sale.save(3);
    expect((await it.profit(...ALL)).totals).toMatchObject({ net: 36, knownNet: 36, unknownNet: 0, cost: 15, profit: 21 });
    await it.giveBack(sale.id, 1, { date: sale.date });
    expect((await it.profit(...ALL)).totals).toMatchObject({ net: 24, knownNet: 24, unknownNet: 0, cost: 10, profit: 14 });
  });

  it("costs what it did once some of a lot comes back, where two lines of the repair share the lot", async () => {
    const it = await shop();
    const oil = await it.item("OIL", { trackingMode: "lot" });
    await it.buy(it.aegean, oil.id, 4, 46, { lots: [{ lotNumber: "A", quantity: 4 }] });
    await it.buy(it.aegean, oil.id, 2, 20, { lots: [{ lotNumber: "B", quantity: 2 }] });
    const sale = await repaired(it, [1, 2].map((unitPrice) => ({ inventoryItemId: oil.id, quantity: 3, unitPrice })));
    expect((await it.profit(...ALL)).totals.cost).toBe(224);
    await it.giveBack(sale.id, 1, { at: 1, date: "2099-01-01", lots: [{ lotNumber: "A", quantity: 1 }] });
    expect((await it.profit(...ALL)).byMonth.map((one: any) => one.cost)).toEqual([224, -46]);
  });

  it("has no known cost beyond what the order took from stock, where its line was raised since", async () => {
    const { service, eleni, aegean, filter, buy, profit } = await shop();
    await buy(aegean, filter.id, 9, 5);
    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: eleni.publicId, make: "VW", model: "Golf" } as never);
    const line = { lineType: "part", inventoryItemId: filter.id, unitPrice: 12 };
    const order = (await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: car.id, customerId: eleni.publicId, status: "in_progress", items: [{ ...line, quantity: 1 }] } as never)) as any;
    const done = (await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: order.version })) as any;
    await mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: done.version, vehicleId: car.id, customerId: eleni.publicId, items: [{ ...line, id: order.items[0].id, quantity: 3 }] } as never);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card", draft: true });
    expect((await profit("2020-01-01", "2099-12-31")).totals).toMatchObject({ net: 36, knownNet: 12, unknownNet: 24, cost: 5, profit: 7 });
  });
});

describe("a delivery's cost, whichever way the business types its costs", () => {
  /** A shop whose catalog prices include 24% VAT, and which has not said whether its costs do. */
  const greek = async () => {
    const it = await shop();
    await changeSettings(it.service, "settings.updateCountrySettings", { ...VAT_24_ON_TOP, pricesIncludeTax: true });
    const answer = (costsIncludeTax: boolean) => changeSettings(it.service, "settings.updateProcurementSettings", { costsIncludeTax });
    const costs = async () => ((await call(it.service, "inventory.listStockMovements", { itemId: it.filter.id })) as any[]).filter((one) => one.movementType === "in").map((one) => one.unitCost).reverse();
    return { ...it, answer, costs };
  };

  it("follows the first answer, also for what came in before it, and no later one", async () => {
    const { aegean, filter, oilFilter, order, orderOf, receive, buy, sell, undo, answer, costs, profit } = await greek();
    const [whole, part] = [await order(aegean, filter.id, 10, 10), await order(aegean, filter.id, 10, 10, { discountAmount: 20 })];
    await receive(whole.id, 10);
    await receive(part.id, 4);
    const [guess, less] = await costs();
    expect(guess).toBe(8.065);
    await answer(false);
    expect(await costs()).toEqual([10, expect.closeTo((100 * (1 - 20 / 124)) / 10, 5)]);
    await receive(part.id, 6);
    expect((await costs())[2]).toBe((await costs())[1]);
    // The orders stay as they were saved.
    expect(await orderOf(whole.id)).toMatchObject({ subtotal: 80.65, taxAmount: 19.35, total: 100 });
    await sell([{ catalogItemId: oilFilter.id, quantity: 10, unitPrice: 24.8 }]);
    expect(made(await profit())).toEqual([200, 100, 100]);

    // Taken back in History the question is open again, and another first answer goes for all.
    await undo("settings");
    expect(await costs()).toEqual([guess, less, less]);
    await answer(false);
    await buy(aegean, filter.id, 10, 10);
    const settled = await costs();
    await answer(true);
    expect(await costs()).toEqual(settled);
    await undo("settings");
    expect(await costs()).toEqual(settled);
  });

  it("is each line's own where an order has two lines of one item as it is received, answered for and corrected", async () => {
    const { service, aegean, filter, orderOf, answer, costs } = await greek();
    const line = (unitPrice: number, quantityOrdered: number) => ({ itemId: filter.id, unitPrice, quantityOrdered });
    const placed = (await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: aegean.id, status: "ordered", items: [line(10, 3), line(20, 5)] } as never)) as any;
    await mutate(service, "purchaseOrders.receivePurchaseOrder", { id: placed.id, expectedVersion: placed.version, items: [{ orderItemId: placed.items[1].id, quantityReceived: 2 }, { orderItemId: placed.items[0].id, quantityReceived: 2 }] });
    await answer(false);
    expect(await costs()).toEqual([20, 10]);
    await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: placed.id, expectedVersion: (await orderOf(placed.id)).version, items: [{ id: placed.items[0].id, ...line(11, 3) }, { id: placed.items[1].id, ...line(22, 5) }] } as never);
    expect(await costs()).toEqual([22, 11]);
  });

  it("is without tax at a sold vehicle's own rate, whoever bought it", async () => {
    const { service, answer, profit } = await greek();
    await answer(true);
    await changeSettings(service, "settings.updateCountrySettings", {
      taxCodes: [...VAT_24_ON_TOP.taxCodes, { id: "exempt", label: { en: "Exempt" }, rate: 0, kind: "exempt", note: {}, applyOnTop: false }],
      taxGroups: [...VAT_24_ON_TOP.taxGroups, { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] }],
    });
    for (const [name, taxGroupId] of [["Usual", null], ["Exempt", "exempt"]]) {
      const buyer = (await mutate(service, "customers.upsertCustomer", { fullName: name, country: "GR", taxGroupId } as never)) as any;
      const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Fiat", model: "500" });
      const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: car.id, listingStatus: "available", acquisitionCost: 12400 });
      await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: buyer.publicId, soldPrice: 18600, draft: true });
    }
    expect((await profit("2020-01-01", "2099-12-31")).byCustomer.map((one: any) => [one.name, one.cost])).toEqual([["Usual", 10000], ["Exempt", 10000]]);
  });
});

describe("the tax in a typed cost", () => {
  it("is that of the day it was typed, whatever becomes of the rate, the group or the answer", async () => {
    const it = await shop();
    const { service, eleni, item, product, sell, moveStock, profit } = it;
    const vat = (rate: number, id = "vat-24") => ({ ...VAT_24_ON_TOP.taxCodes[0]!, id, rate });
    const settle = (rate: number, defaultTaxGroup = "vat-24") => changeSettings(service, "settings.updateCountrySettings", {
      ...VAT_24_ON_TOP, defaultTaxGroup, taxCodes: [vat(rate), vat(13, "low")], taxGroups: [...VAT_24_ON_TOP.taxGroups, { id: "low", label: { en: "Low" }, codes: ["low"] }],
    });
    const answer = (costsIncludeTax: boolean) => changeSettings(service, "settings.updateProcurementSettings", { costsIncludeTax });
    await settle(24);
    await answer(true);
    const [typed, loose] = [await item("TYPED", { currentStock: 5, costPrice: 12.4 }), await item("LOOSE", { trackStock: false, costPrice: 6.2 })];
    await moveStock(typed.id, "in", 5, { unitCost: 24.8 });
    await sell([{ catalogItemId: (await product("Typed", { inventoryItemId: typed.id })).id, quantity: 10, unitPrice: 20 }]);
    const car = async (more: Record<string, unknown>) => mutate(service, "vehicles.upsertVehicle", { make: "VW", model: "Golf", ...more } as never);
    const repair = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId: (await car({ ownership: "customer", customerId: eleni.publicId })).id, customerId: eleni.publicId, status: "in_progress", items: [{ lineType: "part", inventoryItemId: loose.id, quantity: 1, unitPrice: 12 }],
    } as never);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: repair.id, paymentMethod: "card", draft: true });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: (await car({ ownership: "dealer_stock" })).id, listingStatus: "available", acquisitionCost: 12400 });
    await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: eleni.publicId, soldPrice: 18600, draft: true });
    const costs = async () => (await profit("2020-01-01", "2099-12-31")).byItem.map((one: any) => one.cost).sort((a: number, b: number) => a - b);
    expect(await costs()).toEqual([5, 150, 10000]);

    await settle(27);
    expect(await costs()).toEqual([5, 150, 10000]);
    await settle(24, "low");
    const { sku, name, costPrice } = typed;
    await mutate(service, "inventory.upsertInventoryItem", { id: typed.id, sku, name, costPrice, taxGroupId: "low", expectedVersion: await versionOf(service, "inventory.getInventoryItem", typed.id) } as never);
    expect(await costs()).toEqual([5, 150, 10000]);
    // Whether typed costs include tax at all can still be corrected, back and forth.
    await answer(false);
    expect(await costs()).toEqual([6.2, 186, 12400]);
    await answer(true);
    expect(await costs()).toEqual([5, 150, 10000]);
    // A file from before kleaf kept it has only today's rates and groups to go by.
    const file = await inspect(it.path, { writable: true });
    file.run("UPDATE inventory_stock_movements SET unit_tax = NULL");
    file.run("UPDATE customer_sale_items SET other_goods = json_remove(other_goods, '$.tax')");
    expect(await costs()).toEqual([5.49, 164.6, 10973.45]);
  });
});

describe("the tables of what was made", () => {
  it.each([["JPY", 50], ["EUR", 47.85], ["KWD", 47.855]])("add up to their total to the last digit in %s", async (currency, cost) => {
    const { service, eleni, aegean, filter, oilFilter, order, receive, sell, profit } = await shop();
    const { baseRegisterAmount } = (await call(service, "settings.getSettings")) as any;
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount, currency });
    await receive((await order(aegean, filter.id, 7, 10, { discountAmount: 3 })).id, 7);
    for (let month = 1; month <= 5; month++) {
      const { publicId } = month === 1 ? eleni : ((await mutate(service, "customers.upsertCustomer", { fullName: `Customer ${month}`, country: "GR" })) as any);
      await sell([{ catalogItemId: oilFilter.id, quantity: 1, unitPrice: 25 }], { customerId: publicId, date: `2026-0${month}-01` });
    }
    const { totals, ...tables } = await profit();
    expect(totals.cost).toBe(cost);
    for (const table of ["byItem", "byCustomer", "byMonth"]) {
      for (const figure of ["knownNet", "cost", "profit"]) expect(tables[table].reduce((sum: number, row: any) => sum + row[figure], 0)).toBeCloseTo(totals[figure], 9);
    }
  });
});
