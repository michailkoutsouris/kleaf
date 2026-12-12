// A unique or foreign-key violation no handler expects answers with the
// generic INTERNAL_ERROR and rolls the whole save back. Customer saves cannot
// hit either on their own, so each test plants a trigger that forces one mid-save.
import { describe, expect, it, vi } from "vitest";

import { freshBusinessFile, inspect } from "./helpers";

const UNEXPECTED = { status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." };

async function saveFails(ddl: string[], sqliteCode: string) {
  const { service, path } = await freshBusinessFile();
  const seed = await inspect(path, { writable: true });
  for (const statement of ddl) seed.run(statement);
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const save = () =>
    service.dispatch("customers.upsertCustomer", { fullName: "Forced", country: "GR", clientMutationId: "cmid-1" }, "desktop");

  const error: any = await save().catch((e) => e);

  expect(error).toMatchObject(UNEXPECTED);
  expect(error.cause.code).toBe(sqliteCode);
  expect(logged).toHaveBeenCalled();
  logged.mockRestore();
  // The whole save rolled back, receipt included, so the same id can retry.
  const db = await inspect(path);
  expect(db.all("SELECT * FROM customers")).toEqual([]);
  expect(db.all("SELECT * FROM mutation_receipts")).toEqual([]);
  expect(db.all("SELECT * FROM activity_log")).toEqual([]);
  seed.run("DROP TRIGGER force_violation");
  expect(await save()).toMatchObject({ fullName: "Forced" });
}

describe("constraint violations raised by SQLite", () => {
  it("a duplicate public ID is an unexpected error", async () => {
    await saveFails(
      [
        `CREATE TRIGGER force_violation AFTER INSERT ON customers WHEN NEW.full_name = 'Forced' BEGIN
           INSERT INTO customers (id, created_at, updated_at, public_id, full_name)
           VALUES ('copy-' || NEW.id, NEW.created_at, NEW.created_at, NEW.public_id, 'Copy');
         END`,
      ],
      "SQLITE_CONSTRAINT_UNIQUE",
    );
  });

  it("a reference to a missing row is an unexpected error", async () => {
    await saveFails(
      [
        "CREATE TABLE probe_parent (public_id TEXT PRIMARY KEY)",
        "CREATE TABLE probe_child (customer_id TEXT REFERENCES probe_parent (public_id))",
        `CREATE TRIGGER force_violation AFTER INSERT ON customers WHEN NEW.full_name = 'Forced' BEGIN
           INSERT INTO probe_child VALUES (NEW.public_id);
         END`,
      ],
      "SQLITE_CONSTRAINT_FOREIGNKEY",
    );
  });
});
