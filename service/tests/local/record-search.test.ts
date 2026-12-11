// The command palette's record search: the service matches, the window only shows.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

describe("the record search", () => {
  it("finds records by any listed field, ignoring case in any script, at most five of a kind", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "locations.upsertLocation", { name: "HQ", type: "office" });
    await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Ελένη Παππά", country: "GRC" });
    await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", email: "jane@example.test", country: "GBR" });
    for (let i = 0; i < 7; i++) await mutate(service, "inventory.upsertInventorySupplier", { name: `Acme ${i}` });

    const greek = await call(service, "pageData.searchRecords", { query: "ελένη" });
    expect(greek.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Ελένη Παππά"]);

    const byEmail = await call(service, "pageData.searchRecords", { query: "EXAMPLE.test" });
    expect(byEmail.customers.map((c: { fullName: string }) => c.fullName)).toEqual(["Jane"]);

    const suppliers = await call(service, "pageData.searchRecords", { query: "acme" });
    expect(suppliers.suppliers).toHaveLength(5);
    expect(suppliers.customers).toEqual([]);

    await expect(call(service, "pageData.searchRecords", { query: "a" })).rejects.toThrow();
  });
});
