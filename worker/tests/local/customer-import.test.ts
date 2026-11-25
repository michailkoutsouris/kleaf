// Importing customers from a file (spec stories 115, 116, 118, 119 and 138):
// the wizard sends the file's rows and the chosen column mapping; the local
// service previews them without writing, then imports them all or none.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";


function client(service: LocalService) {
  const call = (name: string, args: Record<string, unknown>) => service.dispatch(name, args, "desktop") as Promise<any>;
  return {
    call,
    preview: (args: Record<string, unknown>) => call("customers.getImportPreview", args),
    importRows: (args: Record<string, unknown>) =>
      call("customers.importCustomers", { clientMutationId: crypto.randomUUID(), ...args }),
  };
}

describe("customer import preview", () => {
  it("maps each field to its chosen column, leaves unmapped fields empty and writes nothing", async () => {
    const { service, path } = await freshBusinessFile();
    const { preview } = client(service);

    const result = await preview({
      rows: [
        ["Anna Konstantinou", "anna@example.com", "", "Greece", "Prefers mornings"],
        ["Bertil Lund", "bertil@example.com", "", "SE", "Ignored, notes are not mapped"],
      ],
      mapping: { fullName: 0, email: 1, country: 3 },
    });

    expect(result.errors).toEqual([]);
    expect(result.customers).toEqual([
      expect.objectContaining({ row: 2, fullName: "Anna Konstantinou", email: "anna@example.com", country: "GRC", notes: null }),
      expect.objectContaining({ row: 3, fullName: "Bertil Lund", email: "bertil@example.com", country: "SWE", notes: null }),
    ]);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customers")).toEqual([{ n: 0 }]);
    expect(db.all("SELECT count(*) AS n FROM mutation_receipts")).toEqual([{ n: 0 }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 0 }]);
  });

  it("lists each row that fails the customer form's checks with its row number, field and reason", async () => {
    const { service } = await freshBusinessFile();
    const { preview } = client(service);

    const result = await preview({
      rows: [
        ["Anna Konstantinou", "GR", "123"],
        ["", "GR", ""], // no name
        ["", "", ""], // blank: skipped, not an error
        ["Bertil Lund", "Atlantis", ""], // unknown country
        ["Chloe Martin", "FR", "9".repeat(65)], // longer than a saved tax ID may be
      ],
      mapping: { fullName: 0, country: 1, taxId: 2 },
    });

    expect(result.customers.map((c: { row: number }) => c.row)).toEqual([2]);
    expect(result.errors).toEqual([
      { row: 3, field: "fullName", message: "Customer name is required" },
      { row: 5, field: "country", message: "Customer country is invalid" },
      { row: 6, field: "taxId", message: expect.stringMatching(/64/) },
    ]);
  });
});

const ROWS = [
  ["Anna Konstantinou", "anna@example.com", "Greece"],
  ["Bertil Lund", "bertil@example.com", "SE"],
  ["Chloe Martin", "", "FR"],
];
const MAPPING = { fullName: 0, email: 1, country: 2 };

describe("customer import", () => {
  it("creates every row as a customer, each in History with the desktop app as its change source", async () => {
    const { service, path } = await freshBusinessFile();
    const { call, importRows } = client(service);

    const result = await importRows({ rows: ROWS, mapping: MAPPING, fileName: "clients.csv" });

    expect(result.imported).toBe(3);
    const listed = await call("customers.listCustomers", {});
    expect(listed.map((c: { fullName: string; country: string }) => [c.fullName, c.country])).toEqual([
      ["Anna Konstantinou", "GRC"],
      ["Bertil Lund", "SWE"],
      ["Chloe Martin", "FRA"],
    ]);
    const { entries } = await call("activity.list", {});
    expect(entries.map((e: Record<string, unknown>) => [e.action, e.entityType, e.entityLabel, e.changeSource])).toEqual([
      ["create", "customer_import", "clients.csv", "desktop"],
      ["create", "customer", "Chloe Martin", "desktop"],
      ["create", "customer", "Bertil Lund", "desktop"],
      ["create", "customer", "Anna Konstantinou", "desktop"],
    ]);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM mutation_receipts WHERE status = 'completed'")).toEqual([{ n: 1 }]);
  });

  it("imports nothing when any row fails the checks, and reports those rows", async () => {
    const { service, path } = await freshBusinessFile();
    const { importRows } = client(service);

    await expect(
      importRows({ rows: [...ROWS, ["", "dimitra@example.com", "GR"]], mapping: MAPPING }),
    ).rejects.toMatchObject({
      code: "IMPORT_ROWS_INVALID",
      details: { errors: [{ row: 5, field: "fullName", message: "Customer name is required" }] },
    });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customers")).toEqual([{ n: 0 }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 0 }]);
  });

  it("is all or nothing: a failure while writing a late row leaves no imported customer", async () => {
    const { service, path } = await freshBusinessFile();
    const { importRows } = client(service);
    const rows = Array.from({ length: 40 }, (_, i) => [`Customer ${i + 1}`, "", "GR"]);
    // Injected at the database: the 39th customer's insert fails after 38 were written.
    (await inspect(path, { writable: true })).run(
      `CREATE TRIGGER fail_late_row BEFORE INSERT ON customers WHEN NEW.full_name = 'Customer 39'
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
    );

    await expect(importRows({ rows, mapping: MAPPING })).rejects.toMatchObject({
      code: "IMPORT_FAILED",
      details: { errors: [{ row: 40, field: null, message: "This row couldn't be saved." }] },
    });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customers")).toEqual([{ n: 0 }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 0 }]);
    expect(db.all("SELECT count(*) AS n FROM mutation_receipts")).toEqual([{ n: 0 }]);
  });

  it("returns the same result for a repeated client mutation id without duplicate customers", async () => {
    const { service, path } = await freshBusinessFile();
    const { importRows } = client(service);
    const args = { rows: ROWS, mapping: MAPPING, clientMutationId: "import-1" };

    const first = await importRows(args);
    const repeated = await importRows(args);

    expect(repeated).toEqual(first);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customers")).toEqual([{ n: 3 }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 4 }]);
  });
});

describe("undoing an import from History", () => {
  const undo = (service: LocalService, id: string) =>
    client(service).call("activity.reverse", { id, clientMutationId: crypto.randomUUID() });

  it("removes every customer the import created and nothing else", async () => {
    const { service } = await freshBusinessFile();
    const { call, importRows } = client(service);
    await call("customers.upsertCustomer", { fullName: "Kept Customer", country: "GR", clientMutationId: crypto.randomUUID() });
    await importRows({ rows: ROWS, mapping: MAPPING });
    const [importEntry] = (await call("activity.list", {})).entries;
    expect(importEntry).toMatchObject({ entityType: "customer_import", reversible: true });

    expect(await call("activity.reverseAnalyze", { id: importEntry.id })).toMatchObject({ canReverse: true, blockers: [] });
    expect(await undo(service, importEntry.id)).toEqual({ reversed: true });

    expect((await call("customers.listCustomers", {})).map((c: { fullName: string }) => c.fullName)).toEqual([
      "Kept Customer",
    ]);
    const { entries } = await call("activity.list", {});
    expect(entries.find((e: { id: string }) => e.id === importEntry.id).reversedAt).toEqual(expect.any(Number));
    expect(entries.filter((e: { action: string }) => e.action === "reverse")).toHaveLength(4); // the import and its 3 customers
    expect(await undo(service, importEntry.id)).toEqual({ reversed: false, alreadyReversed: true });
  });

  it("refuses while a live record uses one of the imported customers, and removes none of them", async () => {
    const { service, path } = await freshBusinessFile();
    const { call, importRows } = client(service);
    const { publicIds } = await importRows({ rows: ROWS, mapping: MAPPING });
    const [importEntry] = (await call("activity.list", {})).entries;
    (await inspect(path, { writable: true })).run(
      "INSERT INTO customer_sales (id, organization_id, created_at, public_id, customer_id, customer_public_id) VALUES (?, 'local', ?, 'SAL-AAAA0001', ?, ?)",
      crypto.randomUUID(),
      Date.now(),
      publicIds[1],
      publicIds[1],
    );

    const blockers = [{ label: "sale", count: 1 }];
    expect(await call("activity.reverseAnalyze", { id: importEntry.id })).toMatchObject({ canReverse: false, blockers });
    expect(await undo(service, importEntry.id)).toEqual({ reversed: false, blockers, reason: "blocked" });
    expect(await call("customers.listCustomers", {})).toHaveLength(3);
  });
});
