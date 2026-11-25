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
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: vi.fn(),
  removeRpcListRow: vi.fn(),
  upsertRpcPageRow: vi.fn(),
  removeRpcPageRow: vi.fn(),
}));

describe("tracking and stock-count server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("edits a serial's warranty with a fresh client mutation id each time and refreshes the serial list", async () => {
    rpcMutationMock.mockResolvedValue({ id: "SER-1", serialNumber: "A1" });
    const { updateSerial } = await import("./tracking-storage");

    await updateSerial("SER-1", { warrantyUntil: "2027-01-31" });
    await updateSerial("SER-1", { notes: "Scratched" });

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(ref).toBe("tracking.updateSerial");
    expect(first).toEqual({ id: "SER-1", warrantyUntil: "2027-01-31", clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(["tracking.listSerials"]);
  });

  it("looks a serial up as a query", async () => {
    rpcQueryMock.mockResolvedValue({ found: false, matches: [] });
    const { lookupSerial } = await import("./tracking-storage");

    await lookupSerial("A1");

    expect(rpcQueryMock).toHaveBeenCalledWith("tracking.lookupSerial", { serialNumber: "A1" });
    expect(rpcMutationMock).not.toHaveBeenCalled();
  });

  it("reconciles a count under its own count id, with a fresh client mutation id, and refreshes the count-due list", async () => {
    rpcMutationMock.mockResolvedValue({ stockCount: { id: "CNT-1" } });
    const { reconcileInventoryStockCount } = await import("./storage");

    await reconcileInventoryStockCount("ITM-1", 7);
    await reconcileInventoryStockCount("ITM-1", 7);

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(ref).toBe("inventory.reconcileStockCount");
    expect(first).toMatchObject({
      syncId: expect.stringMatching(/^CNT-/),
      items: [expect.objectContaining({ itemId: "ITM-1", countedQuantity: 7 })],
    });
    expect(first.countNumber).toBe(first.syncId);
    expect(second.syncId).not.toBe(first.syncId);
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["inventory.listStockCounts", "inventory.listCountDueItems", "inventory.listInventoryItems"]),
    );
  });

  it("records stock into a lot with its expiry date", async () => {
    rpcMutationMock.mockResolvedValue({ id: "MOV-1", itemId: "ITM-1" });
    const { createStockMovement } = await import("./storage");

    await createStockMovement("ITM-1", {
      movementType: "in",
      quantity: 5,
      lots: [{ lotNumber: "L-1", quantity: 5, expiryDate: "2026-09-15" }],
    });

    expect(rpcMutationMock).toHaveBeenCalledWith(
      "inventory.createStockMovement",
      expect.objectContaining({
        itemId: "ITM-1",
        lots: [{ lotNumber: "L-1", quantity: 5, expiryDate: "2026-09-15" }],
        clientMutationId: expect.stringMatching(/^cmid-/),
      }),
    );
    // The registers change with the stock.
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["inventory.listStockMovements", "inventory.listInventoryItems", "tracking.listLots", "tracking.listSerials"]),
    );
  });
});
