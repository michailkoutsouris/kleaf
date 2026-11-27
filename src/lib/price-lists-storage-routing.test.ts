import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const mutationIds = vi.hoisted(() => ({ next: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds.next}`,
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
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toContain("priceLists.listPriceLists");
  });

  it("saves whether a list's prices include tax, with a fresh cmid per save, and refreshes the lists and resolved prices", async () => {
    rpcMutationMock.mockResolvedValue({ id: "PLS-TEST0001", items: [] });
    const { savePriceList } = await import("./price-lists-storage");

    await savePriceList({ name: "Wholesale", pricesIncludeTax: false, items: [] });
    await savePriceList({ id: "PLS-TEST0001", name: "Wholesale", pricesIncludeTax: true, items: [] });

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(String(ref)).toBe("priceLists.upsertPriceList");
    expect(first).toEqual({ name: "Wholesale", pricesIncludeTax: false, items: [], clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second).toMatchObject({ id: "PLS-TEST0001", pricesIncludeTax: true });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toEqual(
      expect.arrayContaining(["priceLists.listPriceLists", "priceLists.getResolvedPrices"]),
    );
  });

  it("deletes a price list by id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deletePriceList } = await import("./price-lists-storage");

    await deletePriceList("PLS-TEST0001");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("priceLists.deletePriceList");
    expect(args).toMatchObject({ id: "PLS-TEST0001", clientMutationId: expect.stringMatching(/^cmid-/) });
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
