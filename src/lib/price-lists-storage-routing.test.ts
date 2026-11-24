import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => "cmid-test",
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

describe("price-lists storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("saves a price list with tiers, fresh cmid, and invalidates", async () => {
    rpcMutationMock.mockResolvedValue({ id: "PLS-TEST0001", items: [] });
    const { savePriceList } = await import("./price-lists-storage");

    await savePriceList({
      name: "Wholesale",
      adjustmentPercent: -10,
      items: [{ catalogItemId: "PSV-AAAA0001", minQuantity: 10, unitPrice: 80 }],
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("priceLists.upsertPriceList");
    expect(args).toMatchObject({
      name: "Wholesale",
      adjustmentPercent: -10,
      items: [{ catalogItemId: "PSV-AAAA0001", minQuantity: 10, unitPrice: 80 }],
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toContain("priceLists.listPriceLists");
  });

  it("deletes a price list by id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deletePriceList } = await import("./price-lists-storage");

    await deletePriceList("PLS-TEST0001");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("priceLists.deletePriceList");
    expect(args).toMatchObject({ id: "PLS-TEST0001", clientMutationId: "cmid-test" });
    expect(invalidateRpcMock).toHaveBeenCalled();
  });

  it("resolves prices via the read RPC (no cmid, no invalidate)", async () => {
    rpcQueryMock.mockResolvedValue({ priceListId: null, priceListName: null, prices: [] });
    const { getResolvedPrices } = await import("./price-lists-storage");

    await getResolvedPrices("CUS-AAAA0001", [{ catalogItemId: "PSV-AAAA0001", quantity: 3 }]);

    const [ref, args] = rpcQueryMock.mock.calls[0];
    expect(String(ref)).toBe("priceLists.getResolvedPrices");
    expect(args).toMatchObject({
      customerId: "CUS-AAAA0001",
      lines: [{ catalogItemId: "PSV-AAAA0001", quantity: 3 }],
    });
    expect(invalidateRpcMock).not.toHaveBeenCalled();
  });

  it("fetches credit status via the customers read RPC", async () => {
    rpcQueryMock.mockResolvedValue({ creditLimit: 500, outstanding: 450, available: 50 });
    const { getCreditStatus } = await import("./price-lists-storage");

    const result = await getCreditStatus("CUS-AAAA0001");

    const [ref, args] = rpcQueryMock.mock.calls[0];
    expect(String(ref)).toBe("customers.getCreditStatus");
    expect(args).toMatchObject({ customerId: "CUS-AAAA0001" });
    expect(result.available).toBe(50);
  });
});
