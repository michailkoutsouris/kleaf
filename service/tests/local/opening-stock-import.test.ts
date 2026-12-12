// Importing opening stock levels from a file (spec stories 115-119): each row
// is an inventory item by its SKU at its location (the one a mapped column
// names, else the default), created when there is none, and its stock is
// recorded as exactly one initial stock movement, so stock levels and stock
// history agree from day one. An item that already has stock movements is
// refused, never overwritten.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, versionOf } from "./helpers";

function client(service: LocalService) {
  const call = (name: string, args: Record<string, unknown> = {}) => service.dispatch(name, args, "desktop") as Promise<any>;
  const mutate = (name: string, args: Record<string, unknown>) => call(name, { clientMutationId: crypto.randomUUID(), ...args });
  return {
    call,
    mutate,
    preview: (args: Record<string, unknown>) => call("inventory.getOpeningStockImportPreview", args),
    importRows: (args: Record<string, unknown>) => mutate("inventory.importOpeningStock", args),
    /** Every live item as [sku, location, stock], and its movements as [type, quantity, before, after]. */
    stock: async () => {
      const items = await call("inventory.listInventoryItems");
      return Promise.all(
        items.map(async (item: { id: string; sku: string; locationId: string; currentStock: number }) => ({
          sku: item.sku,
          locationId: item.locationId,
          stock: item.currentStock,
          movements: (await call("inventory.listStockMovements", { itemId: item.id })).map(
            (m: { movementType: string; quantity: number; stockBefore: number; stockAfter: number }) => [
              m.movementType,
              m.quantity,
              m.stockBefore,
              m.stockAfter,
            ],
          ),
        })),
      );
    },
  };
}

const count = async (path: string, table: string) => (await inspect(path)).all(`SELECT count(*) AS n FROM ${table}`)[0].n;

/** A business file with a default location (Central Warehouse) and a second one (Downtown Store, code STR-01). */
async function stockFile() {
  const file = await freshBusinessFile();
  const { mutate } = client(file.service);
  const warehouse = await mutate("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  const store = await mutate("locations.upsertLocation", { name: "Downtown Store", type: "store", code: "STR-01" });
  return { ...file, warehouse, store };
}

const ROWS = [
  ["BOLT-1", "Bolt", "120", "0.25"],
  ["NUT-1", "Nut", "300", ""],
  ["WASHER-1", "Washer", "12,5", "0.1"],
];
const MAPPING = { sku: 0, name: 1, quantity: 2, costPrice: 3 };

describe("opening stock import preview", () => {
  it("maps each field to its column, places each item at its location and writes nothing", async () => {
    const { service, path, warehouse, store } = await stockFile();
    const { preview } = client(service);

    const result = await preview({
      rows: [
        ["BOLT-1", "Bolt", "120", "Downtown Store"],
        ["NUT-1", "Nut", "300", ""],
      ],
      mapping: { sku: 0, name: 1, quantity: 2, location: 3 },
    });

    expect(result.errors).toEqual([]);
    expect(result.records).toEqual([
      expect.objectContaining({ row: 2, sku: "BOLT-1", name: "Bolt", quantity: 120, locationId: store.publicId, locationName: "Downtown Store", itemId: null }),
      expect.objectContaining({ row: 3, sku: "NUT-1", name: "Nut", quantity: 300, locationId: warehouse.publicId, itemId: null }),
    ]);
    expect(await count(path, "inventory_items")).toBe(0);
    expect(await count(path, "inventory_stock_movements")).toBe(0);
    expect(await count(path, "mutation_receipts WHERE operation_name LIKE 'inventory.%'")).toBe(0);
  });

  it("lists each row that can't be imported with its row number, field and reason", async () => {
    const { service, path } = await stockFile();
    const { mutate, preview } = client(service);
    // Already stocked through a movement: its opening stock can't be imported over it.
    await mutate("inventory.upsertInventoryItem", { sku: "GEAR-1", name: "Gear", currentStock: 5 });

    const result = await preview({
      rows: [
        ["BOLT-1", "Bolt", "120", ""],
        ["", "No SKU", "1", ""], // no SKU
        ["NUT-1", "Nut", "", ""], // no quantity
        ["PIN-1", "Pin", "-3", ""], // not 0 or more
        ["CLIP-1", "", "4", ""], // a new item needs a name
        ["SPRING-1", "Spring", "4", "Moon Base"], // no location has that name
        ["GEAR-1", "Gear", "9", ""], // already has stock movements
        ["BOLT-1", "Bolt again", "1", "central warehouse"], // the same item twice
      ],
      mapping: { sku: 0, name: 1, quantity: 2, location: 3 },
    });

    expect(result.records.map((r: { row: number }) => r.row)).toEqual([2]);
    expect(result.errors).toEqual([
      { row: 3, field: "sku", message: "SKU is required" },
      { row: 4, field: "quantity", message: "Quantity is required" },
      { row: 5, field: "quantity", message: "Quantity must be a number of 0 or more" },
      { row: 6, field: "name", message: "Item name is required for a new item" },
      { row: 7, field: "location", message: "No location has this name or code" },
      { row: 8, field: "sku", message: "This item already has stock movements, so its stock is left as it is" },
      { row: 9, field: "sku", message: "This item is in the file more than once" },
    ]);
    expect(await count(path, "locations")).toBe(2);
  });
});

describe("opening stock import", () => {
  it("records each row as exactly one initial stock movement, so stock levels equal the imported quantities", async () => {
    const { service, path, warehouse } = await stockFile();
    const { call, importRows, stock } = client(service);

    const result = await importRows({ rows: ROWS, mapping: MAPPING, fileName: "stock.xlsx" });

    expect(result).toEqual({ imported: 3, publicIds: [expect.stringMatching(/^ITM-/), expect.any(String), expect.any(String)] });
    expect((await stock()).sort((l, r) => l.sku.localeCompare(r.sku))).toEqual([
      { sku: "BOLT-1", locationId: warehouse.publicId, stock: 120, movements: [["initial", 120, 0, 120]] },
      { sku: "NUT-1", locationId: warehouse.publicId, stock: 300, movements: [["initial", 300, 0, 300]] },
      { sku: "WASHER-1", locationId: warehouse.publicId, stock: 12.5, movements: [["initial", 12.5, 0, 12.5]] },
    ]);
    expect((await call("inventory.getInventoryItem", { id: result.publicIds[0] })).costPrice).toBe(0.25);
    const { entries } = await call("activity.list");
    expect(entries.slice(0, 4).map((e: Record<string, unknown>) => [e.action, e.entityType, e.entityLabel, e.changeSource])).toEqual([
      ["create", "opening_stock_import", "stock.xlsx", "desktop"],
      ["create", "inventory_item", "Washer", "desktop"],
      ["create", "inventory_item", "Nut", "desktop"],
      ["create", "inventory_item", "Bolt", "desktop"],
    ]);
    expect(await count(path, "inventory_stock_movements")).toBe(3);
    // The movements keep their source (an import) and no words: the window words it "Opening stock".
    expect((await inspect(path)).all("SELECT DISTINCT reference_type, notes FROM inventory_stock_movements")).toEqual([{ reference_type: "import", notes: null }]);
  });

  it("records the opening stock of an existing item that has no stock movements yet, at its location", async () => {
    const { service, store } = await stockFile();
    const { mutate, importRows, stock } = client(service);
    const saved = await mutate("inventory.upsertInventoryItem", { sku: "BOLT-1", name: "Bolt", locationId: store.publicId });
    // Typed in by hand, without a movement.
    await mutate("inventory.upsertInventoryItem", { id: saved.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", saved.id), sku: "BOLT-1", name: "Bolt", currentStock: 4 });

    await importRows({ rows: [["BOLT-1", "", "20", "STR-01"]], mapping: { sku: 0, name: 1, quantity: 2, location: 3 } });

    // The movement holds the change it made, like every stock movement.
    expect(await stock()).toEqual([
      { sku: "BOLT-1", locationId: store.publicId, stock: 20, movements: [["initial", 16, 4, 20]] },
    ]);
  });

  it("refuses the whole file when a row's item already has stock movements, and leaves that stock as it was", async () => {
    const { service, path } = await stockFile();
    const { mutate, importRows, stock } = client(service);
    await mutate("inventory.upsertInventoryItem", { sku: "NUT-1", name: "Nut", currentStock: 7 });

    await expect(importRows({ rows: ROWS, mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_ROWS_INVALID",
      details: {
        errors: [{ row: 3, field: "sku", message: "This item already has stock movements, so its stock is left as it is" }],
      },
    });
    expect((await stock()).map(({ sku, stock, movements }) => [sku, stock, movements.length])).toEqual([["NUT-1", 7, 1]]);
    expect(await count(path, "inventory_stock_movements")).toBe(1);
  });

  it("refuses a serial/lot-tracked item, whose stock enters only with serial or lot detail", async () => {
    const { service } = await stockFile();
    const { mutate, preview } = client(service);
    await mutate("inventory.upsertInventoryItem", { sku: "NUT-1", name: "Nut", trackingMode: "serial" });

    const result = await preview({ rows: ROWS, mapping: MAPPING });

    expect(result.errors).toEqual([
      expect.objectContaining({ row: 3, field: "sku", message: "This item is serial/lot-tracked, so its stock is left as it is" }),
    ]);
  });

  it("is all or nothing: a failure while writing a late row leaves no item and no stock movement", async () => {
    const { service, path } = await stockFile();
    const { importRows } = client(service);
    const rows = Array.from({ length: 40 }, (_, i) => [`SKU-${i + 1}`, `Item ${i + 1}`, "5", ""]);
    // Injected at the database: the 39th row's stock movement fails after 38 rows were written.
    (await inspect(path, { writable: true })).run(
      `CREATE TRIGGER fail_late_row BEFORE INSERT ON inventory_stock_movements
       WHEN (SELECT sku FROM inventory_items WHERE public_id = NEW.inventory_item_id) = 'SKU-39'
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
    );

    await expect(importRows({ rows, mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_FAILED",
      details: { errors: [{ row: 40, field: null, message: "This row couldn't be saved." }] },
    });
    expect(await count(path, "inventory_items")).toBe(0);
    expect(await count(path, "inventory_stock_movements")).toBe(0);
    expect(await count(path, "activity_log WHERE entity_type <> 'location'")).toBe(0);
  });

  it("returns the same result for a repeated client mutation id without duplicate items or stock movements", async () => {
    const { service, path } = await stockFile();
    const { importRows, stock } = client(service);
    const args = { rows: ROWS, mapping: MAPPING, clientMutationId: "opening-stock-1" };

    const first = await importRows(args);
    const repeated = await importRows(args);

    expect(repeated).toEqual(first);
    expect((await stock()).map(({ stock, movements }) => [stock, movements.length]).sort()).toEqual([
      [12.5, 1],
      [120, 1],
      [300, 1],
    ]);
    expect(await count(path, "inventory_items")).toBe(3);
    expect(await count(path, "inventory_stock_movements")).toBe(3);
  });
});

describe("undoing an opening stock import from History", () => {
  it("removes its stock movements and returns every stock level to what it was before", async () => {
    const { service } = await stockFile();
    const { call, mutate, importRows, stock } = client(service);
    const kept = await mutate("inventory.upsertInventoryItem", { sku: "KEPT-1", name: "Kept", currentStock: 2 });
    const existing = await mutate("inventory.upsertInventoryItem", { sku: "BOLT-1", name: "Bolt" });
    await mutate("inventory.upsertInventoryItem", { id: existing.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", existing.id), sku: "BOLT-1", name: "Bolt", currentStock: 4 });
    const before = await stock();

    await importRows({ rows: ROWS, mapping: MAPPING });
    const [importEntry] = (await call("activity.list")).entries;
    expect(importEntry).toMatchObject({ entityType: "opening_stock_import", reversible: true });
    expect(await call("activity.reverseAnalyze", { id: importEntry.id })).toMatchObject({ canReverse: true, blockers: [] });
    expect(await mutate("activity.reverse", { id: importEntry.id })).toEqual({ reversed: true });

    // The items the import created are gone; Bolt is back at 4 with no movement; Kept is untouched.
    expect(await stock()).toEqual(before);
    expect((await call("inventory.getInventoryItem", { id: kept.id })).currentStock).toBe(2);
    expect(await call("inventory.listStockMovements")).toHaveLength(1);
  });

  it("refuses while a later stock movement changed an imported item's stock, and changes nothing", async () => {
    const { service } = await stockFile();
    const { call, mutate, importRows, stock } = client(service);
    const { publicIds } = await importRows({ rows: ROWS, mapping: MAPPING });
    await mutate("inventory.createStockMovement", { itemId: publicIds[0], movementType: "out", quantity: 20 });
    const before = await stock();
    const importEntry = (await call("activity.list")).entries.find((e: { entityType: string }) => e.entityType === "opening_stock_import");

    const blockers = [{ label: "stock movement", count: 1 }];
    expect(await call("activity.reverseAnalyze", { id: importEntry.id })).toMatchObject({ canReverse: false, blockers });
    expect(await mutate("activity.reverse", { id: importEntry.id })).toEqual({ reversed: false, blockers, reason: "blocked" });
    expect(await stock()).toEqual(before);
  });
});
