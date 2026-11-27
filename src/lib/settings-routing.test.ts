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
    rpcQuery: vi.fn(),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  invalidateAllRpc: () => {},
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

// Every page that shows a setting, whichever settings RPC changed it.
const SETTINGS_PAGES = [
  "settings.getSettings",
  "pageData.getDashboardPageData",
  "pageData.getRegisterClosurePageData",
];

const WRITES: Array<{ name: string; rpc: string; save: () => Promise<unknown> }> = [
  {
    name: "a tax code",
    rpc: "settings.saveTaxCode",
    save: async () =>
      (await import("./taxes-storage")).saveTaxCode({ id: "gst", label: { en: "GST" }, rate: 5, kind: "standard", note: {}, applyOnTop: false }),
  },
  {
    name: "a tax group",
    rpc: "settings.saveTaxGroup",
    save: async () => (await import("./taxes-storage")).saveTaxGroup({ id: "g", label: { en: "G" }, codes: ["gst"] }),
  },
  {
    name: "whether prices include tax",
    rpc: "settings.updateCountrySettings",
    save: async () => (await import("./taxes-storage")).savePricesIncludeTax(true),
  },
  {
    name: "a document series",
    rpc: "settings.saveDocumentSeries",
    save: async () => (await import("./document-series-storage")).saveDocumentSeries({ kind: "invoice", prefix: "INV", yearlyReset: true } as never),
  },
  {
    name: "the document notice switch",
    rpc: "settings.updateCountrySettings",
    save: async () =>
      (await import("./document-series-storage")).switchDocumentNotice({ notice: { text: {}, on: true } } as never, false),
  },
  {
    name: "the check-in log switch",
    rpc: "settings.updateCountrySettings",
    save: async () => (await import("./vehicles-storage")).setCheckInAutoEntries(true),
  },
  {
    name: "the purchase-order approval threshold",
    rpc: "settings.updateProcurementSettings",
    save: async () => (await import("./settings-storage")).saveProcurementSettings({ poApprovalThreshold: 500 }),
  },
  {
    name: "the schedule rules",
    rpc: "settings.updateScheduleSettings",
    save: async () => (await import("./appointments-storage")).saveScheduleSettings({ timeZone: "Europe/Berlin" }),
  },
  {
    name: "the business time zone",
    rpc: "settings.updateTimeZone",
    save: async () => (await import("./storage")).saveBusinessTimeZone("Europe/Berlin"),
  },
];

describe.each(WRITES)("saving $name", ({ rpc, save }) => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({});
    invalidateRpcMock.mockReset();
  });

  it("sends a fresh client mutation id each time and refreshes every page that shows settings", async () => {
    await save();
    await save();

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(String(ref)).toBe(rpc);
    expect(first.clientMutationId).toMatch(/^cmid-/);
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toEqual(expect.arrayContaining(SETTINGS_PAGES));
  });
});

describe("saving the purchase-order approval threshold", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({});
  });

  it("sends the threshold, or null to turn approvals off", async () => {
    const { saveProcurementSettings } = await import("./settings-storage");

    await saveProcurementSettings({ poApprovalThreshold: null });
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({ poApprovalThreshold: null, clientMutationId: expect.stringMatching(/^cmid-/) });
  });
});
