// Parity fixture ported from the supplier section of scripts/handler-test.ts,
// on a fresh business file: supplier saves with their contacts, idempotency,
// version conflicts, the list reads and History.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

type Contact = { id: string; name: string; role?: string; email?: string; isPrimary: boolean };
type Supplier = {
  id: string;
  name: string;
  status: string;
  creditLimit?: number;
  currency: string;
  contacts?: Contact[];
  itemCount: number;
  productCount: number;
  openOrderCount: number;
};

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const save = (service: LocalService, args: Record<string, unknown>, source: "desktop" | `mcp:${string}` = "desktop") =>
  service.dispatch(
    "inventory.upsertInventorySupplier",
    { clientMutationId: crypto.randomUUID(), ...args },
    source,
  ) as Promise<Supplier>;

describe("supplier saves", () => {
  it("create a supplier with a SUP- id, its contacts, money as REAL and the currency code in capitals", async () => {
    const { service } = await freshBusinessFile();

    const saved = await save(service, {
      name: "Acme",
      taxId: "EL1",
      creditLimit: 5000.5,
      currency: "usd",
      contacts: [{ name: "Bob", isPrimary: true }],
    });

    expect(saved).toMatchObject({
      name: "Acme",
      taxId: "EL1",
      creditLimit: 5000.5,
      currency: "USD",
      status: "active",
      supplierType: "wholesaler",
      paymentTerms: "net_30",
      contacts: [{ name: "Bob", isPrimary: true }],
      itemCount: 0,
      productCount: 0,
      openOrderCount: 0,
    });
    expect(saved.id).toMatch(/^SUP-/);
    expect(await call(service, "inventory.getInventorySupplier", { id: saved.id })).toEqual(saved);
  });

  it("store a tax ID that fails its country's check exactly as typed: the check only warns", async () => {
    const { service, path } = await freshBusinessFile();
    // Fabricated: a Greek ΑΦΜ with a wrong check digit, typed with its prefix and spaces.
    const saved = await save(service, { name: "Typo Wholesale", country: "GRC", taxId: "el 123 456 784" });

    expect(await call(service, "inventory.getInventorySupplier", { id: saved.id })).toMatchObject({
      taxId: "el 123 456 784",
    });
    const db = await inspect(path);
    expect(db.all("SELECT tax_id FROM inventory_suppliers")).toEqual([{ tax_id: "el 123 456 784" }]);
  });

  it("return the same supplier for a repeated client mutation id, with no duplicate row", async () => {
    const { service, path } = await freshBusinessFile();
    const args = { name: "Acme", contacts: [{ name: "Bob" }], clientMutationId: "cmid-1" };

    const first = await save(service, args);
    const repeated = await save(service, args);

    expect(repeated).toEqual(first);
    await expect(save(service, { ...args, name: "X" })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
    const db = await inspect(path);
    expect(db.all("SELECT public_id, company_name FROM inventory_suppliers")).toEqual([
      { public_id: first.id, company_name: "Acme" },
    ]);
    expect(db.all("SELECT full_name FROM inventory_supplier_contacts")).toEqual([{ full_name: "Bob" }]);
  });

  it("save the same supplier again for its public id with a fresh client mutation id, as a second window does", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await save(service, { id: "SUP-WINDOW01", name: "Acme" });
    const again = await save(service, { id: "SUP-WINDOW01", name: "Acme Ltd" });

    expect(created.id).toBe("SUP-WINDOW01");
    expect(again).toMatchObject({ id: "SUP-WINDOW01", name: "Acme Ltd", version: 2 });
    const db = await inspect(path);
    expect(db.all("SELECT public_id, version FROM inventory_suppliers")).toEqual([{ public_id: "SUP-WINDOW01", version: 2 }]);
  });

  it("refuse a save based on a stale version with a clear message and change nothing", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await save(service, { name: "Acme" });
    await save(service, { id: created.id, name: "Acme Ltd", expectedVersion: 1 });

    await expect(save(service, { id: created.id, name: "Stale edit", expectedVersion: 1 })).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      message: "The record changed since it was loaded.",
      details: { expectedVersion: 1, currentVersion: 2, current: { id: created.id, name: "Acme Ltd", version: 2 } },
    });
    const db = await inspect(path);
    expect(db.all("SELECT company_name, version FROM inventory_suppliers")).toEqual([{ company_name: "Acme Ltd", version: 2 }]);
  });
});

describe("supplier contacts", () => {
  it("are saved, updated and removed with their supplier, the primary one listed first", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await save(service, {
      name: "Acme",
      contacts: [
        { name: "Bob", role: "Sales", email: "bob@example.test" },
        { name: "Alice", isPrimary: true },
      ],
    });
    expect(created.contacts!.map((c) => [c.name, c.isPrimary])).toEqual([
      ["Alice", true],
      ["Bob", false],
    ]);
    expect(created.contacts!.every((c) => /^SPC-/.test(c.id))).toBe(true);

    // The form sends the contacts it shows: Bob edited, Alice removed, a blank row skipped.
    const edited = await save(service, {
      id: created.id,
      name: "Acme",
      contacts: [{ name: "Bob", role: "Accounts", email: "bob@example.test" }, { name: "  " }],
    });
    expect(edited.contacts).toEqual([
      expect.objectContaining({ name: "Bob", role: "Accounts", email: "bob@example.test", isPrimary: false }),
    ]);
    expect((await call(service, "inventory.getInventorySupplier", { id: created.id })).contacts).toEqual(edited.contacts);

    // A save without a contacts list leaves them as they are.
    expect((await save(service, { id: created.id, name: "Acme SA" })).contacts).toEqual(edited.contacts);

    await call(service, "inventory.deleteInventorySupplier", { id: created.id, clientMutationId: crypto.randomUUID() });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_supplier_contacts WHERE deleted_at IS NULL")).toEqual([{ n: 0 }]);
  });
});

describe("the supplier lists", () => {
  async function seedSuppliers(service: LocalService) {
    const acme = await save(service, { name: "Acme", email: "sales@acme.test", supplierType: "manufacturer", rating: 4 });
    const beta = await save(service, { name: "Beta Parts", taxId: "EL094019245", status: "inactive", rating: 2 });
    const gamma = await save(service, { name: "Gamma Oils", supplierType: "manufacturer", rating: 5 });
    const gone = await save(service, { name: "Deleted Ltd" });
    await call(service, "inventory.deleteInventorySupplier", { id: gone.id, clientMutationId: crypto.randomUUID() });
    return { acme, beta, gamma };
  }
  const names = (rows: Supplier[]) => rows.map((s) => s.name);

  it("list live suppliers by name, searched by id, name, tax id or e-mail and filtered by status", async () => {
    const { service } = await freshBusinessFile();
    const { beta } = await seedSuppliers(service);
    const list = (args: Record<string, unknown> = {}) => call(service, "inventory.listInventorySuppliers", args);

    expect(names(await list())).toEqual(["Acme", "Beta Parts", "Gamma Oils"]);
    expect(names(await list({ q: "SALES@acme" }))).toEqual(["Acme"]);
    expect(names(await list({ q: "094019245" }))).toEqual(["Beta Parts"]);
    expect(names(await list({ q: beta.id.toLowerCase() }))).toEqual(["Beta Parts"]);
    expect(names(await list({ status: "active" }))).toEqual(["Acme", "Gamma Oils"]);
    expect(names(await list({ status: "inactive" }))).toEqual(["Beta Parts"]);
    expect(names(await list({ limit: 2 }))).toEqual(["Acme", "Beta Parts"]);
    expect((await list())[0]).toMatchObject({ itemCount: 0, productCount: 0, openOrderCount: 0, avatarUrl: null });
  });

  it("page through suppliers with filters and sorting", async () => {
    const { service } = await freshBusinessFile();
    await seedSuppliers(service);
    const page = (args: Record<string, unknown>) => call(service, "inventory.listInventorySuppliersPage", args);

    const first = await page({ paginationOpts: { numItems: 2, cursor: null } });
    expect([names(first.page), first.isDone, first.continueCursor]).toEqual([["Acme", "Beta Parts"], false, "2"]);
    const second = await page({ paginationOpts: { numItems: 2, cursor: first.continueCursor } });
    expect([names(second.page), second.isDone, second.continueCursor]).toEqual([["Gamma Oils"], true, ""]);

    expect(names((await page({ supplierType: "manufacturer" })).page)).toEqual(["Acme", "Gamma Oils"]);
    expect(names((await page({ status: "inactive" })).page)).toEqual(["Beta Parts"]);
    expect(names((await page({ ratingMin: 4, sortField: "rating", sortOrder: "desc" })).page)).toEqual([
      "Gamma Oils",
      "Acme",
    ]);
    expect(names((await page({ search: "oils" })).page)).toEqual(["Gamma Oils"]);
  });

  it("list the suppliers a bill can name, with their id, name and tax id", async () => {
    const { service } = await freshBusinessFile();
    const { acme, beta } = await seedSuppliers(service);

    const rows = await call(service, "inventory.listCoreSuppliers");

    expect(rows.map((r: any) => [r.id, r.name, r.taxId, r.version])).toEqual([
      [acme.id, "Acme", "", 1],
      [beta.id, "Beta Parts", "EL094019245", 1],
      [expect.stringMatching(/^SUP-/), "Gamma Oils", "", 1],
    ]);
    expect(rows[0]).toMatchObject({ email: "sales@acme.test", createdAt: expect.any(Number) });
  });
});

describe("supplier changes in History", () => {
  type Entry = { id: string; action: string; entityType: string; entityLabel: string; changeSource: string };
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Entry[]).slice().reverse(); // oldest first
  const undo = (service: LocalService, id: string, source: "desktop" | `mcp:${string}` = "desktop") =>
    service.dispatch("activity.reverse", { id, clientMutationId: crypto.randomUUID() }, source);
  const get = (service: LocalService, id: string) =>
    call(service, "inventory.getInventorySupplier", { id }) as Promise<Supplier | null>;

  it("show their change source", async () => {
    const { service } = await freshBusinessFile();
    const created = await save(service, { name: "Acme" });
    await save(service, { id: created.id, name: "Acme SA" }, "mcp:Test agent");
    await call(service, "inventory.deleteInventorySupplier", { id: created.id, clientMutationId: crypto.randomUUID() });

    expect((await history(service)).map((e) => [e.action, e.entityType, e.entityLabel, e.changeSource])).toEqual([
      ["create", "inventory_supplier", "Acme", "desktop"],
      ["update", "inventory_supplier", "Acme SA", "mcp:Test agent"],
      ["delete", "inventory_supplier", "Acme SA", "desktop"],
    ]);
  });

  it("undo an edit: the fields it changed go back", async () => {
    const { service } = await freshBusinessFile();
    const created = await save(service, { name: "Acme", city: "Athens", notes: "Pays on time" });
    await save(service, { id: created.id, name: "Acme SA", city: "Patras", notes: "Pays on time" });
    const [, edit] = await history(service);

    expect(await undo(service, edit.id, "mcp:Test agent")).toEqual({ reversed: true });

    expect(await get(service, created.id)).toMatchObject({ name: "Acme", city: "Athens", notes: "Pays on time" });
    expect((await history(service)).at(-1)).toMatchObject({ action: "reverse", changeSource: "mcp:Test agent" });
  });

  it("undo a deletion: the supplier is back with the contacts deleted with it", async () => {
    const { service } = await freshBusinessFile();
    const created = await save(service, { name: "Acme", contacts: [{ name: "Bob", isPrimary: true }] });
    await call(service, "inventory.deleteInventorySupplier", { id: created.id, clientMutationId: crypto.randomUUID() });
    const deletion = (await history(service)).find((e) => e.action === "delete")!;

    expect(await undo(service, deletion.id)).toEqual({ reversed: true });

    const restored = await get(service, created.id);
    expect(restored).toMatchObject({ id: created.id, name: "Acme", status: "active" });
    expect(restored!.contacts).toEqual(created.contacts);
  });

  it("undo a creation: the supplier and its contacts are removed", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await save(service, { name: "Acme", contacts: [{ name: "Bob" }] });
    const [creation] = await history(service);

    expect(await undo(service, creation.id)).toEqual({ reversed: true });

    expect(await get(service, created.id)).toBeNull();
    expect(await call(service, "inventory.listInventorySuppliers")).toEqual([]);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_supplier_contacts WHERE deleted_at IS NULL")).toEqual([{ n: 0 }]);
  });
});
