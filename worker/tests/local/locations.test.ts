// Parity fixture ported from scripts/locations-test.ts: locations on the
// business file, through the local service's dispatch. One deliberate change:
// a business file keeps exactly one default location (the first one, until the
// owner picks another), and a record created without a location takes it, where
// the web app had a default only while there was a single location.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { requireLocation, resolveRequiredLocation } from "../../src/routes/locations";
import { freshBusinessFile, inspect } from "./helpers";

type SavedLocation = { publicId: string; name: string; code: string; type: string; isDefault: boolean; version: number };

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const save = (service: LocalService, args: Record<string, unknown>) =>
  call(service, "locations.upsertLocation", { clientMutationId: crypto.randomUUID(), ...args }) as Promise<SavedLocation>;

describe("locations", () => {
  it("are created with a LOC- id and a code for their type, the first one becoming the default", async () => {
    const { service } = await freshBusinessFile();

    const args = { name: "Central Warehouse", type: "warehouse", city: "Athens", clientMutationId: "l-1" };
    const created = await save(service, args);

    expect(created).toMatchObject({ name: "Central Warehouse", code: "WHS-01", isDefault: true });
    expect(created.publicId).toMatch(/^LOC-/);
    expect(await save(service, args)).toEqual(created);
    await expect(save(service, { ...args, name: "SHOULD NOT CHANGE" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(await call(service, "locations.listLocations")).toEqual([
      expect.objectContaining({ publicId: created.publicId, name: "Central Warehouse" }),
    ]);
  });

  it("keep exactly one default: a second location is not it until the owner chooses it", async () => {
    const { service } = await freshBusinessFile();
    const first = await save(service, { name: "Central Warehouse", type: "warehouse" });

    const second = await save(service, { name: "Downtown Store", type: "store" });
    expect(second).toMatchObject({ code: "STR-01", isDefault: false });
    const defaults = async () =>
      ((await call(service, "locations.listLocations")) as SavedLocation[]).filter((l) => l.isDefault).map((l) => l.publicId);
    expect(await defaults()).toEqual([first.publicId]);

    const chosen = await save(service, { id: second.publicId, name: "Downtown Store", type: "store", isDefault: true });
    expect(chosen.isDefault).toBe(true);
    expect(await defaults()).toEqual([second.publicId]);
    expect(await call(service, "locations.getLocation", { id: first.publicId })).toMatchObject({ isDefault: false });

    // Saving the default without the flag keeps it the default.
    await save(service, { id: second.publicId, name: "Downtown Store 2", type: "store" });
    expect(await defaults()).toEqual([second.publicId]);
  });

  it("are edited by public id, keeping an explicit code, and refuse a stale version", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await save(service, { name: "Central Warehouse", type: "warehouse" });

    const updated = await save(service, {
      id: created.publicId,
      name: "Central Warehouse 2",
      type: "warehouse",
      code: "ATH-01",
      expectedVersion: 1,
    });
    expect(updated).toMatchObject({ publicId: created.publicId, name: "Central Warehouse 2", code: "ATH-01", version: 2 });
    await expect(
      save(service, { id: created.publicId, name: "Stale edit", type: "warehouse", expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT", details: { expectedVersion: 1, currentVersion: 2 } });

    const db = await inspect(path);
    expect(db.all("SELECT name, version, organization_id, updated_by_user_id FROM locations")).toEqual([
      { name: "Central Warehouse 2", version: 2, organization_id: "local", updated_by_user_id: null },
    ]);
  });
});

describe("the location of a new record", () => {
  it("is the explicit one, else the default, and is refused when the business file has none", async () => {
    const { service, path } = await freshBusinessFile();
    const { db } = await inspect(path);
    await expect(resolveRequiredLocation(db, "local", undefined)).rejects.toMatchObject({
      status: 400,
      message: "Location is required",
    });

    const first = await save(service, { name: "Central Warehouse", type: "warehouse" });
    const second = await save(service, { name: "Downtown Store", type: "store" });
    const gone = await save(service, { name: "Closed Site", type: "site" });
    await call(service, "locations.deleteLocation", { id: gone.publicId, clientMutationId: crypto.randomUUID() });

    expect(await resolveRequiredLocation(db, "local", undefined)).toBe(first.publicId);
    expect(await resolveRequiredLocation(db, "local", "")).toBe(first.publicId);
    expect(await resolveRequiredLocation(db, "local", second.publicId.toLowerCase())).toBe(second.publicId);
    expect(await requireLocation(db, "local", second.publicId)).toBe(second.publicId);
    for (const [id, message] of [
      [undefined, "Location is required"],
      ["LOC-NOPE0000", "Location not found"],
      [gone.publicId, "Location not found"],
      ["not an id", "Location is invalid"],
    ]) {
      await expect(requireLocation(db, "local", id), String(id)).rejects.toMatchObject({ status: 400, message });
      if (id) await expect(resolveRequiredLocation(db, "local", id)).rejects.toMatchObject({ status: 400, message });
    }
    // Organization-scoped, like every lookup.
    await expect(requireLocation(db, "another-organization", first.publicId)).rejects.toMatchObject({ status: 400 });
  });

  const saveItem = (service: LocalService, customName: string, extra: Record<string, unknown> = {}) =>
    call(service, "catalog.upsertCatalogItem", {
      customName,
      manualTemplate: { templateName: customName },
      clientMutationId: crypto.randomUUID(),
      ...extra,
    });

  it("a catalog item created without a location takes the default, and an explicit one wins", async () => {
    const { service } = await freshBusinessFile();
    const first = await save(service, { name: "Central Warehouse", type: "warehouse" });
    const second = await save(service, { name: "Downtown Store", type: "store" });

    expect(await saveItem(service, "Widget")).toMatchObject({ locationId: first.publicId });
    const placed = await saveItem(service, "Gadget", { locationId: second.publicId });
    expect(placed).toMatchObject({ locationId: second.publicId });
    // An edit that names no location keeps the item's own.
    expect(await saveItem(service, "Gadget 2", { id: placed.id, templateId: placed.templateId })).toMatchObject({
      locationId: second.publicId,
    });
  });

  it("a catalog item cannot be created in a business file with no location", async () => {
    const { service, path } = await freshBusinessFile();

    await expect(saveItem(service, "Widget")).rejects.toMatchObject({ status: 400, message: "Location is required" });
    await expect(saveItem(service, "Widget", { locationId: "LOC-NOPE0000" })).rejects.toMatchObject({
      status: 400,
      message: "Location not found",
    });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM products_services")).toEqual([{ n: 0 }]);
  });

  it("a location a catalog item refers to cannot be deleted", async () => {
    const { service } = await freshBusinessFile();
    const location = await save(service, { name: "Central Warehouse", type: "warehouse" });
    await saveItem(service, "Widget");

    await expect(
      call(service, "locations.deleteLocation", { id: location.publicId, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({
      code: "DELETE_BLOCKED",
      details: { manual: [{ key: "catalog", label: "catalog product/service", kind: "manual", count: 1 }] },
    });
  });
});

/** Rows that carry a location, seeded by raw SQL: their modules' handlers are not on the business file yet. */
async function seedReferences(path: string, locationId: string) {
  const db = await inspect(path, { writable: true });
  const row = (table: string, publicId: string, values: Record<string, unknown>) => {
    const all = { id: crypto.randomUUID(), organization_id: "local", created_at: Date.now(), public_id: publicId, location_id: locationId, ...values };
    const columns = Object.keys(all);
    db.run(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...Object.values(all));
  };
  row("vehicles", "VEH-LOCATED1", { ownership: "business", make: "Toyota", model: "Yaris" });
  row("repair_orders", "ROR-LOCATED1", { vehicle_id: "VEH-LOCATED1", status: "open" });
  row("service_appointments", "APT-LOCATED1", { status: "scheduled", appointment_type: "service", scheduled_start: "2026-12-01T09:00" });
  row("service_appointments", "APT-LOCATED2", { status: "completed", appointment_type: "service", scheduled_start: "2026-11-01T09:00" });
  return db;
}

describe("deleting a location", () => {
  it("soft-deletes one nothing refers to and records it in History", async () => {
    const { service, path } = await freshBusinessFile();
    const kept = await save(service, { name: "Central Warehouse", type: "warehouse" });
    const temp = await save(service, { name: "Temp", type: "other" });

    expect(await call(service, "locations.deleteLocation", { id: temp.publicId, clientMutationId: "l-del" })).toEqual({ success: true });
    expect(await call(service, "locations.deleteLocation", { id: temp.publicId, clientMutationId: "l-del" })).toEqual({ success: true });

    expect((await call(service, "locations.listLocations")).map((l: SavedLocation) => l.publicId)).toEqual([kept.publicId]);
    expect(await call(service, "locations.getLocation", { id: temp.publicId })).toBeNull();
    const db = await inspect(path);
    expect(db.all("SELECT is_active, version, deleted_at IS NOT NULL AS deleted FROM locations WHERE public_id = ?", temp.publicId)).toEqual([
      { is_active: 0, version: 2, deleted: 1 },
    ]);
    expect(db.all("SELECT action, change_source, entity_type FROM activity_log WHERE entity_public_id = ? ORDER BY rowid", temp.publicId)).toEqual([
      { action: "create", change_source: "desktop", entity_type: "location" },
      { action: "delete", change_source: "desktop", entity_type: "location" },
    ]);
  });

  it("is refused while records refer to it, listing them as dependents to reassign first", async () => {
    const { service, path } = await freshBusinessFile();
    const location = await save(service, { name: "Central Warehouse", type: "warehouse" });
    await seedReferences(path, location.publicId);
    const manual = [
      { key: "vehicles", label: "vehicle", kind: "manual", count: 1 },
      { key: "repair_orders", label: "repair order", kind: "manual", count: 1 },
      { key: "appointments", label: "appointment", kind: "manual", count: 2 },
    ];
    const analysis = {
      entityType: "location",
      publicId: location.publicId,
      blockers: manual,
      cascadeable: [],
      manual,
      canDelete: false,
      canCascade: false,
    };

    expect(await call(service, "entities.deleteAnalyze", { entityType: "location", id: location.publicId })).toEqual(analysis);
    await expect(
      call(service, "locations.deleteLocation", { id: location.publicId, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message: "Cannot delete — still referenced by 1 vehicle, 1 repair order, 2 appointments",
      details: analysis,
    });
    await expect(
      call(service, "locations.deleteLocation", { id: location.publicId, cascade: true, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "DELETE_BLOCKED", message: "Resolve these first: 1 vehicle, 1 repair order, 2 appointments" });

    expect(await call(service, "locations.getLocation", { id: location.publicId })).toMatchObject({ isDefault: true });
    const db = await inspect(path);
    expect(db.all("SELECT location_id FROM vehicles UNION ALL SELECT location_id FROM repair_orders")).toEqual([
      { location_id: location.publicId },
      { location_id: location.publicId },
    ]);
    expect(db.all("SELECT action FROM activity_log")).toEqual([{ action: "create" }]);
  });
});

describe("location references", () => {
  it("hold the location's LOC- public id, and the database refuses one to a location that does not exist", async () => {
    const { service, path } = await freshBusinessFile();
    const location = await save(service, { name: "Central Warehouse", type: "warehouse" });
    const db = await seedReferences(path, location.publicId);
    expect(db.all("SELECT location_id FROM service_appointments ORDER BY public_id")).toEqual([
      { location_id: location.publicId },
      { location_id: location.publicId },
    ]);

    for (const [table, values] of [
      ["vehicles", "ownership, make, model) VALUES (?, 'local', 1, 'VEH-NOWHERE1', 'LOC-NOPE0000', 'business', 'Fiat', 'Panda')"],
      ["repair_orders", "vehicle_id, status) VALUES (?, 'local', 1, 'ROR-NOWHERE1', 'LOC-NOPE0000', 'VEH-LOCATED1', 'open')"],
      [
        "service_appointments",
        "status, appointment_type, scheduled_start) VALUES (?, 'local', 1, 'APT-NOWHERE1', 'LOC-NOPE0000', 'scheduled', 'service', '2026-12-02T09:00')",
      ],
    ]) {
      expect(() =>
        db.run(`INSERT INTO ${table} (id, organization_id, created_at, public_id, location_id, ${values}`, crypto.randomUUID()),
      ).toThrow(expect.objectContaining({ code: "SQLITE_CONSTRAINT_FOREIGNKEY" }));
    }
    // The reference is to this business file's location, by organization and public id.
    expect(() => db.run("UPDATE vehicles SET organization_id = 'elsewhere'")).toThrow(
      expect.objectContaining({ code: "SQLITE_CONSTRAINT_FOREIGNKEY" }),
    );
  });
});

describe("location changes in History", () => {
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; action: string; entityType: string; changeSource: string }>)
      .slice()
      .reverse(); // oldest first
  const undo = (service: LocalService, id: string) =>
    call(service, "activity.reverse", { id, clientMutationId: crypto.randomUUID() });

  it("show their change source, and undoing an edit, a deletion and a creation restores what was there", async () => {
    const { service } = await freshBusinessFile();
    const created = await save(service, { name: "Central Warehouse", type: "warehouse", city: "Athens" });
    await service.dispatch(
      "locations.upsertLocation",
      { id: created.publicId, name: "Central Warehouse", type: "warehouse", city: "Piraeus", clientMutationId: "agent-edit" },
      "mcp:Test agent",
    );
    const entries = await history(service);
    expect(entries.map((e) => [e.action, e.entityType, e.changeSource])).toEqual([
      ["create", "location", "desktop"],
      ["update", "location", "mcp:Test agent"],
    ]);

    expect(await undo(service, entries[1].id)).toEqual({ reversed: true });
    expect(await call(service, "locations.getLocation", { id: created.publicId })).toMatchObject({ city: "Athens" });

    await call(service, "locations.deleteLocation", { id: created.publicId, clientMutationId: crypto.randomUUID() });
    const deletion = (await history(service)).find((e) => e.action === "delete")!;
    expect(await undo(service, deletion.id)).toEqual({ reversed: true });
    expect(await call(service, "locations.listLocations")).toEqual([
      expect.objectContaining({ publicId: created.publicId, city: "Athens", isDefault: true }),
    ]);

    expect(await undo(service, entries[0].id)).toEqual({ reversed: true });
    expect(await call(service, "locations.listLocations")).toEqual([]);
  });

  it("refuse to undo a location's creation while records refer to it", async () => {
    const { service, path } = await freshBusinessFile();
    const location = await save(service, { name: "Central Warehouse", type: "warehouse" });
    await seedReferences(path, location.publicId);
    const [created] = await history(service);

    expect(await undo(service, created.id)).toEqual({
      reversed: false,
      reason: "blocked",
      blockers: [
        { label: "vehicle", count: 1 },
        { label: "repair order", count: 1 },
        { label: "appointment", count: 2 },
      ],
    });
    expect(await call(service, "locations.getLocation", { id: location.publicId })).toMatchObject({ publicId: location.publicId });
  });
});
