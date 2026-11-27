import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcListRowMock = vi.hoisted(() => vi.fn());
const removeRpcListRowMock = vi.hoisted(() => vi.fn());
const upsertRpcPageRowMock = vi.hoisted(() => vi.fn());
const removeRpcPageRowMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  class RpcAuthUnavailableError extends Error {
    sessionExpired: boolean;
    constructor(message = "Authentication is unavailable", sessionExpired = false) {
      super(message);
      this.sessionExpired = sessionExpired;
    }
  }
  return {
    rpcApi: api,
    isRpcConfigured: true,
    RpcAuthUnavailableError,
    createClientMutationId: () => "cmid-test",
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: (...args: unknown[]) => upsertRpcListRowMock(...args),
  removeRpcListRow: (...args: unknown[]) => removeRpcListRowMock(...args),
  upsertRpcPageRow: (...args: unknown[]) => upsertRpcPageRowMock(...args),
  removeRpcPageRow: (...args: unknown[]) => removeRpcPageRowMock(...args),
}));

describe("procurement server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcListRowMock.mockReset();
    removeRpcListRowMock.mockReset();
    upsertRpcPageRowMock.mockReset();
    removeRpcPageRowMock.mockReset();
  });

  it("uploads a supplier avatar inside the avatar update and refreshes the supplier queries", async () => {
    rpcMutationMock.mockResolvedValue({ id: "SUP-1", avatarUrl: "/api/files/file-1" });
    const { updateInventorySupplierAvatar } = await import("./storage");

    await updateInventorySupplierAvatar("SUP-1", new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }));
    await updateInventorySupplierAvatar("SUP-1", null);
    expect(rpcMutationMock.mock.calls).toEqual([
      [
        "inventory.updateInventorySupplierAvatar",
        { id: "SUP-1", file: { mimeType: "image/jpeg", data: "/9j/" }, clientMutationId: "cmid-test" },
      ],
      ["inventory.updateInventorySupplierAvatar", { id: "SUP-1", file: null, clientMutationId: "cmid-test" }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["inventory.listInventorySuppliers", "inventory.getInventorySupplier"]),
    );
  });

  it("routes supplier upserts with a client public id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "SUP-1", name: "ACME" });
    const { saveInventorySupplier } = await import("./storage");

    await saveInventorySupplier({ name: "ACME" });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("inventory.upsertInventorySupplier");
    expect(String(args.id)).toMatch(/^SUP-/);
    expect(args.clientMutationId).toBe("cmid-test");
    // Write-through primes the list + procurement page suppliers field.
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "inventory.listInventorySuppliers",
      expect.objectContaining({ id: "SUP-1" }),
    );
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getProcurementPageData",
      "suppliers",
      expect.objectContaining({ id: "SUP-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["inventory.listInventorySuppliers"]),
    );
  });

  it("routes item upserts and deletes with cascade + mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "ITM-1", name: "Widget" });
    const { deleteInventoryItem, saveInventoryItem } = await import("./storage");

    await saveInventoryItem({ name: "Widget", sku: "W-1", taxGroupId: "reduced", items: [] } as never);
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "inventory.upsertInventoryItem",
    );
    expect(String(rpcMutationMock.mock.calls[0][1].id)).toMatch(/^ITM-/);
    expect(rpcMutationMock.mock.calls[0][1].taxGroupId).toBe("reduced"); // the item's own tax group (SPE-14)
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "inventory.listInventoryItems",
      expect.objectContaining({ id: "ITM-1" }),
    );

    await deleteInventoryItem("ITM-1", true);
    expect(rpcMutationMock.mock.calls[1][0]).toBe(
      "inventory.deleteInventoryItem",
    );
    expect(rpcMutationMock.mock.calls[1][1]).toEqual({
      id: "ITM-1",
      cascade: true,
      clientMutationId: "cmid-test",
    });
    expect(removeRpcListRowMock).toHaveBeenCalledWith(
      "inventory.listInventoryItems",
      "ITM-1",
    );
  });

  it("primes the category list cache on save and delete", async () => {
    rpcMutationMock.mockResolvedValue({ id: "CTG-1", name: "Filters" });
    const { deleteInventoryCategory, saveInventoryCategory } = await import(
      "./storage"
    );

    await saveInventoryCategory({ name: "Filters" });
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "inventory.upsertInventoryCategory",
    );
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "inventory.listInventoryCategories",
      expect.objectContaining({ id: "CTG-1" }),
    );

    await deleteInventoryCategory("CTG-1");
    expect(removeRpcListRowMock).toHaveBeenCalledWith(
      "inventory.listInventoryCategories",
      "CTG-1",
    );
  });

  it("routes status-only PO updates to the dedicated status mutation", async () => {
    rpcMutationMock.mockResolvedValue({ id: "POR-1", status: "ordered" });
    const { savePurchaseOrder } = await import("./storage");

    await savePurchaseOrder({ id: "POR-1", status: "ordered", items: [] });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("purchaseOrders.updatePurchaseOrderStatus");
    expect(args).toEqual({
      id: "POR-1",
      status: "ordered",
      clientMutationId: "cmid-test",
    });
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getProcurementPageData",
      "orders",
      expect.objectContaining({ id: "POR-1" }),
    );
  });

  it("routes item-bearing PO upserts with client POI item ids and each line's tax group", async () => {
    rpcMutationMock.mockResolvedValue({ id: "POR-1", items: [] });
    const { savePurchaseOrder } = await import("./storage");

    await savePurchaseOrder({
      supplierId: "SUP-1",
      status: "draft",
      items: [
        { itemId: "ITM-1", quantityOrdered: 3, unitPrice: 5, taxGroupId: "vat-13" } as never,
        { itemId: "ITM-2", quantityOrdered: 1, unitPrice: 5 } as never,
      ],
    });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("purchaseOrders.upsertPurchaseOrder");
    expect(String(args.id)).toMatch(/^POR-/);
    expect(args.items).toHaveLength(2);
    expect(String(args.items[0].id)).toMatch(/^POI-/);
    // A line without one takes the business default on the local service.
    expect(args.items.map((item: { taxGroupId?: string }) => item.taxGroupId)).toEqual(["vat-13", undefined]);
    expect(args.items.some((item: object) => "taxRate" in item)).toBe(false);
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getProcurementPageData",
      "orders",
      expect.objectContaining({ id: "POR-1" }),
    );
  });

  it("receives POs with receipt ids and rejects non-positive quantities", async () => {
    rpcMutationMock.mockResolvedValue({
      receiptId: "RCT-1",
      orderStatus: "received",
    });
    const { receivePurchaseOrder } = await import("./storage");

    await expect(
      receivePurchaseOrder("POR-1", [
        { orderItemId: "POI-1", quantityReceived: 0 },
      ]),
    ).rejects.toThrow("Receipt quantities must be greater than zero");
    expect(rpcMutationMock).not.toHaveBeenCalled();

    const result = await receivePurchaseOrder("POR-1", [
      { orderItemId: "POI-1", quantityReceived: 2 },
    ]);
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("purchaseOrders.receivePurchaseOrder");
    expect(String(args.receiptId)).toMatch(/^RCT-/);
    expect(String(args.items[0].receiptItemId)).toMatch(/^RCI-/);
    expect(result.orderStatus).toBe("received");
  });

  it("routes stock count reconcile and manual movements", async () => {
    rpcMutationMock
      .mockResolvedValueOnce({ stockCount: { id: "CNT-1" } })
      .mockResolvedValueOnce({ id: "MOV-1", itemId: "ITM-1" });
    const { createStockMovement, reconcileInventoryStockCount } = await import(
      "./storage"
    );

    await expect(reconcileInventoryStockCount("ITM-1", -1)).rejects.toThrow();
    const count = await reconcileInventoryStockCount("ITM-1", 7);
    expect(count.id).toBe("CNT-1");
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "inventory.reconcileStockCount",
    );

    const movement = await createStockMovement("ITM-1", {
      movementType: "adjustment",
      quantity: 2,
    });
    expect(rpcMutationMock.mock.calls[1][0]).toBe(
      "inventory.createStockMovement",
    );
    expect(movement.itemId).toBe("ITM-1");
  });
});
