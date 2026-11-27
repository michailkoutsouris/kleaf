import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const mutationIds = vi.hoisted(() => ({ next: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds.next}`,
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

const gst = { id: "gst", label: { en: "GST" }, rate: 5, kind: "standard" as const, note: {}, applyOnTop: false };

describe("tax codes and groups storage routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({ taxCodes: [], taxGroups: [], defaultTaxGroup: null });
    invalidateRpcMock.mockReset();
  });

  it("saves a tax code with a fresh client mutation id each time and refreshes the tax settings", async () => {
    const { saveTaxCode } = await import("./taxes-storage");

    await saveTaxCode(gst);
    await saveTaxCode({ ...gst, label: { en: "Goods and services tax" }, rate: 6 });

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(String(ref)).toBe("settings.saveTaxCode");
    expect(first).toEqual({ ...gst, clientMutationId: "cmid-1" });
    expect(second).toEqual({ ...gst, label: { en: "Goods and services tax" }, rate: 6, clientMutationId: "cmid-2" });
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toContain("settings.getSettings");
  });

  it("saves a tax group, as the default when asked, and refreshes the tax settings", async () => {
    const { saveTaxGroup } = await import("./taxes-storage");

    await saveTaxGroup({ id: "gst-pst", label: { en: "GST + PST" }, codes: ["gst", "pst"] }, { isDefault: true });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("settings.saveTaxGroup");
    expect(args).toEqual({
      id: "gst-pst",
      label: { en: "GST + PST" },
      codes: ["gst", "pst"],
      isDefault: true,
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toContain("settings.getSettings");
  });

  it("saves whether catalog prices include tax with a fresh client mutation id, refreshing the settings and resolved prices", async () => {
    const { savePricesIncludeTax } = await import("./taxes-storage");

    await savePricesIncludeTax(false);
    await savePricesIncludeTax(true);

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(String(ref)).toBe("settings.updateCountrySettings");
    expect(first).toEqual({ pricesIncludeTax: false, clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second).toEqual({ pricesIncludeTax: true, clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toEqual(
      expect.arrayContaining(["settings.getSettings", "priceLists.getResolvedPrices"]),
    );
  });
});
