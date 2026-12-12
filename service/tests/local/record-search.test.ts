// The command palette's record search: the service matches, the window only shows.
import { describe, expect, it } from "vitest";

import { call, mutate, freshBusinessFile } from "./helpers";

describe("the record search", () => {
  it("finds records by any listed field, ignoring case in any script, at most five of a kind", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "locations.upsertLocation", { name: "HQ", type: "office" });
    await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Ελένη Παππά", country: "GRC" });
    await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", email: "jane@example.test", country: "GBR" });
    for (let i = 0; i < 7; i++) await mutate(service, "inventory.upsertInventorySupplier", { name: `Acme ${i}` });

    const greek = await call(service, "pageData.searchRecords", { query: "ελένη" });
    expect(greek.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Ελένη Παππά"]);
    // Accents fold too, as typed without them.
    const unaccented = await call(service, "pageData.searchRecords", { query: "ελενη" });
    expect(unaccented.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Ελένη Παππά"]);
    const supplier = await call(service, "inventory.listInventorySuppliers", { q: "ACME 3" });
    expect(supplier.map((s: { name: string }) => s.name)).toEqual(["Acme 3"]);

    const byEmail = await call(service, "pageData.searchRecords", { query: "EXAMPLE.test" });
    expect(byEmail.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Jane"]);

    const suppliers = await call(service, "pageData.searchRecords", { query: "acme" });
    expect(suppliers.suppliers).toHaveLength(5);
    expect(suppliers.customers).toEqual([]);

    await expect(call(service, "pageData.searchRecords", { query: "a" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
