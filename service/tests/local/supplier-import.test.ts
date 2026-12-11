// Importing suppliers from a file (spec stories 115, 116, 118 and 119): the
// wizard sends the file's rows and the chosen column mapping; the local
// service checks each row as a supplier save is checked, previews them
// without writing, then imports them all or none.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

function client(service: LocalService) {
  const call = (name: string, args: Record<string, unknown> = {}) => service.dispatch(name, args, "desktop") as Promise<any>;
  return {
    call,
    preview: (args: Record<string, unknown>) => call("inventory.getSupplierImportPreview", args),
    importRows: (args: Record<string, unknown>) =>
      call("inventory.importSuppliers", { clientMutationId: crypto.randomUUID(), ...args }),
  };
}

const count = async (path: string, table: string) => (await inspect(path)).all(`SELECT count(*) AS n FROM ${table}`)[0].n;

describe("supplier import preview", () => {
  it("maps each field to its chosen column, normalizes country and phone like the supplier form, and writes nothing", async () => {
    const { service, path } = await freshBusinessFile();
    const { preview } = client(service);

    const result = await preview({
      rows: [
        ["Acme Parts", "Orders@Acme.example", "Greece", "210 123 4567", "Ignored: notes are not mapped"],
        ["Nordic Tools", "", "SE", "", ""],
      ],
      mapping: { name: 0, email: 1, country: 2, phone: 3 },
    });

    expect(result.errors).toEqual([]);
    expect(result.records).toEqual([
      expect.objectContaining({ row: 2, name: "Acme Parts", email: "orders@acme.example", country: "GRC", phone: "+302101234567" }),
      expect.objectContaining({ row: 3, name: "Nordic Tools", country: "SWE" }),
    ]);
    expect(result.records[0].notes).toBeUndefined();
    expect(await count(path, "inventory_suppliers")).toBe(0);
    expect(await count(path, "mutation_receipts")).toBe(0);
    expect(await count(path, "activity_log")).toBe(0);
  });

  it("lists each row that fails the supplier save's checks with its row number, field and reason", async () => {
    const { service } = await freshBusinessFile();
    const { preview } = client(service);

    const result = await preview({
      rows: [
        ["Acme Parts", "GR", ""],
        ["", "GR", "Has a tax ID but no name"], // no name
        ["", "", ""], // blank: skipped, not an error
        ["Atlantis Trading", "Atlantis", ""], // unknown country
        ["Long Tax", "FR", "9".repeat(65)], // longer than a saved tax ID may be
      ],
      mapping: { name: 0, country: 1, taxId: 2 },
    });

    expect(result.records.map((r: { row: number }) => r.row)).toEqual([2]);
    expect(result.errors).toEqual([
      { row: 3, field: "name", message: "Supplier name is required" },
      { row: 5, field: "country", message: "Supplier country is invalid" },
      { row: 6, field: "taxId", message: expect.stringMatching(/64/) },
    ]);
  });
});

const ROWS = [
  ["Acme Parts", "orders@acme.example", "Greece"],
  ["Nordic Tools", "sales@nordic.example", "SE"],
  ["Bistro Supply", "", ""],
];
const MAPPING = { name: 0, email: 1, country: 2 };

describe("supplier import", () => {
  it("creates every row as a supplier in the business currency, each in History with the desktop app as its change source", async () => {
    const { service, path } = await freshBusinessFile();
    const { call, importRows } = client(service);

    const result = await importRows({ rows: ROWS, mapping: MAPPING, fileName: "suppliers.xlsx" });

    expect(result).toEqual({ imported: 3, publicIds: [expect.stringMatching(/^SUP-/), expect.any(String), expect.any(String)] });
    const listed = await call("inventory.listInventorySuppliers");
    expect(listed.map((s: { name: string; country?: string; email?: string }) => [s.name, s.country, s.email]).sort()).toEqual([
      ["Acme Parts", "GRC", "orders@acme.example"],
      ["Bistro Supply", undefined, undefined],
      ["Nordic Tools", "SWE", "sales@nordic.example"],
    ]);
    const { currency } = await call("settings.getSettings");
    expect(listed.map((s: { currency: string }) => s.currency)).toEqual([currency, currency, currency]);
    const { entries } = await call("activity.list");
    expect(entries.map((e: Record<string, unknown>) => [e.action, e.entityType, e.entityLabel, e.changeSource])).toEqual([
      ["create", "supplier_import", "suppliers.xlsx", "desktop"],
      ["create", "inventory_supplier", "Bistro Supply", "desktop"],
      ["create", "inventory_supplier", "Nordic Tools", "desktop"],
      ["create", "inventory_supplier", "Acme Parts", "desktop"],
    ]);
    expect(await count(path, "mutation_receipts")).toBe(1);
  });

  it("imports nothing when any row fails the checks, and reports those rows", async () => {
    const { service, path } = await freshBusinessFile();
    const { importRows } = client(service);

    await expect(importRows({ rows: [...ROWS, ["", "no-name@example.com", "GR"]], mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_ROWS_INVALID",
      details: { errors: [{ row: 5, field: "name", message: "Supplier name is required" }] },
    });
    expect(await count(path, "inventory_suppliers")).toBe(0);
    expect(await count(path, "activity_log")).toBe(0);
    expect(await count(path, "mutation_receipts")).toBe(0);
  });

  it("is all or nothing: a failure while writing a late row leaves no imported supplier", async () => {
    const { service, path } = await freshBusinessFile();
    const { importRows } = client(service);
    const rows = Array.from({ length: 40 }, (_, i) => [`Supplier ${i + 1}`, "", ""]);
    // Injected at the database: the 39th supplier's insert fails after 38 were written.
    (await inspect(path, { writable: true })).run(
      `CREATE TRIGGER fail_late_row BEFORE INSERT ON inventory_suppliers WHEN NEW.company_name = 'Supplier 39'
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
    );

    await expect(importRows({ rows, mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_FAILED",
      details: { errors: [{ row: 40, field: null, message: "This row couldn't be saved." }] },
    });
    expect(await count(path, "inventory_suppliers")).toBe(0);
    expect(await count(path, "activity_log")).toBe(0);
    expect(await count(path, "mutation_receipts")).toBe(0);
  });

  it("returns the same result for a repeated client mutation id without duplicate suppliers", async () => {
    const { service, path } = await freshBusinessFile();
    const { importRows } = client(service);
    const args = { rows: ROWS, mapping: MAPPING, clientMutationId: "supplier-import-1" };

    const first = await importRows(args);
    const repeated = await importRows(args);

    expect(repeated).toEqual(first);
    expect(await count(path, "inventory_suppliers")).toBe(3);
    expect(await count(path, "activity_log")).toBe(4);
  });
});

describe("undoing a supplier import from History", () => {
  const undo = (service: LocalService, id: string) =>
    client(service).call("activity.reverse", { id, clientMutationId: crypto.randomUUID() });

  it("removes every supplier the import created and nothing else", async () => {
    const { service } = await freshBusinessFile();
    const { call, importRows } = client(service);
    await call("inventory.upsertInventorySupplier", { name: "Kept Supplier", clientMutationId: crypto.randomUUID() });
    await importRows({ rows: ROWS, mapping: MAPPING });
    const [importEntry] = (await call("activity.list")).entries;
    expect(importEntry).toMatchObject({ entityType: "supplier_import", reversible: true });

    expect(await call("activity.reverseAnalyze", { id: importEntry.id })).toMatchObject({ canReverse: true, blockers: [] });
    expect(await undo(service, importEntry.id)).toEqual({ reversed: true });

    expect((await call("inventory.listInventorySuppliers")).map((s: { name: string }) => s.name)).toEqual(["Kept Supplier"]);
    expect(await undo(service, importEntry.id)).toEqual({ reversed: false, alreadyReversed: true });
  });

  it("refuses while a live record uses one of the imported suppliers, and removes none of them", async () => {
    const { service } = await freshBusinessFile();
    const { call, importRows } = client(service);
    const { publicIds } = await importRows({ rows: ROWS, mapping: MAPPING });
    await call("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse", clientMutationId: crypto.randomUUID() });
    await call("inventory.upsertInventoryItem", {
      sku: "BOLT-1",
      name: "Bolt",
      primarySupplierId: publicIds[0],
      clientMutationId: crypto.randomUUID(),
    });
    const importEntry = (await call("activity.list")).entries.find((e: { entityType: string }) => e.entityType === "supplier_import");

    const blockers = [{ label: "Inventory item", count: 1 }];
    expect(await call("activity.reverseAnalyze", { id: importEntry.id })).toMatchObject({ canReverse: false, blockers });
    expect(await undo(service, importEntry.id)).toEqual({ reversed: false, blockers, reason: "blocked" });
    expect(await call("inventory.listInventorySuppliers")).toHaveLength(3);
  });
});
