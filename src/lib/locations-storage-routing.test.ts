import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcListRowMock = vi.hoisted(() => vi.fn());
const nextId = vi.hoisted(() => ({ n: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++nextId.n}`,
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: (...args: unknown[]) => upsertRpcListRowMock(...args),
}));

describe("locations storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({ publicId: "LOC-TEST0001" });
    invalidateRpcMock.mockReset();
    upsertRpcListRowMock.mockReset();
  });

  it("saves a location, or makes it the default, with a fresh client mutation id each time", async () => {
    const { saveLocation } = await import("./locations-storage");

    await saveLocation({ name: "North Depot", type: "warehouse", city: "Patras" });
    await saveLocation({ id: "LOC-TEST0001", name: "North Depot", type: "warehouse", isDefault: true });

    const [[firstRef, first], [secondRef, second]] = rpcMutationMock.mock.calls;
    expect([firstRef, secondRef]).toEqual(["locations.upsertLocation", "locations.upsertLocation"]);
    expect(first).toMatchObject({ name: "North Depot", type: "warehouse", city: "Patras" });
    expect(second).toMatchObject({ id: "LOC-TEST0001", name: "North Depot", isDefault: true });
    expect(first.clientMutationId).toMatch(/^cmid-/);
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(["locations.listLocations"]);
    // The saved location is in the cached list at once, so a picker can show it before the refetch.
    expect(upsertRpcListRowMock).toHaveBeenCalledWith("locations.listLocations", { publicId: "LOC-TEST0001" });
  });

  it("deletes a location by id, passing cascade, and refreshes the list", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteLocation } = await import("./locations-storage");

    await deleteLocation("LOC-TEST0001");

    expect(rpcMutationMock).toHaveBeenCalledWith("locations.deleteLocation", {
      id: "LOC-TEST0001",
      cascade: undefined,
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(["locations.listLocations"]);
  });
});
