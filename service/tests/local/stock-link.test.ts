// A product sold from a stock item: what its sales, their edits, undos and returns to stock move.
import { describe, expect, it } from "vitest";

import { addLocation, call, freshBusinessFile, mutate, refused, saveCustomer, stockOf, versionOf } from "./helpers";

async function shop(more: Record<string, unknown> = {}) {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service);
  const filter = await mutate(service, "inventory.upsertInventoryItem", { sku: "F-1", name: "Filter", unit: "pcs", currentStock: 10, ...more } as never);
  const product = (customName: string, args: Record<string, unknown> = {}) =>
    mutate(service, "catalog.upsertCatalogItem", { customName, defaultPrice: 12, itemType: "product", manualTemplate: { templateName: customName }, ...args } as never);
  const sell = (catalogItemId: string, quantity: number, args: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.upsertCustomerSale", { date: "2026-06-01", paymentMethod: "cash", items: [{ catalogItemId, quantity, ...args }] } as never);
  return { ...file, filter, product, sell, stock: () => stockOf(service, filter.id) };
}

describe("a product sold from a stock item", () => {
  it("takes one of it for each one sold, and an edit, a deletion and their undo keep the stock right", async () => {
    const { service, filter, product, sell, stock } = await shop();
    const linked = await product("Oil filter", { inventoryItemId: filter.id });
    expect(linked).toMatchObject({ inventoryItemId: filter.id, compositionType: "linked_inventory", trackingMode: null });
    const sale = await sell(linked.id, 3);
    expect(await stock()).toBe(7);
    const more = await mutate(service, "customerSales.upsertCustomerSale", {
      id: sale.id, expectedVersion: sale.version, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0]!.id, catalogItemId: linked.id, quantity: 5 }],
    });
    expect(await stock()).toBe(5);
    await mutate(service, "customerSales.deleteCustomerSale", { id: sale.id, expectedVersion: more.version });
    expect(await stock()).toBe(10);
    const [deletion] = (await call(service, "activity.list")).entries;
    await mutate(service, "activity.reverse", { id: deletion!.id });
    expect(await stock()).toBe(5);
    expect(await refused(sell(linked.id, 6))).toMatchObject({ status: 409, message: "Not enough stock for this sale (in stock / needed): Filter (5 / 6)" });
  });

  it("is what a bundle takes for it, and nothing is taken without a link, made in house, or for a service", async () => {
    const { service, filter, product, sell, stock } = await shop();
    const linked = await product("Oil filter", { inventoryItemId: filter.id });
    const bundle = await product("Service kit", { itemType: "bundle" });
    await mutate(service, "productBundles.upsertBundleComponent", { productId: bundle.id, childProductId: linked.id, quantityRequired: 2 } as never);
    await sell(bundle.id, 2);
    expect(await stock()).toBe(6);
    await sell((await product("Gift card")).id, 2);
    // The link is an ordinary product's: made in house it has its components, a service has no stock.
    const own = await mutate(service, "catalog.upsertCatalogItem", { id: linked.id, expectedVersion: linked.version, templateId: linked.templateId, customName: "Oil filter", defaultPrice: 12, itemType: "product", isMadeInHouse: true, inventoryItemId: filter.id });
    expect(own.inventoryItemId).toBeNull();
    expect(await refused(product("Fitting", { itemType: "service", inventoryItemId: filter.id }))).toMatchObject({ status: 400, message: "Only a product that is not made in house is sold from a stock item" });
    await sell(own.id, 1);
    expect(await stock()).toBe(6);
  });

  // Regression: an edit worked every line out anew by what its product takes today.
  it("leaves the goods of an earlier sale alone when that sale is corrected, linked or unlinked since", async () => {
    const { service, filter, product, sell, stock } = await shop();
    const eleni = await saveCustomer(service, "Eleni");
    const edit = (sale: any, line: Record<string, unknown>, more: Record<string, unknown> = {}) =>
      mutate(service, "customerSales.upsertCustomerSale", {
        id: sale.id, expectedVersion: sale.version, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId: sale.items[0].catalogItemId, quantity: 3, ...line }], ...more,
      } as never) as Promise<any>;
    const relink = async (item: any, inventoryItemId: string | null) =>
      mutate(service, "catalog.upsertCatalogItem", { id: item.id, expectedVersion: item.version, templateId: item.templateId, customName: item.customName, defaultPrice: 12, itemType: "product", inventoryItemId });

    // Sold before the link, as every 1.0.4 sale was: its goods left stock long ago.
    const plain = await product("Oil filter");
    let sale: any = await sell(plain.id, 3);
    const linked = await relink(plain, filter.id);
    sale = await edit(sale, { unitPrice: 14 }, { customerId: eleni.publicId });
    expect(await stock()).toBe(10);
    // More of it is sold now, by what it takes now.
    sale = await edit(sale, { quantity: 4, unitPrice: 14 }, { customerId: eleni.publicId });
    expect(await stock()).toBe(6);
    await relink(linked, null);
    sale = await edit(sale, { quantity: 4, unitPrice: 10 });
    expect(await stock()).toBe(6);
    await mutate(service, "customerSales.deleteCustomerSale", { id: sale.id, expectedVersion: sale.version });
    expect(await stock()).toBe(10);
  });

  it("is linked again when the deletion of its stock item is undone, and never to one that is gone", async () => {
    const { service, filter, product } = await shop({ currentStock: 0 });
    const undo = async (match: (entry: any) => boolean) => mutate(service, "activity.reverse", { id: (await call(service, "activity.list")).entries.find(match)!.id });
    const linkOf = async (id: string) => (await call(service, "catalog.getCatalogItem", { id }))!.inventoryItemId;
    const linked = await product("Oil filter", { inventoryItemId: filter.id });
    const remove = async () => mutate(service, "inventory.deleteInventoryItem", { id: filter.id, expectedVersion: await versionOf(service, "inventory.listInventoryItems", filter.id), cascade: true });
    await remove();
    expect(await linkOf(linked.id)).toBeNull();
    await undo((entry) => entry.entityType === "inventory_item" && entry.action === "delete");
    expect(await linkOf(linked.id)).toBe(filter.id);

    // Unlinked by hand, its stock item deleted, and the unlink undone: there is nothing to link to.
    const now = (await call(service, "catalog.getCatalogItem", { id: linked.id }))!;
    const fields = { id: linked.id, templateId: linked.templateId, customName: "Oil filter", itemType: "product" as const };
    await mutate(service, "catalog.upsertCatalogItem", { ...fields, expectedVersion: now.version, inventoryItemId: null });
    await remove();
    await undo((entry) => entry.entityType === "product_service" && entry.action === "update");
    expect(await linkOf(linked.id)).toBeNull();
  });

  it("keeps its link in an edit that leaves it out, loses it by null, and refuses an item that is not there", async () => {
    const { service, filter, product } = await shop();
    const linked = await product("Oil filter", { inventoryItemId: filter.id });
    const edit = (version: number, args: Record<string, unknown>) =>
      mutate(service, "catalog.upsertCatalogItem", { id: linked.id, expectedVersion: version, templateId: linked.templateId, customName: "Filter", itemType: "product", ...args } as never);
    const kept = await edit(linked.version, {});
    expect(kept.inventoryItemId).toBe(filter.id);
    const none = await edit(kept.version, { inventoryItemId: null });
    expect(none).toMatchObject({ inventoryItemId: null, compositionType: "none" });
    expect(await refused(edit(none.version, { inventoryItemId: "ITM-NOTTHERE" }))).toMatchObject({ code: "RECORD_NOT_FOUND" });
  });

  it("sells the serial numbers chosen on the line, and is unlinked with a warning when its stock item is deleted", async () => {
    const { service, filter, product, sell } = await shop({ currentStock: 0, trackingMode: "serial" });
    await mutate(service, "inventory.createStockMovement", { itemId: filter.id, movementType: "in", quantity: 2, serials: ["A1", "A2"], expectedVersion: filter.version } as never);
    const linked = await product("Camera", { inventoryItemId: filter.id });
    expect((await call(service, "catalog.listCatalogItems")).find((one: { id: string }) => one.id === linked.id)).toMatchObject({ trackingMode: "serial", inventoryItemId: filter.id });
    expect((await sell(linked.id, 1, { serials: ["A2"] })).items[0]).toMatchObject({ serials: ["A2"] });

    const other = await mutate(service, "inventory.upsertInventoryItem", { sku: "B-1", name: "Bulb", unit: "pcs", currentStock: 0 });
    const bulb = await product("Bulb", { inventoryItemId: other.id });
    const remove = (cascade: boolean) => mutate(service, "inventory.deleteInventoryItem", { id: other.id, expectedVersion: other.version, cascade });
    expect(await refused(remove(false))).toMatchObject({ code: "DELETE_BLOCKED" });
    await remove(true);
    expect((await call(service, "catalog.getCatalogItem", { id: bulb.id }))!.inventoryItemId).toBeNull();
  });
});
