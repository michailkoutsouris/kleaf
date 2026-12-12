import { describe, expect, it } from "vitest";

import { serveRpc } from "@/test/service";

import { createCatalogItem, updateCatalogItem, type StoreCatalogItem } from "./catalog-storage";

const existing = {
  id: "PSV-AAAA0001",
  version: 2,
  templateId: "TPL-AAAA0001",
  customName: "Oil change",
  defaultPrice: 40,
  vatRate: 24,
  taxGroupId: null,
  itemType: "service",
  unitLabel: "pcs",
  notes: "Synthetic only",
  isActive: true,
  isAppointmentTopic: true,
  appointmentDurationMinutes: 30,
  isMadeInHouse: false,
} as unknown as StoreCatalogItem;

/** What the save sent; the service answers with `existing`. */
function sent() {
  const service = serveRpc({ "catalog.upsertCatalogItem": existing as never });
  return () => service.sent("catalog.upsertCatalogItem")[0];
}

describe("updateCatalogItem", () => {
  it("sends notes the edit cleared as cleared", async () => {
    const body = sent();
    await updateCatalogItem(existing, { customName: "Oil change", notes: undefined });
    expect(body()).toMatchObject({ id: "PSV-AAAA0001", expectedVersion: 2 });
    expect(body()).not.toHaveProperty("notes");
  });

  it("keeps the notes a partial patch leaves out", async () => {
    const body = sent();
    await updateCatalogItem(existing, { isActive: false });
    expect(body()).toMatchObject({ notes: "Synthetic only", isActive: false });
  });
});

describe("createCatalogItem", () => {
  it("sends the payload as given, without an id: the service names the new item", async () => {
    const body = sent();
    await createCatalogItem({ templateId: "TPL-AAAA0001", customName: "Brake check", defaultPrice: 25, itemType: "service" });
    expect(body()).toMatchObject({ templateId: "TPL-AAAA0001", customName: "Brake check", defaultPrice: 25, itemType: "service" });
    expect(body().id).toBeUndefined();
  });
});
