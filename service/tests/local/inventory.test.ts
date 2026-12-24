// Inventory on a fresh business file: categories, items with their item
// suppliers and mandatory location, stock movements and the low-stock list.
// Stock counts are in stock-counts.test.ts.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { call, mutate, stockOf, freshBusinessFile, inspect, versionOf, addLocation } from "./helpers";

/** A business file with a default location and a supplier, ready for inventory items. */
async function inventoryFile() {
  const file = await freshBusinessFile();
  const location = await mutate(file.service, "locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  const supplier = await mutate(file.service, "suppliers.upsertSupplier", { name: "Acme" });
  return { ...file, location, supplier };
}

describe("categories and items", () => {
  it("store an item's fields under the names the save and the read use", async () => {
    const { service, path } = await inventoryFile();
    const item = await mutate(service, "inventory.upsertInventoryItem", {
      sku: "SKU9", name: "Nut", description: "M6", unit: "box", costPrice: 1, sellingPrice: 2, notes: "Keep dry",
    });
    expect(item).toMatchObject({ name: "Nut", description: "M6", unit: "box", sellingPrice: 2, notes: "Keep dry" });
    const db = await inspect(path);
    expect(db.all("SELECT name, description, unit, selling_price, notes FROM inventory_items")).toEqual([
      { name: "Nut", description: "M6", unit: "box", selling_price: 2, notes: "Keep dry" },
    ]);
  });

  it("save a category and an item with its category, primary supplier, item suppliers and initial stock", async () => {
    const { service, supplier } = await inventoryFile();
    const category = await mutate(service, "inventory.upsertInventoryCategory", { name: "Engine", sortOrder: 1 });
    expect(category).toMatchObject({ name: "Engine", sortOrder: 1, itemCount: 0 });
    expect(category.id).toMatch(/^CTG-/);

    const item = await mutate(service, "inventory.upsertInventoryItem", {
      sku: "SKU1",
      name: "Bolt",
      categoryId: category.id,
      costPrice: 1.25,
      sellingPrice: 3.5,
      currentStock: 10,
      minimumStock: 2,
      primarySupplierId: supplier.id,
      suppliers: [{ supplierId: supplier.id, costPrice: 1.1, isPrimary: true }],
    });

    expect(item.id).toMatch(/^ITM-/);
    expect(item).toMatchObject({
      name: "Bolt",
      costPrice: 1.25,
      sellingPrice: 3.5,
      currentStock: 10,
      lowStock: false,
      categoryId: category.id,
      categoryName: "Engine",
      primarySupplierId: supplier.id,
      primarySupplierName: "Acme",
      suppliers: [{ supplierId: supplier.id, supplierName: "Acme", costPrice: 1.1, isPrimary: true }],
    });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toEqual(item);
    expect(await call(service, "inventory.listInventoryCategories")).toEqual([{ ...category, itemCount: 1 }]);
    expect((await call(service, "inventory.listStockMovements", { itemId: item.id })).map((m: any) => m.movementType)).toEqual([
      "initial",
    ]);
  });

  it("refuse a parent that would make a loop: the category itself or one of its subcategories", async () => {
    const { service } = await inventoryFile();
    const top = await mutate(service, "inventory.upsertInventoryCategory", { name: "Engine" });
    const middle = await mutate(service, "inventory.upsertInventoryCategory", { name: "Filters", parentId: top.id });
    const bottom = await mutate(service, "inventory.upsertInventoryCategory", { name: "Oil filters", parentId: middle.id });

    for (const parentId of [top.id, bottom.id]) {
      await expect(
        mutate(service, "inventory.upsertInventoryCategory", { id: top.id, expectedVersion: await versionOf(service, "inventory.listInventoryCategories", top.id), name: "Engine", parentId }),
      ).rejects.toMatchObject({ status: 409 });
    }
    // Moving a category under a sibling branch is no loop.
    const other = await mutate(service, "inventory.upsertInventoryCategory", { name: "Brakes" });
    await expect(
      mutate(service, "inventory.upsertInventoryCategory", { id: bottom.id, expectedVersion: await versionOf(service, "inventory.listInventoryCategories", bottom.id), name: "Oil filters", parentId: other.id }),
    ).resolves.toMatchObject({ parentId: other.id });
  });
});

/** An item "Bolt" with 10 in stock at the default location. */
async function boltFile() {
  const file = await inventoryFile();
  const item = await mutate(file.service, "inventory.upsertInventoryItem", {
    sku: "SKU1",
    name: "Bolt",
    costPrice: 1.25,
    currentStock: 10,
    minimumStock: 2,
  });
  return { ...file, item };
}

describe("stock movements", () => {
  it("move stock in and out, record stock before and after, and refuse taking out more than there is", async () => {
    const { service, path, item } = await boltFile();
    const move = (args: Record<string, unknown>) => mutate(service, "inventory.createStockMovement", { itemId: item.id, ...args });

    expect(await move({ movementType: "in", quantity: 5 })).toMatchObject({
      id: expect.stringMatching(/^MOV-/),
      movementType: "in",
      quantity: 5,
      stockBefore: 10,
      stockAfter: 15,
      unitCost: 1.25,
      referenceType: "manual",
    });
    expect(await move({ movementType: "out", quantity: 3 })).toMatchObject({ quantity: -3, stockAfter: 12 });
    await expect(move({ movementType: "out", quantity: 100 })).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/^Insufficient stock for "/),
    });
    // A movement without a type was once stored with an empty one.
    await expect(move({ quantity: 1 })).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    // A source a record note cannot word (shared STOCK_REFERENCE_TYPES) is refused.
    await expect(move({ movementType: "in", quantity: 1, referenceType: "gift" })).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });

    expect(await stockOf(service, item.id)).toBe(12);
    const db = await inspect(path);
    expect(db.all("SELECT movement_type, quantity, stock_after FROM inventory_stock_movements ORDER BY rowid")).toEqual([
      { movement_type: "initial", quantity: 10, stock_after: 10 },
      { movement_type: "in", quantity: 5, stock_after: 15 },
      { movement_type: "out", quantity: -3, stock_after: 12 },
    ]);
  });

  it("are not applied twice: a repeated client mutation id creates no second movement", async () => {
    const { service, path, item } = await boltFile();
    const args = { itemId: item.id, movementType: "in", quantity: 5 };

    const first = await call(service, "inventory.createStockMovement", { ...args, clientMutationId: "cmid-move" });
    expect(await call(service, "inventory.createStockMovement", { ...args, clientMutationId: "cmid-move" })).toEqual(first);
    await mutate(service, "inventory.createStockMovement", args);

    expect(await stockOf(service, item.id)).toBe(20);
    const db = await inspect(path);
    expect(db.all("SELECT movement_type, stock_after FROM inventory_stock_movements ORDER BY rowid")).toEqual([
      { movement_type: "initial", stock_after: 10 },
      { movement_type: "in", stock_after: 15 },
      { movement_type: "in", stock_after: 20 },
    ]);
  });
});

describe("the low-stock list", () => {
  it("returns active items that track stock and sit at or below their reorder point", async () => {
    const { service } = await boltFile(); // 10 in stock, reorder point 2
    const add = (name: string, args: Record<string, unknown>) =>
      mutate(service, "inventory.upsertInventoryItem", { sku: name.toUpperCase(), name, ...args });
    await add("Washer", { currentStock: 0, minimumStock: 5 });
    await add("Nut", { currentStock: 2, minimumStock: 2 });
    await add("Label", { currentStock: 0, minimumStock: 5, trackStock: false });
    await add("Old gasket", { currentStock: 0, minimumStock: 5, status: "inactive" });

    const low = await call(service, "inventory.listLowStockItems");
    expect(low.map((i: any) => [i.name, i.lowStock]).sort()).toEqual([
      ["Nut", true],
      ["Washer", true],
    ]);
  });
});

describe("the location", () => {
  it("of a new item is the default when none is given; an explicit one wins and an edit without one keeps it", async () => {
    const { service, location } = await inventoryFile();
    const store = await addLocation(service, "Downtown Store", "store");
    const save = (args: Record<string, unknown>) =>
      mutate(service, "inventory.upsertInventoryItem", { sku: "W1", name: "Widget", ...args });

    expect(await save({})).toMatchObject({ locationId: location.publicId });
    const placed = await save({ sku: "G1", name: "Gadget", locationId: store.publicId });
    expect(placed).toMatchObject({ locationId: store.publicId });
    expect(await save({ id: placed.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", placed.id), sku: "G1", name: "Gadget 2" })).toMatchObject({ locationId: store.publicId });
  });

  it("is required: a business file with no location refuses a new item", async () => {
    const { service, path } = await freshBusinessFile();

    await expect(
      mutate(service, "inventory.upsertInventoryItem", { sku: "W1", name: "Widget" }),
    ).rejects.toMatchObject({ status: 400, message: "Location is required" });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_items")).toEqual([{ n: 0 }]);
  });
});

describe("quantities and costs", () => {
  it("are stored rounded to 3 and 2 decimals", async () => {
    const { service, path, supplier } = await inventoryFile();
    const item = await mutate(service, "inventory.upsertInventoryItem", {
      sku: "R1",
      name: "Rounded",
      costPrice: 2.675,
      currentStock: 1.23456,
      minimumStock: 0.0005,
      suppliers: [{ supplierId: supplier.id, costPrice: 1.005, minimumOrderQty: 2.0005 }],
    });
    await mutate(service, "inventory.createStockMovement", {
      itemId: item.id,
      movementType: "in",
      quantity: 0.1004,
      unitCost: 0.125,
    });

    const db = await inspect(path);
    expect(db.all("SELECT cost_price, current_stock, minimum_stock FROM inventory_items")).toEqual([
      { cost_price: 2.68, current_stock: 1.335, minimum_stock: 0.001 },
    ]);
    expect(db.all("SELECT cost_price, minimum_order_qty FROM inventory_item_suppliers")).toEqual([
      { cost_price: 1.01, minimum_order_qty: 2.001 },
    ]);
    expect(db.all("SELECT quantity, stock_before, stock_after, unit_cost FROM inventory_stock_movements ORDER BY rowid")).toEqual([
      { quantity: 1.235, stock_before: 0, stock_after: 1.235, unit_cost: 2.68 },
      { quantity: 0.1, stock_before: 1.235, stock_after: 1.335, unit_cost: 0.13 },
    ]);
  });
});

describe("an item's preferred supplier", () => {
  /** The item's preferred supplier and its links in the form's order: whose, their code, preferred or not. */
  async function boltFrom(codes: (acme: string, bolts: string) => Array<Record<string, unknown>>) {
    const { service, supplier: acme } = await inventoryFile();
    const bolts = await mutate(service, "suppliers.upsertSupplier", { name: "Bolts Ltd" });
    const fields = { sku: "SKU1", name: "Bolt", costPrice: 1, primarySupplierId: acme.id };
    const { id } = await mutate(service, "inventory.upsertInventoryItem", { ...fields, suppliers: codes(acme.id, bolts.id) } as never);
    const item = async () => (await call(service, "inventory.getInventoryItem", { id }))!;
    return {
      service, acme, bolts, id,
      links: async () => (await item()).suppliers!.map((link: any) => [link.supplierName, link.supplierSku, link.isPrimary]),
      /** A save without the links, as an agent's, which cannot send them. */
      save: async (change: object) => mutate(service, "inventory.upsertInventoryItem", { ...fields, id, expectedVersion: (await item()).version, ...change } as never),
      undoLast: async () => mutate(service, "activity.reverse", { id: (await call(service, "activity.list", {})).entries.find((entry: any) => entry.action !== "reverse" && !entry.reversedAt)!.id }),
    };
  }
  const both = (acme: string, bolts: string) => [{ supplierId: acme, supplierSku: "A", isPrimary: true }, { supplierId: bolts, supplierSku: "B", isPrimary: false }];

  it("is the one the item names, whoever changed it: its link follows, and so does the undo", async () => {
    const { bolts, links, save, undoLast } = await boltFrom(both);
    await save({ primarySupplierId: bolts.id });
    expect(await links()).toEqual([["Bolts Ltd", "B", true], ["Acme", "A", false]]);
    await undoLast();
    expect(await links()).toEqual([["Acme", "A", true], ["Bolts Ltd", "B", false]]);
  });

  it("stays the one named since when an older one comes back from its deletion", async () => {
    const { service, acme, bolts, links, save } = await boltFrom(both);
    await mutate(service, "suppliers.deleteSupplier", { id: acme.id, cascade: true });
    const deletion = (await call(service, "activity.list", {})).entries[0]!;
    await save({ primarySupplierId: bolts.id });
    await mutate(service, "activity.reverse", { id: deletion.id });
    expect(await links()).toEqual([["Bolts Ltd", "B", true], ["Acme", "A", false]]);
  });

  it("linked under two codes, is preferred under the one chosen, also after an undo of something else", async () => {
    const { save, links, undoLast } = await boltFrom((acme) => [{ supplierId: acme, supplierSku: "BOX-100" }, { supplierId: acme, supplierSku: "SINGLE", isPrimary: true }]);
    const chosen = [["Acme", "SINGLE", true], ["Acme", "BOX-100", false]];
    expect(await links()).toEqual(chosen);
    await save({ name: "Bolt M8" });
    await undoLast();
    expect(await links()).toEqual(chosen);
  });
});

describe("deleting an inventory item", () => {
  it("removes it with its item suppliers and movements and records it in History", async () => {
    const { service, path, supplier } = await inventoryFile();
    const item = await mutate(service, "inventory.upsertInventoryItem", {
      sku: "SKU1",
      name: "Bolt",
      currentStock: 10,
      suppliers: [{ supplierId: supplier.id, isPrimary: true }],
    });

    expect(await mutate(service, "inventory.deleteInventoryItem", { id: item.id })).toEqual({ success: true });

    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toBeNull();
    expect(await call(service, "inventory.listInventoryItems")).toEqual([]);
    const db = await inspect(path);
    expect(
      db.all(`SELECT 'item' AS row, deleted_at IS NOT NULL AS deleted FROM inventory_items
              UNION ALL SELECT 'supplier', deleted_at IS NOT NULL FROM inventory_item_suppliers
              UNION ALL SELECT 'movement', deleted_at IS NOT NULL FROM inventory_stock_movements`),
    ).toEqual([
      { row: "item", deleted: 1 },
      { row: "supplier", deleted: 1 },
      { row: "movement", deleted: 1 },
    ]);
    expect(
      db.all("SELECT action, change_source FROM activity_log WHERE entity_type = 'inventory_item' ORDER BY rowid"),
    ).toEqual([
      { action: "create", change_source: "desktop" },
      { action: "delete", change_source: "desktop" },
    ]);
  });
});

describe("an item's stock", () => {
  it("is never changed by editing the item, and an edit that leaves it out keeps it", async () => {
    const { service, item } = await boltFile();
    const edit = async (extra: Record<string, unknown>) =>
      mutate(service, "inventory.upsertInventoryItem", { id: item.id, sku: "SKU1", name: "Bolt", expectedVersion: await versionOf(service, "inventory.getInventoryItem", item.id), ...extra });

    await expect(edit({ currentStock: 12 })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("with a stock movement or a count") });
    expect(await edit({ name: "Bolt M8" })).toMatchObject({ name: "Bolt M8", currentStock: 10 });
  });

  it("moves only by a quantity: above zero where the type says which way, any but zero for a correction", async () => {
    const { service, item } = await boltFile();
    const move = (movementType: string, quantity?: number) => mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType, quantity });

    for (const [type, quantity] of [["in", undefined], ["in", 0], ["in", -3], ["damaged", -1], ["adjustment", 0]] as const) {
      await expect(move(type, quantity)).rejects.toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [expect.objectContaining({ field: "quantity" })] } });
    }
    expect(await stockOf(service, item.id)).toBe(10);
    await move("adjustment", -4);
    expect(await stockOf(service, item.id)).toBe(6);
  });
});

describe("inventory changes in History", () => {
  type Entry = { id: string; action: string; entityType: string; changeSource: string; reversible: boolean };
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Entry[])
      .filter((e) => e.entityType === "inventory_item")
      .reverse(); // oldest first
  const undo = (service: LocalService, id: string) => mutate(service, "activity.reverse", { id });

  it("undo a stock change with a compensating movement, never by rewriting stock history", async () => {
    const { service, path, item } = await boltFile(); // 10 in stock
    await service.dispatch(
      "inventory.createStockMovement",
      { itemId: item.id, movementType: "out", quantity: 4, clientMutationId: crypto.randomUUID() },
      "mcp:Test agent",
    );
    const [, moved] = await history(service);
    expect(moved).toMatchObject({ action: "update", changeSource: "mcp:Test agent", reversible: true });

    expect(await undo(service, moved.id)).toEqual({ reversed: true });

    expect(await stockOf(service, item.id)).toBe(10);
    const db = await inspect(path);
    expect(
      db.all("SELECT movement_type, quantity, stock_before, stock_after, unit_cost, reference_type, reference_id FROM inventory_stock_movements ORDER BY rowid"),
    ).toEqual([
      { movement_type: "initial", quantity: 10, stock_before: 0, stock_after: 10, unit_cost: 1.25, reference_type: "manual", reference_id: null },
      { movement_type: "out", quantity: -4, stock_before: 10, stock_after: 6, unit_cost: 1.25, reference_type: "manual", reference_id: null },
      { movement_type: "adjustment", quantity: 4, stock_before: 6, stock_after: 10, unit_cost: 1.25, reference_type: "reversal", reference_id: moved.id },
    ]);
    // The source is the reference; the window words it (record-source.ts), so no note is stored.
    expect(db.all("SELECT public_id, notes FROM inventory_stock_movements WHERE reference_type = 'reversal'")[0]).toMatchObject({
      public_id: expect.stringMatching(/^MOV-/),
      notes: null,
    });
    expect((await history(service)).map((e) => [e.action, e.changeSource])).toEqual([
      ["create", "desktop"],
      ["update", "mcp:Test agent"],
      ["reverse", "desktop"],
    ]);
  });

  it("undo an edit, and leave the stock as its movements left it", async () => {
    const { service, path, item } = await boltFile();
    await mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "in", quantity: 5 }); // 15
    await mutate(service, "inventory.upsertInventoryItem", { id: item.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", item.id), sku: "SKU1", name: "Bolt M8", minimumStock: 2 });
    const edit = (await history(service)).at(-1)!;

    expect(await undo(service, edit.id)).toEqual({ reversed: true });

    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ name: "Bolt", currentStock: 15 });
    const db = await inspect(path);
    expect(db.all("SELECT quantity, stock_after FROM inventory_stock_movements WHERE reference_type = 'reversal'")).toEqual([]);
  });

  it("undo a creation and a deletion", async () => {
    const { service, item } = await boltFile();
    await mutate(service, "inventory.deleteInventoryItem", { id: item.id });
    const [created, deleted] = await history(service);

    expect(await undo(service, deleted.id)).toEqual({ reversed: true });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ name: "Bolt", currentStock: 10 });
    expect(await undo(service, created.id)).toEqual({ reversed: true });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toBeNull();
  });

  it("refuse to take out stock an undo would need, and change nothing", async () => {
    const { service, path, item } = await boltFile();
    await mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "in", quantity: 5 }); // 15
    const added = (await history(service)).at(-1)!;
    await mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "out", quantity: 14 }); // 1

    await expect(undo(service, added.id)).rejects.toMatchObject({
      message: expect.stringContaining('Insufficient stock for "Bolt"'),
    });

    expect(await stockOf(service, item.id)).toBe(1);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements WHERE reference_type = 'reversal'")).toEqual([{ n: 0 }]);
  });
});
