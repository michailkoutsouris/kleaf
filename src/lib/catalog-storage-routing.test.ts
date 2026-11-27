import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const nextId = vi.hoisted(() => ({ n: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++nextId.n}`,
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: vi.fn(),
  removeRpcListRow: vi.fn(),
  upsertRpcPageRow: vi.fn(),
  removeRpcPageRow: vi.fn(),
}));

const CATALOG_QUERIES = ["catalog.listCatalogItems", "catalog.getCatalogItem", "pageData.getProductsServicesPageData"];
const EXISTING = {
  id: "PSV-TEST0001",
  templateId: "TPL-NACE9621",
  customName: "Haircut",
  defaultPrice: 15,
  vatRate: 24,
  itemType: "service",
  unitLabel: "service",
  isActive: true,
  isMadeInHouse: false,
  locationId: "LOC-TEST0001",
  taxGroupId: "vat-13",
};

describe("catalog storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({ id: "PSV-TEST0001" });
    rpcQueryMock.mockReset().mockResolvedValue([EXISTING]);
    invalidateRpcMock.mockReset();
  });

  it("creates an item as the type the owner chose, with no classification code, and a fresh client mutation id each time", async () => {
    const { createCatalogItem } = await import("./storage");
    const values = { customName: "Window cleaning", defaultPrice: 30, vatRate: 24, taxGroupId: "vat-24", unitLabel: "hour", itemType: "service" as const };

    await createCatalogItem({ ...values, manualTemplate: { templateName: "Window cleaning", itemType: "service" } });
    await createCatalogItem({ ...values, customName: "Haircut", templateId: "TPL-NACE9621" });

    const [[firstRef, first], [secondRef, second]] = rpcMutationMock.mock.calls;
    expect([firstRef, secondRef]).toEqual(["catalog.upsertCatalogItem", "catalog.upsertCatalogItem"]);
    expect(first).toMatchObject({
      customName: "Window cleaning",
      itemType: "service",
      taxGroupId: "vat-24",
      unitLabel: "hour",
      manualTemplate: { templateName: "Window cleaning", itemType: "service" },
    });
    expect(first.manualTemplate.categoryCode).toBeUndefined();
    expect(second).toMatchObject({ customName: "Haircut", templateId: "TPL-NACE9621", itemType: "service" });
    expect(first.clientMutationId).toMatch(/^cmid-/);
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(CATALOG_QUERIES);
  });

  it("edits an item over the server's row, changing its type and tax group only when the owner does", async () => {
    const { updateCatalogItem } = await import("./storage");

    await updateCatalogItem("PSV-TEST0001", { defaultPrice: 18 });
    await updateCatalogItem("PSV-TEST0001", { itemType: "product", taxGroupId: "vat-6" });

    const [[, kept], [, changed]] = rpcMutationMock.mock.calls;
    expect(kept).toMatchObject({ id: "PSV-TEST0001", templateId: "TPL-NACE9621", defaultPrice: 18, itemType: "service", taxGroupId: "vat-13" });
    expect(changed).toMatchObject({ taxGroupId: "vat-6" });
    expect(changed).toMatchObject({ id: "PSV-TEST0001", defaultPrice: 15, itemType: "product", locationId: "LOC-TEST0001" });
    expect(changed.clientMutationId).not.toBe(kept.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(CATALOG_QUERIES);
  });

  it("deletes an item by id, passing cascade only when asked", async () => {
    const { deleteCatalogItem } = await import("./storage");

    await deleteCatalogItem("PSV-TEST0001");
    await deleteCatalogItem("PSV-TEST0001", true);

    expect(rpcMutationMock.mock.calls).toEqual([
      ["catalog.deleteCatalogItem", { id: "PSV-TEST0001", clientMutationId: expect.stringMatching(/^cmid-/) }],
      ["catalog.deleteCatalogItem", { id: "PSV-TEST0001", cascade: true, clientMutationId: expect.stringMatching(/^cmid-/) }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(CATALOG_QUERIES);
  });

  it("saves and removes a bundle's items and refreshes the bundle and the catalog", async () => {
    const { removeBundleComponent, saveBundleComponent } = await import("./storage");

    await saveBundleComponent("PSV-BUNDLE01", { childProductId: "PSV-CHILD001", quantityRequired: 2 });
    await removeBundleComponent("PSV-BUNDLE01", "PBC-TEST0001");

    const [[saveRef, saved], [removeRef, removed]] = rpcMutationMock.mock.calls;
    expect(saveRef).toBe("productBundles.upsertBundleComponent");
    expect(saved).toMatchObject({ productId: "PSV-BUNDLE01", childProductId: "PSV-CHILD001", quantityRequired: 2 });
    expect(saved.id).toMatch(/^PBC-/);
    expect(removeRef).toBe("productBundles.deleteBundleComponent");
    expect(removed).toEqual({ productId: "PSV-BUNDLE01", componentId: "PBC-TEST0001", clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(saved.clientMutationId).not.toBe(removed.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["productBundles.listBundleComponents", "catalog.listCatalogItems"]),
    );
  });
});
