import { describe, expect, it } from "vitest";

import { freshBusinessFile, inspect } from "./helpers";

// Fabricated issuer details; the tax ID is checksum-valid for Greece.
const ISSUER = {
  companyName: "Example Workshop Ltd",
  taxId: "123456783",
  taxOffice: "Athens A",
  businessProfession: "Vehicle repair",
  street: "Example Street",
  streetNumber: "12",
  city: "Athens",
  postalCode: "10431",
  region: "Attica",
};

describe("business profile", () => {
  it("starts empty, so a new business file is usable without one", async () => {
    const { service } = await freshBusinessFile();

    expect(await service.dispatch("businessProfile.getBusinessProfile", {}, "desktop")).toMatchObject({
      companyName: "",
      taxId: "",
      city: "",
      version: 0,
    });
  });

  it("saves issuer details through dispatch and reads them back", async () => {
    const { service, path } = await freshBusinessFile();

    await service.dispatch("businessProfile.saveBusinessProfile", { ...ISSUER, clientMutationId: "c1" }, "desktop");
    await service.dispatch(
      "businessProfile.saveBusinessProfile",
      { ...ISSUER, city: "Piraeus", expectedVersion: 1, clientMutationId: "c2" },
      "mcp:Test agent",
    );

    expect(await service.dispatch("businessProfile.getBusinessProfile", {}, "desktop")).toMatchObject({
      ...ISSUER,
      city: "Piraeus",
      version: 2,
    });
    const db = await inspect(path);
    expect(db.all("SELECT organization_id, updated_by_user_id FROM business_profile")).toEqual([
      { organization_id: "local", updated_by_user_id: null },
    ]);
    expect(
      db.all("SELECT action, entity_type, change_source, actor_user_id FROM activity_log ORDER BY rowid"),
    ).toEqual([
      { action: "create", entity_type: "business_profile", change_source: "desktop", actor_user_id: null },
      { action: "update", entity_type: "business_profile", change_source: "mcp:Test agent", actor_user_id: null },
    ]);
  });

  it("replays a repeated client mutation id and refuses a stale version", async () => {
    const { service, path } = await freshBusinessFile();

    const first = await service.dispatch("businessProfile.saveBusinessProfile", { ...ISSUER, clientMutationId: "c1" }, "desktop");
    const replay = await service.dispatch("businessProfile.saveBusinessProfile", { ...ISSUER, clientMutationId: "c1" }, "desktop");
    expect(replay).toEqual(first);
    await service.dispatch(
      "businessProfile.saveBusinessProfile",
      { ...ISSUER, city: "Piraeus", expectedVersion: 1, clientMutationId: "c2" },
      "desktop",
    );
    await expect(
      service.dispatch(
        "businessProfile.saveBusinessProfile",
        { ...ISSUER, companyName: "Late edit", expectedVersion: 1, clientMutationId: "c3" },
        "desktop",
      ),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    const db = await inspect(path);
    expect(db.all("SELECT company_name, city, version FROM business_profile")).toEqual([
      { company_name: ISSUER.companyName, city: "Piraeus", version: 2 },
    ]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 2 }]);
  });
});
