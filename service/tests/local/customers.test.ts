import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { changeSettings, freshBusinessFile, inspect, versionOf } from "./helpers";

type SavedCustomer = { publicId: string; version: number; fullName: string; creditLimit: number | null; createdAt: number };

const upsert = (service: LocalService, args: Record<string, unknown>, source: "desktop" | `mcp:${string}` = "desktop") =>
  service.dispatch(
    "customers.upsertCustomer",
    { country: "GR", clientMutationId: crypto.randomUUID(), ...args },
    source,
  ) as Promise<SavedCustomer>;

describe("customer saves", () => {
  it("return the same result for a repeated client mutation id and create no duplicate row", async () => {
    const { service, path } = await freshBusinessFile();
    const args = { fullName: "Anna Konstantinou", clientMutationId: "cmid-1" };

    const first = await upsert(service, args);
    const repeated = await upsert(service, args);

    expect(repeated).toEqual(first);
    const db = await inspect(path);
    expect(db.all("SELECT public_id FROM customers")).toEqual([{ public_id: first.publicId }]);
    expect(db.all("SELECT count(*) AS n FROM mutation_receipts")).toEqual([{ n: 1 }]);
  });

  it("return the row the window reads: the publicId as id, the day it was added as customer since", async () => {
    const { service } = await freshBusinessFile();
    const saved = await upsert(service, { fullName: "Anna Konstantinou", clientMutationId: "cmid-1" });

    expect(saved).toMatchObject({
      id: saved.publicId,
      customerType: "individual",
      customerSince: new Date(saved.createdAt).toISOString(),
      totalPurchases: 0,
      customerSegment: "new",
      preferredContactMethod: "email",
    });
    expect(await service.dispatch("customers.listCustomers", {}, "desktop")).toEqual([saved]);
  });

  it("prefer the phone when one is given and no contact method is chosen, else email", async () => {
    const { service } = await freshBusinessFile();
    expect(await upsert(service, { fullName: "With phone", phone: "6912345678" })).toMatchObject({ preferredContactMethod: "phone" });
    expect(await upsert(service, { fullName: "No phone" })).toMatchObject({ preferredContactMethod: "email" });
    expect(await upsert(service, { fullName: "Chosen", phone: "6912345678", preferredContactMethod: "sms" })).toMatchObject({ preferredContactMethod: "sms" });
  });

  it("refuse a save carrying a stale version with the conflict error the UI handles", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await upsert(service, { fullName: "Giorgos Pappas" });
    const edited = await upsert(service, { id: created.publicId, fullName: "Giorgos Pappas Jr", expectedVersion: 1 });
    expect(edited.version).toBe(2);

    await expect(
      upsert(service, { id: created.publicId, fullName: "Stale edit", expectedVersion: 1 }),
    ).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      details: { expectedVersion: 1, currentVersion: 2 },
    });
    const db = await inspect(path);
    expect(db.all("SELECT full_name, version FROM customers")).toEqual([
      { full_name: "Giorgos Pappas Jr", version: 2 },
    ]);
  });

  it("round money to the business currency's decimals on save (2 for EUR, 0 for JPY, 3 for KWD)", async () => {
    const { service, path } = await freshBusinessFile();
    const eur = await upsert(service, { fullName: "Rounding Ltd", creditLimit: 1000.005 });
    expect(eur.creditLimit).toBe(1000.01);

    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "KWD" });
    const kwd = await upsert(service, { fullName: "Kuwait Trading", creditLimit: 1000.005 });
    expect(kwd.creditLimit).toBe(1000.005);

    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "JPY" });
    const jpy = await upsert(service, { fullName: "Tokyo Co", creditLimit: 1000.5 });
    expect(jpy.creditLimit).toBe(1001);

    const db = await inspect(path);
    expect(db.all("SELECT full_name, credit_limit FROM customers ORDER BY rowid")).toEqual([
      { full_name: "Rounding Ltd", credit_limit: 1000.01 },
      { full_name: "Kuwait Trading", credit_limit: 1000.005 },
      { full_name: "Tokyo Co", credit_limit: 1001 },
    ]);
  });

  it("are recorded in History with their change source instead of a user", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await upsert(service, { fullName: "Sofia Alexiou" }, "desktop");
    await upsert(service, { id: created.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", created.publicId), fullName: "Sofia Alexiou-Makri" }, "mcp:Test agent");

    const db = await inspect(path);
    expect(
      db.all(
        "SELECT action, change_source, entity_id, entity_label FROM activity_log ORDER BY rowid",
      ),
    ).toEqual([
      {
        action: "create",
        change_source: "desktop",
        entity_id: created.publicId,
        entity_label: "Sofia Alexiou",
      },
      {
        action: "update",
        change_source: "mcp:Test agent",
        entity_id: created.publicId,
        entity_label: "Sofia Alexiou-Makri",
      },
    ]);
  });

  it("serialise concurrent edits: one of two edits from the same version wins, the other conflicts", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await upsert(service, { fullName: "Two Windows" });

    const results = await Promise.allSettled([
      upsert(service, { id: created.publicId, fullName: "Window A", expectedVersion: 1 }),
      upsert(service, { id: created.publicId, fullName: "Window B", expectedVersion: 1 }),
    ]);

    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost.map((r) => r.reason.code)).toEqual(["VERSION_CONFLICT"]);
    const db = await inspect(path);
    expect(db.all("SELECT full_name, version FROM customers")).toEqual([
      { full_name: (won[0] as PromiseFulfilledResult<SavedCustomer>).value.fullName, version: 2 },
    ]);
  });

  it("store a tax ID that fails its country's check exactly as typed: the check only warns", async () => {
    const { service, path } = await freshBusinessFile();
    // Fabricated: a Greek ΑΦΜ with a wrong check digit, typed with its prefix and spaces.
    const saved = await upsert(service, { fullName: "Typo Ltd", country: "GRC", taxId: "el 123 456 784" });

    expect(await service.dispatch("customers.getCustomer", { id: saved.publicId }, "desktop")).toMatchObject({
      taxId: "el 123 456 784",
    });
    const db = await inspect(path);
    expect(db.all("SELECT tax_id FROM customers")).toEqual([{ tax_id: "el 123 456 784" }]);
  });

  it("roll back fully when the save fails after its receipt is claimed", async () => {
    const { service, path } = await freshBusinessFile();
    await expect(
      upsert(service, { fullName: "Nowhere Ltd", country: "Atlantis", clientMutationId: "cmid-retry" }),
    ).rejects.toMatchObject({ status: 400, message: "Customer country is invalid" });

    // The claimed receipt was rolled back, so the same id can be used again.
    const saved = await upsert(service, { fullName: "Nowhere Ltd", country: "GR", clientMutationId: "cmid-retry" });
    const db = await inspect(path);
    expect(db.all("SELECT public_id FROM customers")).toEqual([{ public_id: saved.publicId }]);
    expect(db.all("SELECT client_mutation_id FROM mutation_receipts")).toEqual([
      { client_mutation_id: "cmid-retry" },
    ]);
  });
});
