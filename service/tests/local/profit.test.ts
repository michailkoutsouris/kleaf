// What the business made (reports.getProfit): sales less what their goods had cost, oldest stock first.
import { describe, expect, it } from "vitest";

import { PROFILE, VAT_24_ON_TOP } from "./document-fixture";
import { call, changeSettings, invoiceSource, mutate } from "./helpers";
import { shop } from "./profit-shop";

describe("profit", () => {
  it("takes off what the goods cost, oldest delivery first, whichever supplier they came from: 12 at 10 of ten at 5 and ten at 6 make 58", async () => {
    const { aegean, ionian, eleni, filter, oilFilter, buy, sell, profit } = await shop();
    await buy(aegean, filter.id, 10, 5);
    await buy(ionian, filter.id, 10, 6);
    await sell([{ catalogItemId: oilFilter.id, quantity: 12 }]);
    await sell([{ catalogItemId: oilFilter.id, quantity: 8 }], { date: "2026-07-10", customerId: null });
    const { totals, byItem, byCustomer, byMonth } = await profit();
    expect(totals).toMatchObject({ net: 200, knownNet: 200, unknownNet: 0, cost: 110, profit: 90, margin: 0.45 });
    expect(byItem).toMatchObject([{ key: oilFilter.id, name: "Oil filter", quantity: 20, cost: 110, profit: 90 }]);
    expect(byCustomer.map((one: any) => [one.key, one.name, one.profit])).toEqual([[eleni.publicId, "Eleni", 58], ["", "", 32]]);
    expect(byMonth.map((one: any) => [one.key, one.net, one.cost, one.profit])).toEqual([["2026-06", 120, 62, 58], ["2026-07", 80, 48, 32]]);
    expect((await profit("2026-07-01", "2026-07-31")).totals).toMatchObject({ net: 80, cost: 48 });
  });

  it("counts a return on its own day at what those goods had cost, and damaged ones as a loss", async () => {
    const { service, aegean, filter, oilFilter, buy, sell, profit } = await shop();
    await buy(aegean, filter.id, 10, 5);
    await buy(aegean, filter.id, 10, 6);
    let sale = await sell([{ catalogItemId: oilFilter.id, quantity: 12 }]);
    const giveBack = (date: string, quantity: number, damaged = false) =>
      mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date, lines: [{ id: sale.items[0].id, quantity, damaged }] } as never) as Promise<any>;
    sale = await giveBack("2026-07-01", 2);
    sale = await giveBack("2026-08-01", 1, true);
    const { byMonth } = await profit();
    expect(byMonth.map((one: any) => [one.key, one.net, one.cost, one.profit])).toEqual([["2026-06", 120, 62, 58], ["2026-07", -20, -12, -8], ["2026-08", -10, 0, -10]]);
    // Deleted, the return leaves no trace, and the sale costs what it did.
    await mutate(service, "customerSales.deleteReturn", { id: sale.id, expectedVersion: sale.version, returnId: sale.returns[0].id });
    expect((await profit("2026-06-01", "2026-07-31")).totals).toMatchObject({ net: 120, cost: 62 });
  });

  it("never calls sales profit whose goods have no known cost, and says how much they are; services have none", async () => {
    const { service, aegean, filter, oilFilter, item, product, buy, sell, profit } = await shop();
    await buy(aegean, filter.id, 1, 4);
    const found = await item("FOUND", { currentStock: 5 });
    const plain = await product("Plain");
    const unknown = await product("Found", { inventoryItemId: found.id });
    const wash = await product("Wash", { itemType: "service" });
    const set = await product("Set", { itemType: "bundle" });
    for (const child of [oilFilter, plain]) await mutate(service, "productBundles.upsertBundleComponent", { productId: set.id, childProductId: child.id, quantityRequired: 1 } as never);
    await sell([plain, unknown, wash, set].map((one) => ({ catalogItemId: one.id, quantity: 1, unitPrice: 10 })));
    const { totals, byItem } = await profit();
    expect(totals).toMatchObject({ net: 40, knownNet: 0, serviceNet: 10, unknownNet: 30, cost: 0, profit: 10, margin: null });
    expect(byItem.map((one: any) => [one.name, one.serviceNet, one.unknownNet])).toEqual([["Plain", 0, 10], ["Found", 0, 10], ["Wash", 10, 0], ["Set", 0, 10]]);
  });

  it("gives no margin where a refunded service outweighs the goods sold: a loss is no 150%", async () => {
    const { service, aegean, filter, oilFilter, product, buy, sell, profit } = await shop();
    await buy(aegean, filter.id, 1, 5);
    const wash = await product("Wash", { itemType: "service" });
    const washed = await sell([{ catalogItemId: wash.id, quantity: 1, unitPrice: 20 }]);
    await mutate(service, "customerSales.recordReturn", { id: washed.id, expectedVersion: washed.version, date: "2026-07-01", lines: [{ id: washed.items[0].id, quantity: 1 }] } as never);
    await sell([{ catalogItemId: oilFilter.id, quantity: 1 }], { date: "2026-07-01" });
    expect((await profit("2026-07-01", "2026-07-31")).totals).toMatchObject({ knownNet: 10, serviceNet: -20, cost: 5, profit: -15, margin: null });
  });

  it("takes tax out of typed costs where the business says they include it, and lists expenses and other currencies apart", async () => {
    const { service, aegean, item, product, sell, profit } = await shop();
    await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
    const typed = await item("TYPED", { currentStock: 5, costPrice: 6.2 });
    const one = await product("Typed", { inventoryItemId: typed.id });
    await sell([{ catalogItemId: one.id, quantity: 2, unitPrice: 10 }]);
    expect(await profit()).toMatchObject({ costsIncludeTax: null, totals: { net: 20, cost: 12.4 } });
    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });
    await changeSettings(service, "settings.updateProcurementSettings", { costsIncludeTax: true });
    expect((await call(service, "settings.getSettings") as any).procurement).toEqual({ poApprovalThreshold: 500, costsIncludeTax: true });
    // An order's prices are costs too: the item's cost pre-fills them.
    const ordered = (await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: aegean.id, items: [{ itemId: typed.id, quantityOrdered: 2 }] } as never)) as any;
    expect(ordered).toMatchObject({ subtotal: 10, total: 12.4 });
    expect(await profit()).toMatchObject({ costsIncludeTax: true, totals: { net: 20, cost: 10, profit: 10, margin: 0.5 } });
    // Undone in History, the answer is gone and the business is asked again; the threshold saved before it stays.
    const { entries } = (await call(service, "activity.list")) as any;
    await mutate(service, "activity.reverse", { id: entries.find((entry: any) => entry.entityType === "settings").id });
    expect(((await call(service, "settings.getSettings")) as any).procurement).toEqual({ poApprovalThreshold: 500, costsIncludeTax: null });
    await changeSettings(service, "settings.updateProcurementSettings", { costsIncludeTax: true });

    await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "expense", supplierId: aegean.id, subtotal: 30, orderDate: "2026-06-15", notes: "Rent" } as never);
    await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
    const quote = (await mutate(service, "quotes.upsertQuote", { currency: "USD", issueDate: "2026-06-01", items: [{ catalogItemId: one.id, quantity: 1, unitPrice: 50 }] } as never)) as any;
    await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: quote.version, saleDate: "2026-06-20", paymentMethod: "cash" } as never);
    const { totals, byMonth, otherCurrencies } = await profit();
    expect(totals).toMatchObject({ net: 20, profit: 10, expenses: 30 });
    expect(byMonth).toMatchObject([{ key: "2026-06", expenses: 30 }]);
    expect(otherCurrencies).toEqual([{ currency: "USD", amount: 50 }]);
  });

  it("knows what a repair's parts and a sold vehicle cost, and labour as a service", async () => {
    const { service, eleni, aegean, filter, buy, profit } = await shop();
    await buy(aegean, filter.id, 5, 5);
    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: eleni.publicId, make: "VW", model: "Golf" } as never);
    const labour = await mutate(service, "catalog.upsertCatalogItem", { customName: "Labour", defaultPrice: 50, itemType: "service", unitLabel: "hour", manualTemplate: { templateName: "Labour" } } as never);
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: car.id, customerId: eleni.publicId, status: "in_progress", items: [{ lineType: "labor", productServiceId: labour.id, quantity: 1, unitPrice: 50 }, { lineType: "part", inventoryItemId: filter.id, quantity: 2, unitPrice: 12 }] } as never);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card", draft: true });
    const stock = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Fiat", model: "500" });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: stock.id, listingStatus: "available", acquisitionCost: 4000 });
    await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: eleni.publicId, soldPrice: 5000, draft: true });
    expect((await profit("2020-01-01", "2099-12-31")).totals).toMatchObject({ net: 5074, knownNet: 5024, serviceNet: 50, unknownNet: 0, cost: 4010, profit: 1064 });
  });
});
