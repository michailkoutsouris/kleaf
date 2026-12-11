// Parity fixture ported from scripts/activity-reverse-test.ts and
// scripts/activity-rpc-test.ts, for customers: History lists what the REAL
// customer handlers recorded, and undoing an entry restores the previous
// state through the local service. The undo is itself a History entry,
// attributed to the change source that asked for it. The RPC script's role
// checks have no counterpart: a business file has no roles. Its invoice step
// stays in scripts/activity-reverse-test.ts until invoices are ported.
import { describe, expect, it } from "vitest";

import type { ChangeSource } from "../../src/routes/types";
import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, versionOf } from "./helpers";

type Entry = {
  id: string;
  action: string;
  entityPublicId: string;
  changeSource: string;
  reversible: boolean;
  reversedAt: number | null;
  reversalOfId: string | null;
};

function client(service: LocalService) {
  const call = (name: string, args: Record<string, unknown> = {}, source: ChangeSource = "desktop") =>
    service.dispatch(name, args, source) as Promise<any>;
  return {
    call,
    save: async (args: Record<string, unknown>, source: ChangeSource = "desktop") =>
      (await call("customers.upsertCustomer", { country: "GR", clientMutationId: crypto.randomUUID(), ...args }, source)) as {
        publicId: string;
      },
    history: async () => ((await call("activity.list")).entries as Entry[]).slice().reverse(), // oldest first
    undo: (entryId: string, args: Record<string, unknown> = {}, source: ChangeSource = "desktop") =>
      call("activity.reverse", { id: entryId, clientMutationId: crypto.randomUUID(), ...args }, source),
  };
}

describe("undoing a customer change from History", () => {
  it("undoes a creation: the customer is removed and the undo is recorded with its change source", async () => {
    const { service } = await freshBusinessFile();
    const { call, save, history, undo } = client(service);
    const { publicId } = await save({ fullName: "RPC Test Co" });
    const [created] = await history();
    expect(created).toMatchObject({ action: "create", entityPublicId: publicId, changeSource: "desktop", reversible: true });

    expect(await call("activity.reverseAnalyze", { id: created.id })).toMatchObject({
      canReverse: true,
      reversible: true,
      blockers: [],
    });
    expect(await undo(created.id)).toEqual({ reversed: true });

    expect(await call("customers.listCustomers")).toEqual([]);
    const [original, reversal] = await history();
    expect(original.reversedAt).toEqual(expect.any(Number));
    expect(reversal).toMatchObject({
      action: "reverse",
      entityPublicId: publicId,
      changeSource: "desktop",
      reversalOfId: created.id,
      reversible: true,
    });
  });

  it("undoes an edit: the fields it changed go back, a later unrelated edit stays", async () => {
    const { service } = await freshBusinessFile();
    const { call, save, history, undo } = client(service);
    const { publicId: id } = await save({ fullName: "Beta Inc", phone: "2101234567", marketingConsent: false });
    await save({ id, expectedVersion: await versionOf(service, "customers.getCustomer", id), fullName: "Beta Inc", phone: "2107654321", marketingConsent: true });
    await save({ id, expectedVersion: await versionOf(service, "customers.getCustomer", id), fullName: "Beta Inc", phone: "2107654321", marketingConsent: true, notes: "Pays on time" });
    const edit = (await history())[1];

    expect(await undo(edit.id)).toEqual({ reversed: true });

    expect(await call("customers.getCustomer", { id })).toMatchObject({
      phone: "+302101234567",
      marketingConsent: false,
      notes: "Pays on time",
      version: 4,
    });
  });

  it("undoes a deletion: the customer is back as it was", async () => {
    const { service, path } = await freshBusinessFile();
    const { call, save, history, undo } = client(service);
    const { publicId: id } = await save({ fullName: "Gamma Ltd", email: "info@gamma.example" });
    await call("customers.deleteCustomer", { id, clientMutationId: crypto.randomUUID() });
    const deletion = (await history())[1];
    expect(deletion).toMatchObject({ action: "delete", reversible: true });

    expect(await undo(deletion.id)).toEqual({ reversed: true });

    expect(await call("customers.listCustomers")).toEqual([
      expect.objectContaining({ publicId: id, fullName: "Gamma Ltd", email: "info@gamma.example" }),
    ]);
    const db = await inspect(path);
    expect(db.all("SELECT deleted_at, version FROM customers")).toEqual([
      { deleted_at: null, version: 3 },
    ]);
  });

  it("undoes a change whatever its change source, and records who undid it", async () => {
    const { service } = await freshBusinessFile();
    const { call, save, history, undo } = client(service);
    // A test change source standing in for an import or an agent.
    const { publicId: id } = await save({ fullName: "Imported Co" }, "mcp:Bookkeeping import");
    await save({ id, expectedVersion: await versionOf(service, "customers.getCustomer", id), fullName: "Imported Co SA" }, "mcp:Bookkeeping import");
    const [created, edited] = await history();
    expect(created.changeSource).toBe("mcp:Bookkeeping import");

    expect(await undo(edited.id, {}, "desktop")).toEqual({ reversed: true });
    expect(await undo(created.id, {}, "mcp:Test agent")).toEqual({ reversed: true });

    expect(await call("customers.listCustomers")).toEqual([]);
    const undos = (await history()).filter((e) => e.action === "reverse");
    expect(undos.map((e) => [e.reversalOfId, e.changeSource])).toEqual([
      [edited.id, "desktop"],
      [created.id, "mcp:Test agent"],
    ]);
  });

  it("is idempotent: a repeated client mutation id replays, and an undone entry is not undone twice", async () => {
    const { service, path } = await freshBusinessFile();
    const { save, history, undo } = client(service);
    await save({ fullName: "Delta Co" });
    const [created] = await history();

    const first = await undo(created.id, { clientMutationId: "cmid-undo" });
    const repeated = await undo(created.id, { clientMutationId: "cmid-undo" });
    const again = await undo(created.id); // a fresh id, as from a second window

    expect(repeated).toEqual(first);
    expect(again).toEqual({ reversed: false, alreadyReversed: true });
    const db = await inspect(path);
    expect(db.all("SELECT version FROM customers")).toEqual([{ version: 2 }]);
    expect(db.all("SELECT action FROM activity_log ORDER BY rowid")).toEqual([{ action: "create" }, { action: "reverse" }]);
  });

  it("refuses to undo a creation while live records still use the customer", async () => {
    const { service, path } = await freshBusinessFile();
    const { call, save, history, undo } = client(service);
    const { publicId: id } = await save({ fullName: "ACME Corp" });
    const [created] = await history();
    const seed = await inspect(path, { writable: true });
    seed.run(
      "INSERT INTO customer_sales (id, created_at, public_id, customer_id, payment_method) VALUES (?, ?, 'SAL-AAAA0001', ?, 'cash')",
      crypto.randomUUID(),
      Date.now(),
      id,
    );
    seed.run(
      "INSERT INTO vehicles (id, created_at, public_id, ownership, customer_id, make, model) VALUES (?, ?, 'VEH-AAAA0001', 'customer', ?, 'Fiat', 'Panda')",
      crypto.randomUUID(),
      Date.now(),
      id,
    );
    seed.run(
      "INSERT INTO quotes (id, created_at, public_id, customer_public_id, status) VALUES (?, ?, 'QUO-AAAA0001', ?, 'draft')",
      crypto.randomUUID(),
      Date.now(),
      id,
    );
    seed.run(
      "INSERT INTO vehicle_check_ins (id, created_at, public_id, vehicle_plate, customer_public_id, entry_type, checked_in_at) VALUES (?, ?, 'VCI-AAAA0001', 'TMP-0001', ?, 'parking', ?)",
      crypto.randomUUID(),
      Date.now(),
      id,
      Date.now(),
    );
    const blockers = [
      { label: "Sale", count: 1 },
      { label: "Vehicle", count: 1 },
      { label: "Quote", count: 1 },
      { label: "Check-in entry", count: 1 },
    ];

    expect(await call("activity.reverseAnalyze", { id: created.id })).toMatchObject({ canReverse: false, blockers, reason: "blocked" });
    expect(await undo(created.id)).toEqual({ reversed: false, blockers, reason: "blocked" });
    expect(await call("customers.getCustomer", { id })).toMatchObject({ publicId: id });

    // A tombstoned sale and an unlinked vehicle no longer block.
    seed.run("UPDATE customer_sales SET deleted_at = ?", Date.now());
    seed.run("UPDATE vehicles SET customer_id = NULL");
    seed.run("UPDATE quotes SET deleted_at = ?", Date.now());
    seed.run("UPDATE vehicle_check_ins SET customer_public_id = NULL");
    expect(await undo(created.id)).toEqual({ reversed: true });
    expect(await call("customers.getCustomer", { id })).toBeNull();
  });

  it("restores only real columns: a snapshot key that names no column never reaches SQL", async () => {
    const { service, path } = await freshBusinessFile();
    const { call, save, undo } = client(service);
    const { publicId: id } = await save({ fullName: "Current Name", notes: "Keep me" });
    const seed = await inspect(path, { writable: true });
    const entryId = crypto.randomUUID();
    seed.run(
      "INSERT INTO activity_log (id, created_at, change_source, action, entity_type, entity_public_id, before, after) VALUES (?, ?, 'mcp:Test agent', 'update', 'customer', ?, ?, ?)",
      entryId,
      Date.now(),
      id,
      JSON.stringify({ full_name: "Old Name", "notes\" = 'Injected', \"full_name": "x" }),
      JSON.stringify({ full_name: "Current Name" }),
    );

    expect(await undo(entryId)).toEqual({ reversed: true });
    expect(await call("customers.getCustomer", { id })).toMatchObject({ fullName: "Old Name", notes: "Keep me" });
  });
});

describe("undoing a delete from History", () => {
  it("keeps an owner's active switch as it was: an inactive supplier comes back inactive", async () => {
    const { service } = await freshBusinessFile();
    const { call, history, undo } = client(service);
    const supplier = await call("inventory.upsertInventorySupplier", { name: "Beta Parts", status: "inactive", clientMutationId: crypto.randomUUID() });
    await call("inventory.deleteInventorySupplier", { id: supplier.id, clientMutationId: crypto.randomUUID() });
    const deleted = (await history()).find((entry) => entry.action === "delete" && entry.entityPublicId === supplier.id)!;

    expect(await undo(deleted.id)).toEqual({ reversed: true });

    expect(await call("inventory.getInventorySupplier", { id: supplier.id })).toMatchObject({ name: "Beta Parts", status: "inactive" });
  });
});
