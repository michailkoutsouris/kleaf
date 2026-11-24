import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());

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
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

describe("Core page server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("routes /core supplier writes to canonical inventory supplier mutations", async () => {
    rpcMutationMock.mockImplementation(async (reference: unknown, args: unknown) => {
      if (reference === "inventory.upsertInventorySupplier") {
        expect(args).toEqual(
          expect.objectContaining({
            id: "SUP-7",
            name: "Acme Foods",
            taxId: "EL123456789",
            phone: "+302101234567",
            email: "hello@acme.test",
            clientMutationId: "cmid-test",
          }),
        );
        return {
          id: "SUP-7",
          name: "Acme Foods",
          taxId: "EL123456789",
          phone: "+302101234567",
          email: "hello@acme.test",
          createdAt: "2026-03-15T00:00:00.000Z",
          updatedAt: "2026-03-16T00:00:00.000Z",
        };
      }
      if (reference === "inventory.deleteInventorySupplier") {
        expect(args).toEqual({
          id: "SUP-7",
          cascade: false,
          clientMutationId: "cmid-test",
        });
        return { success: true };
      }
      throw new Error(`Unexpected mutation reference: ${String(reference)}`);
    });

    const { saveSupplier } = await import("./storage");

    await expect(
      saveSupplier({
        id: "SUP-7",
        name: "Acme Foods",
        taxId: "EL123456789",
        phone: "+302101234567",
        email: "hello@acme.test",
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        id: "SUP-7",
        name: "Acme Foods",
        taxId: "EL123456789",
      }),
    );

  });

  it("treats numeric id 0 as 'no id yet' so new suppliers do not submit id=0", async () => {
    rpcMutationMock.mockResolvedValue({
      id: "SUP-NEW",
      name: "New Supplier",
      taxId: "",
      phone: undefined,
      email: undefined,
    });
    const { saveSupplier } = await import("./storage");

    await saveSupplier({ id: 0, name: "New Supplier", taxId: "", phone: "" });
    const [, args] = rpcMutationMock.mock.calls[0];
    expect(args).not.toHaveProperty("id");
    expect(args).toHaveProperty("clientMutationId", "cmid-test");
  });

  it("routes /core bill writes to canonical purchase orders via subtotal", async () => {
    rpcMutationMock.mockImplementation(async (reference: unknown, args: unknown) => {
      if (reference === "purchaseOrders.upsertPurchaseOrder") {
        // Header-only Core bill: flat amount rides the subtotal arg, never
        // synthesized inventory items; supplierId stays an uncoerced string.
        expect(args).toEqual(
          expect.objectContaining({
            supplierId: "SUP-7",
            subtotal: 150,
            items: [],
            paymentStatus: "partial",
            clientMutationId: "cmid-test",
          }),
        );
        return {
          id: "POR-11",
          supplierId: "SUP-7",
          total: 150,
          paidAmount: 50,
          paymentStatus: "partial",
          orderDate: "2026-03-15",
          createdAt: "2026-03-15T00:00:00.000Z",
          updatedAt: "2026-03-16T00:00:00.000Z",
          itemCount: 0,
          status: "draft",
        };
      }
      if (reference === "purchaseOrders.deletePurchaseOrder") {
        expect(args).toEqual({ id: "POR-11", clientMutationId: "cmid-test" });
        return { success: true };
      }
      throw new Error(`Unexpected mutation reference: ${String(reference)}`);
    });

    const { deleteBill, saveBill } = await import("./storage");

    await expect(
      saveBill({
        id: "POR-11",
        supplierId: "SUP-7",
        amount: 150,
        paidAmount: 50,
        status: "partially_paid",
        date: "2026-03-15",
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        id: "POR-11",
        supplierId: "SUP-7",
        amount: 150,
        paidAmount: 50,
        status: "partially_paid",
        hasItemLines: false,
        orderStatus: "draft",
      }),
    );

    // A persisted string id ("POR-…") counts as an update (regression guard
    // for the duplicate-on-edit bug class).
    const [, updateArgs] = rpcMutationMock.mock.calls[0];
    expect(updateArgs).toHaveProperty("id", "POR-11");

    await expect(deleteBill("POR-11")).resolves.toBeUndefined();
  });

  it("submits new bills without an id (numeric 0 sentinel)", async () => {
    rpcMutationMock.mockResolvedValue({
      id: "POR-NEW",
      supplierId: "SUP-7",
      total: 80,
      paidAmount: 0,
      paymentStatus: "unpaid",
      orderDate: "2026-03-15",
      itemCount: 0,
      status: "draft",
    });
    const { saveBill } = await import("./storage");

    await saveBill({
      id: 0,
      supplierId: "SUP-7",
      amount: 80,
      paidAmount: 0,
      status: "unpaid",
      date: "2026-03-15",
    });
    const [, args] = rpcMutationMock.mock.calls[0];
    expect(args).not.toHaveProperty("id");
    expect(args).toMatchObject({ supplierId: "SUP-7", subtotal: 80 });
  });

});
