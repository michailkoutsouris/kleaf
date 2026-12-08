// Unique and foreign-key violations raised by SQLite surface as they did on
// Postgres: the Worker answered an unmapped 23505/23503 with its generic
// INTERNAL_ERROR, and handlers that map a violation (registerClosures' 23505)
// read the same SQLSTATE through sqlState(). Customer saves cannot hit either
// on their own, so each test plants a trigger that forces one mid-save.
import { describe, expect, it, vi } from "vitest";

import { sqlState } from "../../src/lib/mutation-races";
import { freshBusinessFile, inspect } from "./helpers";

const POSTGRES_UNMAPPED = { status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." };

async function saveFails(ddl: string[], expected: { sqlState: string; sqlite: string }) {
  const { service, path } = await freshBusinessFile();
  const seed = await inspect(path, { writable: true });
  for (const statement of ddl) seed.run(statement);
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const save = () =>
    service.dispatch("customers.upsertCustomer", { fullName: "Forced", country: "GR", clientMutationId: "cmid-1" }, "desktop");

  const error: any = await save().catch((e) => e);

  expect(error).toMatchObject(POSTGRES_UNMAPPED);
  expect(sqlState(error)).toBe(expected.sqlState);
  expect(error.cause.code).toBe(expected.sqlite);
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
  it("a duplicate public ID surfaces as the unique violation Postgres reported", async () => {
    await saveFails(
      [
        `CREATE TRIGGER force_violation AFTER INSERT ON customers WHEN NEW.full_name = 'Forced' BEGIN
           INSERT INTO customers (id, organization_id, created_at, public_id, full_name)
           VALUES ('copy-' || NEW.id, NEW.organization_id, NEW.created_at, NEW.public_id, 'Copy');
         END`,
      ],
      { sqlState: "23505", sqlite: "SQLITE_CONSTRAINT_UNIQUE" },
    );
  });

  it("a reference to a missing row surfaces as the foreign-key violation Postgres reported", async () => {
    await saveFails(
      [
        "CREATE TABLE probe_parent (public_id TEXT PRIMARY KEY)",
        "CREATE TABLE probe_child (customer_id TEXT REFERENCES probe_parent (public_id))",
        `CREATE TRIGGER force_violation AFTER INSERT ON customers WHEN NEW.full_name = 'Forced' BEGIN
           INSERT INTO probe_child VALUES (NEW.public_id);
         END`,
      ],
      { sqlState: "23503", sqlite: "SQLITE_CONSTRAINT_FOREIGNKEY" },
    );
  });
});
