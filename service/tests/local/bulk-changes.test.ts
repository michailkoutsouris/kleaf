// Bulk changes from the ticked rows of a list: every record or none, one line
// in History, one undo.
import { describe, expect, it } from "vitest";

import { MONEY_MAX } from "../../../src/shared/currency";
import { addLocation, clientOf, freshBusinessFile, inspect } from "./helpers";

type Item = { id: string; version: number } & Record<string, any>;
type Entry = { id: string; action: string; entityType: string; entityId: string | null; after: Record<string, any> | null; reversible: boolean; reversedAt: number | null };

async function shop() {
  const { service, path } = await freshBusinessFile({}, { country: "GR", currency: "EUR" });
  const { call, mutate } = clientOf(service);
  await addLocation(service);
  const items = async (): Promise<Item[]> => call("inventory.listInventoryItems");
  return {
    path,
    call,
    mutate,
    items,
    /** An item's fields by its name, from the list. */
    item: async (name: string) => (await items()).find((one) => one.name === name)!,
    addItem: (name: string, fields: object = {}): Promise<Item> => mutate("inventory.upsertInventoryItem", { sku: name.toUpperCase(), name, costPrice: 1, ...fields }),
    /** Saves one item again with these fields changed, as its form does. */
    resave: (item: Item, fields: object): Promise<Item> =>
      mutate("inventory.upsertInventoryItem", { ...JSON.parse(JSON.stringify(item)), expectedVersion: item.version, ...fields }),
    /** Changes the items as they are now. */
    change: async (names: string[] | null, args: object): Promise<{ changed: number }> =>
      mutate("inventory.updateInventoryItems", {
        items: (await items()).filter((one) => !names || names.includes(one.name)).map((one) => ({ id: one.id, expectedVersion: one.version })),
        ...args,
      }),
    history: async (args: Record<string, unknown> = {}): Promise<Entry[]> => (await call("activity.list", args)).entries,
  };
}

/** What a list shows of its items, without what every write moves on. */
const fieldsOf = (rows: Item[]) => rows.map(({ version: _version, updatedAt: _updatedAt, ...fields }) => fields);

describe("a bulk change of inventory items", () => {
  it("sets the fields picked and moves one price by a percent, and one undo puts it all back, stock movements or not", async () => {
    const { call, mutate, items, addItem, change, history } = await shop();
    const parts = await mutate("inventory.upsertInventoryCategory", { name: "Parts" });
    const acme = await mutate("suppliers.upsertSupplier", { name: "Acme" });
    const bolt = await addItem("Bolt", { sellingPrice: 10, wholesalePrice: 8, currentStock: 20 });
    await addItem("Nut", { sellingPrice: 0.6 });
    await addItem("Washer");
    await mutate("inventory.createStockMovement", { itemId: bolt.id, movementType: "out", quantity: 3 });
    const before = await items();

    const change10 = { set: { categoryId: parts.id, primarySupplierId: acme.id }, price: { field: "sellingPrice", percent: 2.5 } };
    expect(await change(null, change10)).toEqual({ changed: 3 });
    // 0.60 and 2.5% more is 0.615: half a cent goes up. The washer has no price, so it gets none.
    expect((await items()).map((one) => [one.name, one.sellingPrice, one.wholesalePrice, one.costPrice, one.categoryName, one.primarySupplierName, one.currentStock])).toEqual([
      ["Bolt", 10.25, 8, 1, "Parts", "Acme", 17],
      ["Nut", 0.62, undefined, 1, "Parts", "Acme", 0],
      ["Washer", undefined, undefined, 1, "Parts", "Acme", 0],
    ]);

    const [whole, next] = await history();
    expect(whole).toMatchObject({ action: "update", entityType: "inventory_item_bulk", entityId: null, reversible: true });
    expect(whole.after).toMatchObject({ changed: 3, category_id: parts.id, selling_price: "+2.5%" });
    expect(next.entityType).not.toBe("inventory_item_bulk");
    expect(await call("activity.reverseAnalyze", { id: whole.id })).toMatchObject({ canReverse: true, blockers: [], effect: "restore_values" });
    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({ reversed: true });
    expect(fieldsOf(await items())).toEqual(fieldsOf(before));
    // The undo moved no stock either.
    expect((await call("inventory.listStockMovements", { itemId: bolt.id })).map((one: { quantity: number }) => one.quantity)).toEqual([-3, 20]);
  });

  it("is one line in History, and so is its undo, while a record's own history has its entry of both", async () => {
    const { mutate, addItem, change, history } = await shop();
    const bolt = await addItem("Bolt", { sellingPrice: 10 });
    await addItem("Nut", { sellingPrice: 5 });
    await change(null, { price: { field: "sellingPrice", amount: 7 } });
    const kinds = (entries: Entry[]) => entries.map((entry) => `${entry.action} ${entry.entityType}`);

    expect(kinds(await history())).toEqual(["update inventory_item_bulk", "create inventory_item", "create inventory_item", "create location"]);
    await mutate("activity.reverse", { id: (await history())[0].id });
    expect(kinds(await history())).toEqual(["reverse inventory_item_bulk", "update inventory_item_bulk", "create inventory_item", "create inventory_item", "create location"]);
    expect(kinds(await history({ entityId: bolt.id }))).toEqual(["reverse inventory_item", "update inventory_item", "create inventory_item"]);
  });

  it("changes and undoes 300 items at once, and the rest of History stays in sight", async () => {
    const { mutate, items, change, history } = await shop();
    await mutate("inventory.importOpeningStock", {
      rows: Array.from({ length: 300 }, (_, index) => [`SKU-${index}`, `Item ${index}`, "5", String(index + 1)]),
      mapping: { sku: 0, name: 1, quantity: 2, costPrice: 3 },
    });
    const before = await items();

    expect(await change(null, { set: { status: "inactive" }, price: { field: "costPrice", percent: 10 } })).toEqual({ changed: 300 });
    const after = new Map((await items()).map((one) => [one.id, one]));
    for (const one of before) expect(after.get(one.id)).toMatchObject({ status: "inactive", costPrice: Math.round(one.costPrice * 110) / 100, currentStock: 5 });

    const [whole, imported] = await history();
    expect([whole.entityType, whole.after?.changed, imported.entityType]).toEqual(["inventory_item_bulk", 300, "opening_stock_import"]);
    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({ reversed: true });
    expect(fieldsOf(await items())).toEqual(fieldsOf(before));
  });

  it("changes nothing when one record is stale, deleted or not there, or a picked category, supplier or tax group is not", async () => {
    const { call, mutate, items, addItem, change, history } = await shop();
    const bolt = await addItem("Bolt", { sellingPrice: 10 });
    const nut = await addItem("Nut", { sellingPrice: 5 });
    const before = [await items(), await history()];
    const price = { field: "sellingPrice", percent: 10 };
    const send = (second: object, more: object = {}) =>
      mutate("inventory.updateInventoryItems", { items: [{ id: bolt.id, expectedVersion: 1 }, second], price, ...more });

    await expect(send({ id: nut.id, expectedVersion: 2 })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await expect(send({ id: "ITM-00000000", expectedVersion: 1 })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    await expect(change(null, { price, set: { categoryId: "CAT-00000000" } })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    await expect(change(null, { price, set: { primarySupplierId: "SUP-00000000" } })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    await expect(change(null, { price, set: { taxGroupId: "none-such" } })).rejects.toMatchObject({ status: 400 });
    expect([await items(), await history()]).toEqual(before);

    await call("inventory.deleteInventoryItem", { id: nut.id, clientMutationId: "delete-nut" });
    await expect(send({ id: nut.id, expectedVersion: 1 })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await items())[0].sellingPrice).toBe(10);
  });

  it("holds a price to its bounds: nothing below 0, nothing above the most an amount can be", async () => {
    const { addItem, change, item } = await shop();
    await addItem("Bolt", { sellingPrice: MONEY_MAX });
    await addItem("Nut", { sellingPrice: 5 });

    await expect(change(null, { price: { field: "sellingPrice", percent: 10 } })).rejects.toMatchObject({ status: 400, message: "Amount too large" });
    await expect(change(null, { price: { field: "sellingPrice", percent: -101 } })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(change(null, { price: { field: "currentStock", amount: 1 } })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect((await item("Nut")).sellingPrice).toBe(5);
    await change(["Nut"], { price: { field: "sellingPrice", percent: -100 } });
    expect((await item("Nut")).sellingPrice).toBe(0);
  });

  it("raises prices once for a repeated client mutation id, and writes nothing where nothing changes", async () => {
    const { mutate, items, addItem, change, item, history } = await shop();
    const bolt = await addItem("Bolt", { sellingPrice: 10 });
    const args = { items: [{ id: bolt.id, expectedVersion: 1 }], price: { field: "sellingPrice", percent: 10 }, clientMutationId: "raise-1" };
    expect(await mutate("inventory.updateInventoryItems", args)).toEqual({ changed: 1 });
    expect(await mutate("inventory.updateInventoryItems", args)).toEqual({ changed: 1 });
    expect((await item("Bolt")).sellingPrice).toBe(11);

    const before = [await items(), await history()];
    expect(await change(null, { set: { status: "active" }, price: { field: "sellingPrice", amount: 11 } })).toEqual({ changed: 0 });
    expect([await items(), await history()]).toEqual(before);
  });

  it("makes its supplier's link the preferred one, and the undo the one from before", async () => {
    const { call, mutate, addItem, change, history } = await shop();
    const [acme, bolts] = [await mutate("suppliers.upsertSupplier", { name: "Acme" }), await mutate("suppliers.upsertSupplier", { name: "Bolts Ltd" })];
    const bolt = await addItem("Bolt", {
      primarySupplierId: acme.id,
      suppliers: [{ supplierId: acme.id, isPrimary: true }, { supplierId: bolts.id, isPrimary: false }],
    });
    // What the item's form opens on, and saves again.
    const preferred = async () => {
      const { primarySupplierId, suppliers } = await call("inventory.getInventoryItem", { id: bolt.id });
      return [primarySupplierId, ...suppliers.filter((link: { isPrimary: boolean }) => link.isPrimary).map((link: { supplierId: string }) => link.supplierId)];
    };

    await change(null, { set: { primarySupplierId: bolts.id } });
    expect(await preferred()).toEqual([bolts.id, bolts.id]);
    await mutate("activity.reverse", { id: (await history())[0].id });
    expect(await preferred()).toEqual([acme.id, acme.id]);
  });

  const LATER = "Later change to the same values";

  it("is undone newest first, a later bulk change counting as the one line it is", async () => {
    const { call, mutate, addItem, change, items, history } = await shop();
    await addItem("Bolt", { sellingPrice: 10 });
    await addItem("Nut", { sellingPrice: 20 });
    const prices = async () => (await items()).map((one) => one.sellingPrice);
    const raise = { price: { field: "sellingPrice", percent: 10 } };
    await change(null, raise);
    await change(null, raise);
    const [newer, older] = await history();

    const blockers = [{ label: LATER, count: 1 }];
    expect(await call("activity.reverseAnalyze", { id: older.id })).toMatchObject({ canReverse: false, reason: "blocked", blockers });
    expect(await mutate("activity.reverse", { id: older.id })).toEqual({ reversed: false, reason: "blocked", blockers });
    expect(await prices()).toEqual([12.1, 24.2]);

    expect(await mutate("activity.reverse", { id: newer.id })).toEqual({ reversed: true });
    expect(await mutate("activity.reverse", { id: older.id })).toEqual({ reversed: true });
    expect(await prices()).toEqual([10, 20]);
  });

  it("never undoes over a value set by hand since, not even back to the one it set, while an edit of other fields stays", async () => {
    const { mutate, addItem, resave, change, item, history } = await shop();
    await addItem("Bolt", { sellingPrice: 10 });
    await addItem("Nut", { sellingPrice: 20 });
    const edit = async (name: string, fields: object) => {
      await resave(await item(name), fields);
      return (await history())[0];
    };
    await change(null, { price: { field: "sellingPrice", amount: 50 } });
    const [whole] = await history();
    const undo = (id: string) => mutate("activity.reverse", { id });
    await edit("Nut", { minimumStock: 4 });
    const first = await edit("Bolt", { sellingPrice: 33 });
    expect(await undo(whole.id)).toEqual({ reversed: false, reason: "blocked", blockers: [{ label: LATER, count: 1 }] });
    const second = await edit("Bolt", { sellingPrice: 50 });
    expect(await undo(whole.id)).toEqual({ reversed: false, reason: "blocked", blockers: [{ label: LATER, count: 2 }] });
    expect([(await item("Bolt")).sellingPrice, (await item("Nut")).sellingPrice]).toEqual([50, 50]);

    await undo(second.id);
    await undo(first.id);
    expect(await undo(whole.id)).toEqual({ reversed: true });
    expect([(await item("Bolt")).sellingPrice, (await item("Nut")).sellingPrice, (await item("Nut")).minimumStock]).toEqual([10, 20, 4]);
  });

  it("does not undo over an older edit undone since: that value is no longer the one it changed", async () => {
    const { mutate, addItem, resave, change, item, history } = await shop();
    await resave(await addItem("Bolt", { sellingPrice: 10 }), { sellingPrice: 20 });
    const [single] = await history();
    await change(null, { price: { field: "sellingPrice", percent: 10 } });
    const [whole] = await history();
    await mutate("activity.reverse", { id: single.id });
    expect((await item("Bolt")).sellingPrice).toBe(10);
    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({ reversed: false, reason: "blocked", blockers: [{ label: LATER, count: 1 }] });
  });

  it("names the deletion of the category or supplier it set, which is undone first", async () => {
    const { mutate, addItem, change, items, history } = await shop();
    const parts = await mutate("inventory.upsertInventoryCategory", { name: "Parts" });
    await addItem("Bolt");
    await addItem("Nut");
    await change(null, { set: { categoryId: parts.id } });
    const [whole] = await history();
    await mutate("inventory.deleteInventoryCategory", { id: parts.id, cascade: true });
    const [deletion] = await history();

    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({
      reversed: false, reason: "blocked", blockers: [{ label: "Deletion of the category or supplier it set", count: 1 }],
    });
    await mutate("activity.reverse", { id: deletion.id });
    expect((await items()).map((one) => one.categoryName)).toEqual(["Parts", "Parts"]);
    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({ reversed: true });
    expect((await items()).map((one) => one.categoryName)).toEqual([undefined, undefined]);
  });

  it("says which items it changed, with their old and new values, and is found by an item's name or id", async () => {
    const { call, mutate, items, addItem, change, history } = await shop();
    await mutate("inventory.importOpeningStock", {
      rows: Array.from({ length: 60 }, (_, index) => [`SKU-${index}`, `Item ${String(index).padStart(2, "0")}`, "1", "5"]),
      mapping: { sku: 0, name: 1, quantity: 2, costPrice: 3 },
    });
    const filter = await addItem("Φίλτρο", { costPrice: 5 });
    await change(null, { price: { field: "costPrice", percent: 10 } });
    await change(["Item 07"], { price: { field: "costPrice", percent: 10 } });
    const [one, all] = await history();

    const listed = await call("activity.listBulkItems", { id: all.id });
    expect(listed).toHaveLength(50);
    expect(listed[0]).toMatchObject({ name: "Item 00", before: { cost_price: 5 }, after: { cost_price: 5.5 } });
    // The one searched for is among the 50, whatever its place.
    expect((await call("activity.listBulkItems", { id: all.id, q: "φιλτρο" })).slice(0, 2).map((row: { name: string }) => row.name)).toEqual(["Φίλτρο", "Item 00"]);
    expect(await call("activity.listBulkItems", { id: (await history()).at(-1)!.id })).toEqual([]);

    const find = (q: string) => call("activity.findBulkChanges", { q });
    expect(await find("φιλτρο")).toEqual([all.id]);
    expect(await find(filter.id)).toEqual([all.id]);
    expect(await find((await items()).find((row) => row.name === "Item 07")!.id)).toEqual([one.id, all.id]);
    expect(await find("none such")).toEqual([]);
  });

  it("is not undone while one of its records is deleted, and undoes nothing then", async () => {
    const { mutate, addItem, change, item, history } = await shop();
    await addItem("Bolt", { sellingPrice: 10 });
    const nut = await addItem("Nut", { sellingPrice: 5 });
    await change(null, { price: { field: "sellingPrice", percent: 10 } });
    const [whole] = await history();
    await mutate("inventory.deleteInventoryItem", { id: nut.id });

    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({ reversed: false, reason: "blocked", blockers: [{ label: "Deletion of this record", count: 1 }] });
    expect((await item("Bolt")).sellingPrice).toBe(11);
  });
});

describe("a bulk change of catalog items", () => {
  it("changes their price, tax group and status in one undo, and a stock item's price is not its product's", async () => {
    const { path, call, mutate, addItem, change, item, history } = await shop();
    const bolt = await addItem("Bolt", { sellingPrice: 10 });
    const product = (name: string, fields: object) =>
      mutate("catalog.upsertCatalogItem", { customName: name, manualTemplate: { templateName: name, itemType: "product" }, ...fields });
    await product("Bolt M8", { defaultPrice: 12, inventoryItemId: bolt.id });
    await product("Fitting", { defaultPrice: 40 });
    const list = async (): Promise<Item[]> => call("catalog.listCatalogItems");
    const prices = async () => (await list()).map((one) => [one.customName, one.defaultPrice, one.isActive, one.taxGroupId]);
    const before = await prices();

    await change(null, { price: { field: "sellingPrice", percent: 50 } });
    expect((await item("Bolt")).sellingPrice).toBe(15);
    expect(await prices()).toEqual(before);

    const { taxGroups } = await call("settings.getSettings");
    const taxGroupId = taxGroups.at(-1).id;
    const rows = (await list()).map((one) => ({ id: one.id, expectedVersion: one.version }));
    expect(await mutate("catalog.updateCatalogItems", { items: rows, set: { taxGroupId, isActive: false }, price: { field: "defaultPrice", percent: -10 } })).toEqual({ changed: 2 });
    expect(await prices()).toEqual([["Bolt M8", 10.8, false, taxGroupId], ["Fitting", 36, false, taxGroupId]]);
    expect((await item("Bolt")).sellingPrice).toBe(15);

    // An older change of the same prices waits for the newer one.
    const again = (await list()).map((one) => ({ id: one.id, expectedVersion: one.version }));
    await mutate("catalog.updateCatalogItems", { items: again, price: { field: "defaultPrice", percent: 50 } });
    const [newer, whole] = await history();
    expect(await mutate("activity.reverse", { id: whole.id })).toMatchObject({ reversed: false, blockers: [{ label: "Later change to the same values", count: 1 }] });
    await mutate("activity.reverse", { id: newer.id });

    expect(whole).toMatchObject({ entityType: "product_service_bulk", after: { changed: 2, default_price: "-10%", is_active: false } });
    expect(await mutate("activity.reverse", { id: whole.id })).toEqual({ reversed: true });
    expect(await prices()).toEqual(before);
    expect((await inspect(path)).all("SELECT count(*) AS n FROM activity_log WHERE entity_type = 'product_service' AND action = 'reverse'")).toEqual([{ n: 4 }]);
  });
});
