// Drives the real customer handlers through the local service and checks
// History is written correctly (create, update) and once (no second entry on a
// retry).
import { describe, expect, it } from "vitest";

import { freshBusinessFile, inspect, versionOf } from "./helpers";

describe("customer handlers write History", () => {
  it("logs create, update and a retried create exactly once, and list shows the result", async () => {
    const { service, path } = await freshBusinessFile();
    const call = (name: string, args: Record<string, unknown>) => service.dispatch(name, args, "desktop") as Promise<any>;
    const db = await inspect(path);
    const acts = (action: string) =>
      db
        .all("SELECT * FROM activity_log WHERE action = ? ORDER BY created_at", action)
        .map((row) => ({ ...row, before: JSON.parse(row.before), after: JSON.parse(row.after) }));

    const created = await call("customers.upsertCustomer", {
      customerType: "individual",
      fullName: "Nikos Test",
      country: "GR",
      clientMutationId: "cmid-1",
    });
    const pub = created.public_id ?? created.publicId;
    let createRows = acts("create");
    expect(createRows).toHaveLength(1);
    expect(createRows[0].entity_type).toBe("customer");
    expect(createRows[0]).toMatchObject({ change_source: "desktop", entity_label: "Nikos Test" });
    expect(createRows[0].after.full_name).toBe("Nikos Test"); // snapshot is snake_case
    expect(createRows[0].before).toBeNull();

    // A retry with the same clientMutationId replays its receipt: no new entry.
    await call("customers.upsertCustomer", {
      customerType: "individual",
      fullName: "Nikos Test",
      country: "GR",
      clientMutationId: "cmid-1",
    });
    createRows = acts("create");
    expect(createRows).toHaveLength(1);

    await call("customers.upsertCustomer", {
      id: pub,
      expectedVersion: await versionOf(service, "customers.getCustomer", pub),
      customerType: "individual",
      fullName: "Nikos Renamed",
      country: "GR",
      clientMutationId: "cmid-2",
    });
    const updateRows = acts("update");
    expect(updateRows).toHaveLength(1);
    expect(updateRows[0].before.full_name).toBe("Nikos Test");
    expect(updateRows[0].after.full_name).toBe("Nikos Renamed");

    // Every saved customer, by name.
    await call("customers.upsertCustomer", { fullName: "Anna Alpha", country: "GR", clientMutationId: "cmid-3" });
    const listed = await call("customers.listCustomers", {});
    expect(listed.map((c: any) => c.fullName)).toEqual(["Anna Alpha", "Nikos Renamed"]);
    expect(await call("customers.getCustomer", { id: pub })).toMatchObject({ publicId: pub, fullName: "Nikos Renamed" });
  });

  it("refuses a client mutation id reused with different arguments", async () => {
    const { service } = await freshBusinessFile();
    const save = (fullName: string) =>
      service.dispatch("customers.upsertCustomer", { fullName, country: "GR", clientMutationId: "cmid-1" }, "desktop");
    await save("First");
    await expect(save("Second")).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("logs a delete once, and refuses an absent row writing nothing", async () => {
    const { service, path } = await freshBusinessFile();
    const call = (name: string, args: Record<string, unknown>) => service.dispatch(name, args, "desktop") as Promise<any>;
    const created = await call("customers.upsertCustomer", { fullName: "Nikos Test", country: "GR", clientMutationId: "cmid-1" });

    await call("customers.deleteCustomer", { id: created.publicId, clientMutationId: "cmid-del" });
    await call("customers.deleteCustomer", { id: created.publicId, clientMutationId: "cmid-del" });
    await expect(call("customers.deleteCustomer", { id: "CUS-ABSENT00", clientMutationId: "cmid-absent" })).rejects.toMatchObject({
      status: 404,
    });

    const db = await inspect(path);
    const deletes = db.all("SELECT entity_public_id, before, after FROM activity_log WHERE action = 'delete'");
    expect(deletes).toHaveLength(1);
    expect(deletes[0].entity_public_id).toBe(created.publicId);
    expect(JSON.parse(deletes[0].before).full_name).toBe("Nikos Test");
    expect(deletes[0].after).toBeNull();
  });
});

describe("a change History can't record", () => {
  it("is not saved: a History write that fails rolls the change back (STA-4)", async () => {
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    db.run("CREATE TRIGGER refuse_history BEFORE INSERT ON activity_log BEGIN SELECT RAISE(ABORT, 'no history'); END");

    await expect(
      service.dispatch("customers.upsertCustomer", { fullName: "Unrecorded", country: "GR", clientMutationId: crypto.randomUUID() }, "desktop"),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(db.all("SELECT public_id FROM customers")).toEqual([]);
  });
});
