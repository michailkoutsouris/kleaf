// Importing catalog items from a file (spec stories 115, 116, 118 and 119).
// The owner decides whether each item is a product or a service, from a
// mapped column or one choice for the whole file; the classification code is
// optional and never changes that type. Every item gets a location: the one a
// mapped column names, else the default location.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

function client(service: LocalService) {
  const call = (name: string, args: Record<string, unknown> = {}) => service.dispatch(name, args, "desktop") as Promise<any>;
  const mutate = (name: string, args: Record<string, unknown>) => call(name, { clientMutationId: crypto.randomUUID(), ...args });
  return {
    call,
    mutate,
    preview: (args: Record<string, unknown>) => call("catalog.getImportPreview", args),
    importRows: (args: Record<string, unknown>) => mutate("catalog.importCatalogItems", args),
  };
}

const count = async (path: string, table: string) => (await inspect(path)).all(`SELECT count(*) AS n FROM ${table}`)[0].n;

/** A business file with a default location (Central Warehouse) and a second one (Downtown Store, code STR-01). */
async function catalogFile() {
  const file = await freshBusinessFile();
  const { mutate } = client(file.service);
  const warehouse = await mutate("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  const store = await mutate("locations.upsertLocation", { name: "Downtown Store", type: "store", code: "STR-01" });
  return { ...file, warehouse, store };
}

describe("catalog import preview", () => {
  it("takes each item's type from its column, keeps the classification code without letting it change the type, and writes nothing", async () => {
    const { service, path, warehouse, store } = await catalogFile();
    const { preview } = client(service);

    const result = await preview({
      rows: [
        ["Boxed software", "Product", "62", "49,90", "downtown store"],
        ["Gift wrapping", "service", "", "2.5", ""],
        ["Spark plug", "PRODUCT", "", "", "STR-01"],
      ],
      mapping: { name: 0, itemType: 1, categoryCode: 2, defaultPrice: 3, location: 4 },
    });

    expect(result.errors).toEqual([]);
    expect(result.records).toEqual([
      expect.objectContaining({ row: 2, name: "Boxed software", itemType: "product", categoryCode: "62", defaultPrice: 49.9, locationId: store.publicId, locationName: "Downtown Store" }),
      expect.objectContaining({ row: 3, name: "Gift wrapping", itemType: "service", categoryCode: null, defaultPrice: 2.5, locationId: warehouse.publicId }),
      expect.objectContaining({ row: 4, name: "Spark plug", itemType: "product", defaultPrice: 0, locationId: store.publicId }),
    ]);
    expect(await count(path, "products_services")).toBe(0);
    expect(await count(path, "mutation_receipts WHERE operation_name LIKE 'catalog.%'")).toBe(0);
    expect(await count(path, "activity_log WHERE entity_type <> 'location'")).toBe(0);
  });

  it("gives every item the type the owner chose for the whole file when no type column is mapped", async () => {
    const { service } = await catalogFile();
    const { preview } = client(service);

    const result = await preview({ rows: [["Haircut", "9602"], ["Beard trim", ""]], mapping: { name: 0, categoryCode: 1 }, itemType: "service" });

    expect(result.errors).toEqual([]);
    expect(result.records.map((r: { itemType: string }) => r.itemType)).toEqual(["service", "service"]);
  });

  it("lists each row that can't be imported with its row number, field and reason, and creates no location", async () => {
    const { service, path, warehouse } = await catalogFile();
    const { call, mutate, preview } = client(service);
    await mutate("catalog.upsertCatalogItem", { customName: "Oil change", itemType: "service", manualTemplate: { templateName: "Oil change" } });

    const result = await preview({
      rows: [
        ["Brake pads", "product", "", ""],
        ["", "product", "", ""], // no name
        ["Wheel bolts", "gadget", "", ""], // not a product or a service
        ["Wiper blades", "", "", ""], // no type, and no choice for the whole file
        ["Air filter", "product", "Moon Base", ""], // no location has that name
        ["Battery", "product", "", "cheap"], // not a price
        ["Brake pads", "product", "", ""], // twice in the file
        ["Oil change", "service", "", ""], // already in the catalog
      ],
      mapping: { name: 0, itemType: 1, location: 2, defaultPrice: 3 },
    });

    expect(result.records.map((r: { row: number }) => r.row)).toEqual([2]);
    expect(result.errors).toEqual([
      { row: 3, field: "name", message: "Name is required" },
      { row: 4, field: "itemType", message: "Type must be product or service" },
      { row: 5, field: "itemType", message: "Choose whether this item is a product or a service" },
      { row: 6, field: "location", message: "No location has this name or code" },
      { row: 7, field: "defaultPrice", message: "Price must be a number of 0 or more" },
      { row: 8, field: "name", message: "This item is in the file more than once" },
      { row: 9, field: "name", message: "This item is already in the catalog" },
    ]);
    expect((await call("locations.listLocations")).map((l: { publicId: string }) => l.publicId)).toContain(warehouse.publicId);
    expect(await count(path, "locations")).toBe(2);
  });
});

const ROWS = [
  ["Brake pads", "product", "62", "35"],
  ["Wheel alignment", "service", "", "40"],
  ["Spark plug", "product", "", "7.5"],
];
const MAPPING = { name: 0, itemType: 1, categoryCode: 2, defaultPrice: 3 };

describe("catalog import", () => {
  it("creates every row as a catalog item at the default location, each in History", async () => {
    const { service, path, warehouse } = await catalogFile();
    const { call, importRows } = client(service);

    const result = await importRows({ rows: ROWS, mapping: MAPPING, fileName: "catalog.csv" });

    expect(result).toEqual({ imported: 3, publicIds: [expect.any(String), expect.any(String), expect.any(String)] });
    const listed = await Promise.all(
      (await call("catalog.listCatalogItems")).map((i: { id: string }) => call("catalog.getCatalogItem", { id: i.id })),
    );
    expect(
      listed
        .map((i: Record<string, unknown>) => [i.customName, i.itemType, i.categoryCode, i.defaultPrice, i.locationId])
        .sort(),
    ).toEqual([
      ["Brake pads", "product", "62", 35, warehouse.publicId],
      ["Spark plug", "product", "", 7.5, warehouse.publicId],
      ["Wheel alignment", "service", "", 40, warehouse.publicId],
    ]);
    const { entries } = await call("activity.list");
    expect(entries.slice(0, 4).map((e: Record<string, unknown>) => [e.action, e.entityType, e.entityLabel, e.changeSource])).toEqual([
      ["create", "catalog_import", "catalog.csv", "desktop"],
      ["create", "product_service", "Spark plug", "desktop"],
      ["create", "product_service", "Wheel alignment", "desktop"],
      ["create", "product_service", "Brake pads", "desktop"],
    ]);
    expect(await count(path, "mutation_receipts WHERE operation_name = 'catalog.importCatalogItems'")).toBe(1);
  });

  it("imports nothing when any row fails the checks, and reports those rows", async () => {
    const { service, path } = await catalogFile();
    const { importRows } = client(service);

    await expect(importRows({ rows: [...ROWS, ["Mystery", "", "", ""]], mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_ROWS_INVALID",
      details: { errors: [{ row: 5, field: "itemType", message: "Choose whether this item is a product or a service" }] },
    });
    expect(await count(path, "products_services")).toBe(0);
  });

  it("is all or nothing: a failure while writing a late row leaves no imported item", async () => {
    const { service, path } = await catalogFile();
    const { importRows } = client(service);
    const rows = Array.from({ length: 40 }, (_, i) => [`Item ${i + 1}`, "product", "", "1"]);
    (await inspect(path, { writable: true })).run(
      `CREATE TRIGGER fail_late_row BEFORE INSERT ON products_services WHEN NEW.custom_name = 'Item 39'
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
    );

    await expect(importRows({ rows, mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_FAILED",
      details: { errors: [{ row: 40, field: null, message: "This row couldn't be saved." }] },
    });
    expect(await count(path, "products_services")).toBe(0);
    expect(await count(path, "product_service_templates")).toBe(0);
    expect(await count(path, "activity_log WHERE entity_type <> 'location'")).toBe(0);
  });

  it("returns the same result for a repeated client mutation id without duplicate items", async () => {
    const { service, path } = await catalogFile();
    const { importRows } = client(service);
    const args = { rows: ROWS, mapping: MAPPING, clientMutationId: "catalog-import-1" };

    const first = await importRows(args);
    const repeated = await importRows(args);

    expect(repeated).toEqual(first);
    expect(await count(path, "products_services")).toBe(3);
    expect(await count(path, "activity_log WHERE entity_type <> 'location'")).toBe(4);
  });

  it("is undone from History as one: every item it created goes, nothing else", async () => {
    const { service } = await catalogFile();
    const { call, mutate, importRows } = client(service);
    await mutate("catalog.upsertCatalogItem", { customName: "Kept item", itemType: "service", manualTemplate: { templateName: "Kept item" } });
    await importRows({ rows: ROWS, mapping: MAPPING });
    const [importEntry] = (await call("activity.list")).entries;
    expect(importEntry).toMatchObject({ entityType: "catalog_import", reversible: true });

    expect(await mutate("activity.reverse", { id: importEntry.id })).toEqual({ reversed: true });

    expect((await call("catalog.listCatalogItems")).map((i: { customName: string }) => i.customName)).toEqual(["Kept item"]);
  });
});
