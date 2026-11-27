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

describe("document series storage routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({ documentSeries: [] });
    invalidateRpcMock.mockReset();
  });

  it("saves a kind's prefix and yearly restart with a fresh client mutation id each time and refreshes the series", async () => {
    const { saveDocumentSeries } = await import("./document-series-storage");

    await saveDocumentSeries({ kind: "invoice", prefix: "A", yearlyReset: true });
    await saveDocumentSeries({ kind: "receipt", prefix: "B", yearlyReset: false });

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(String(ref)).toBe("settings.saveDocumentSeries");
    expect(first).toEqual({ kind: "invoice", prefix: "A", yearlyReset: true, clientMutationId: "cmid-1" });
    expect(second).toEqual({ kind: "receipt", prefix: "B", yearlyReset: false, clientMutationId: "cmid-2" });
    expect(invalidateRpcMock).toHaveBeenCalledTimes(2);
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toEqual(["settings.getSettings"]);
  });
});
