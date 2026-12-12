// The command palette's record search: the service matches, the window only shows.
import { describe, expect, it } from "vitest";

import { call, mutate, freshBusinessFile, addLocation } from "./helpers";

describe("the record search", () => {
  it("finds records by any listed field, ignoring case in any script, at most five of a kind", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "HQ", "office");
    await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Ελένη Παππά", country: "GRC" });
    await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", email: "jane@example.test", country: "GBR" });
    for (let i = 0; i < 7; i++) await mutate(service, "suppliers.upsertSupplier", { name: `Acme ${i}` });

    const greek = await call(service, "pageData.searchRecords", { query: "ελένη" });
    expect(greek.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Ελένη Παππά"]);
    // Accents fold too, as typed without them.
    const unaccented = await call(service, "pageData.searchRecords", { query: "ελενη" });
    expect(unaccented.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Ελένη Παππά"]);
    const supplier = await call(service, "suppliers.listSuppliers", { q: "ACME 3" });
    expect(supplier.map((s: { name: string }) => s.name)).toEqual(["Acme 3"]);

    const byEmail = await call(service, "pageData.searchRecords", { query: "EXAMPLE.test" });
    expect(byEmail.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Jane"]);

    const suppliers = await call(service, "pageData.searchRecords", { query: "acme" });
    expect(suppliers.suppliers).toHaveLength(5);
    expect(suppliers.customers).toEqual([]);

    await expect(call(service, "pageData.searchRecords", { query: "a" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  // Every surface reads one field list per kind (SEARCH_FIELDS): what the list
  // filter finds, the record search finds too.
  it("finds a record by the same fields in the list filter and the record search", async () => {
    const { service } = await freshBusinessFile();
    const shop = await addLocation(service, "HQ", "office");
    await mutate(service, "suppliers.upsertSupplier", { name: "Acme", legalName: "Northwind Trading SA" });
    await mutate(service, "inventory.upsertInventoryItem", { locationId: shop.publicId, name: "Wiper blade", sku: "WB-1", barcode: "5201234567890", unit: "pcs" });

    expect((await call(service, "suppliers.listSuppliers", { q: "northwind" })).map((s: { name: string }) => s.name)).toEqual(["Acme"]);
    expect((await call(service, "pageData.searchRecords", { query: "northwind" })).suppliers.map((s: { name: string }) => s.name)).toEqual(["Acme"]);
    expect((await call(service, "inventory.listInventoryItems", { q: "52012345" })).map((i: { name: string }) => i.name)).toEqual(["Wiper blade"]);
    expect((await call(service, "pageData.searchRecords", { query: "52012345" })).inventoryItems.map((i: { name: string }) => i.name)).toEqual(["Wiper blade"]);
  });
});
