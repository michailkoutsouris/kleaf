import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const createClientMutationIdMock = vi.hoisted(() => vi.fn(() => "cmid-test"));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => createClientMutationIdMock(),
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

type Storage = typeof import("./storage");

const KINDS: Array<{
  kind: string;
  preview: keyof Storage;
  run: keyof Storage;
  previewRpc: string;
  importRpc: string;
  request: Record<string, unknown>;
  refreshed: string[];
}> = [
  {
    kind: "customers",
    preview: "previewCustomerImport",
    run: "importCustomers",
    previewRpc: "customers.getImportPreview",
    importRpc: "customers.importCustomers",
    request: { rows: [["Maria Papadopoulou", "GR"]], mapping: { fullName: 0, country: 1 }, fileName: "clients.csv" },
    refreshed: ["customers.listCustomers", "customers.getCustomerStats"],
  },
  {
    kind: "suppliers",
    preview: "previewSupplierImport",
    run: "importSuppliers",
    previewRpc: "inventory.getSupplierImportPreview",
    importRpc: "inventory.importSuppliers",
    request: { rows: [["Acme Parts", "GR"]], mapping: { name: 0, country: 1 }, fileName: "suppliers.csv" },
    refreshed: ["inventory.listInventorySuppliers", "inventory.getInventorySupplier", "pageData.getProcurementPageData"],
  },
  {
    kind: "catalog items",
    preview: "previewCatalogImport",
    run: "importCatalogItems",
    previewRpc: "catalog.getImportPreview",
    importRpc: "catalog.importCatalogItems",
    request: { rows: [["Brake pads", "35"]], mapping: { name: 0, defaultPrice: 1 }, itemType: "product", fileName: "catalog.xlsx" },
    refreshed: ["catalog.listCatalogItems", "catalog.getCatalogItem", "pageData.getProductsServicesPageData"],
  },
  {
    kind: "opening stock",
    preview: "previewOpeningStockImport",
    run: "importOpeningStock",
    previewRpc: "inventory.getOpeningStockImportPreview",
    importRpc: "inventory.importOpeningStock",
    request: { rows: [["BOLT-1", "Bolt", "120"]], mapping: { sku: 0, name: 1, quantity: 2 }, fileName: "stock.csv" },
    refreshed: [
      "inventory.listInventoryItems",
      "inventory.getInventoryItem",
      "inventory.listStockMovements",
      "inventory.listLowStockItems",
      "pageData.getInventoryPageData",
    ],
  },
];

describe.each(KINDS)("$kind import routing", ({ preview, run, previewRpc, importRpc, request, refreshed }) => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("previews as a read, with no client mutation id", async () => {
    rpcQueryMock.mockResolvedValue({ records: [], errors: [] });
    const storage = await import("./storage");

    await (storage[preview] as (r: unknown) => Promise<unknown>)(request);
    expect(rpcQueryMock).toHaveBeenCalledWith(previewRpc, request);
    expect(rpcMutationMock).not.toHaveBeenCalled();
  });

  it("imports with a fresh client mutation id per submit and refreshes its module's queries and History", async () => {
    rpcMutationMock.mockResolvedValue({ imported: 1, publicIds: ["X-1"] });
    createClientMutationIdMock.mockReturnValueOnce("cmid-first").mockReturnValueOnce("cmid-second");
    const storage = await import("./storage");
    const importRows = storage[run] as (r: unknown) => Promise<unknown>;

    expect(await importRows(request)).toEqual({ imported: 1, publicIds: ["X-1"] });
    await importRows(request);

    expect(rpcMutationMock.mock.calls).toEqual([
      [importRpc, { ...request, clientMutationId: "cmid-first" }],
      [importRpc, { ...request, clientMutationId: "cmid-second" }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining([...refreshed, "activity.list"]));
  });

  it("refreshes nothing when the import is refused", async () => {
    rpcMutationMock.mockRejectedValue(Object.assign(new Error("Some rows can't be imported"), { code: "IMPORT_ROWS_INVALID" }));
    const storage = await import("./storage");

    await expect((storage[run] as (r: unknown) => Promise<unknown>)(request)).rejects.toMatchObject({ code: "IMPORT_ROWS_INVALID" });
    expect(invalidateRpcMock).not.toHaveBeenCalled();
  });
});
