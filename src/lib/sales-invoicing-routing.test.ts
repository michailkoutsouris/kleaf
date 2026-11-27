import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcListRowMock = vi.hoisted(() => vi.fn());
const removeRpcListRowMock = vi.hoisted(() => vi.fn());
const createClientMutationIdMock = vi.hoisted(() => vi.fn(() => "cmid-test"));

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
    createClientMutationId: () => createClientMutationIdMock(),
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: (...args: unknown[]) => upsertRpcListRowMock(...args),
  removeRpcListRow: (...args: unknown[]) => removeRpcListRowMock(...args),
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

// A sale changes the sales list, receivables and stock: every view of them refreshes.
const SALE_QUERIES = [
  "customerSales.listCustomerSales",
  "pageData.getReportsPageData",
  "receivables.getAging",
  "receivables.getReminder",
  "customers.getCreditStatus",
  "customers.getCustomerStats",
  "inventory.listInventoryItems",
  "inventory.listStockMovements",
  "inventory.listLowStockItems",
];

const SALE_ITEMS = [
  {
    catalogItemId: "PSV-1",
    quantity: 2,
    unitPrice: 10,
    discountAmount: 1,
    notes: "line note",
  },
  {
    catalogItemId: "PSV-2",
    quantity: 1,
    unitPrice: 50,
    discountAmount: 0,
    taxGroupId: "exempt-intra-eu",
  },
];

describe("customer sales server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcListRowMock.mockReset();
    removeRpcListRowMock.mockReset();
  });

  it("routes saveCustomerSale to the upsert mutation with items + mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true, id: "SAL-1" });
    const { saveCustomerSale } = await import("./storage");

    await saveCustomerSale({
      customerId: "CUS-1",
      date: "2026-07-02",
      paymentMethod: "cash",
      items: SALE_ITEMS,
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("customerSales.upsertCustomerSale");
    expect(String(args.id)).toMatch(/^SAL-/);
    expect(args.customerId).toBe("CUS-1");
    expect(args.date).toBe("2026-07-02");
    expect(args.paymentMethod).toBe("cash");
    expect(args.clientMutationId).toBe("cmid-test");
    // Items are passed straight through to the server, which derives stock.
    expect(args.items).toHaveLength(2);
    expect(args.items[0].catalogItemId).toBe("PSV-1");
    // A line names its tax group only when it overrides the customer's and the item's.
    expect(args.items[0]).not.toHaveProperty("taxGroupId");
    expect(args.items[1].taxGroupId).toBe("exempt-intra-eu");
    expect(args.items[0].quantity).toBe(2);
    expect(args.items[0].unitPrice).toBe(10);
    expect(args.items[0].discountAmount).toBe(1);
    expect(String(args.items[0].id)).toMatch(/^SLI-/);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(SALE_QUERIES));
  });

  it("sends a fresh client mutation id with every submit", async () => {
    createClientMutationIdMock.mockImplementation(() => crypto.randomUUID());
    rpcMutationMock.mockResolvedValue({ success: true });
    const { saveCustomerSale, updateCustomerSale, deleteCustomerSale } = await import("./storage");
    const sale = { customerId: "CUS-1", date: "2026-07-02", paymentMethod: "cash", items: SALE_ITEMS };

    await saveCustomerSale(sale);
    await saveCustomerSale(sale);
    await updateCustomerSale("SAL-1", sale);
    await deleteCustomerSale("SAL-1");
    const ids = rpcMutationMock.mock.calls.map(([, args]) => args.clientMutationId);
    expect(new Set(ids).size).toBe(4);
    createClientMutationIdMock.mockImplementation(() => "cmid-test");
  });

  it("routes updateCustomerSale with the existing sale id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true, id: "SAL-1" });
    const { updateCustomerSale } = await import("./storage");

    await updateCustomerSale("SAL-1", {
      customerId: "CUS-1",
      date: "2026-07-03",
      paymentMethod: "card",
      items: SALE_ITEMS,
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("customerSales.upsertCustomerSale");
    expect(args.id).toBe("SAL-1");
    expect(args.paymentMethod).toBe("card");
    expect(args.clientMutationId).toBe("cmid-test");
    expect(args.items.map((item: { taxGroupId?: string }) => item.taxGroupId)).toEqual([undefined, "exempt-intra-eu"]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(SALE_QUERIES));
  });

  it("sends the serials and lots a line chose, on a save and an edit, and refreshes the registers", async () => {
    createClientMutationIdMock.mockImplementation(() => crypto.randomUUID());
    rpcMutationMock.mockResolvedValue({ success: true });
    const { saveCustomerSale, updateCustomerSale } = await import("./storage");
    const sale = {
      customerId: null,
      date: "2026-07-12",
      paymentMethod: "cash",
      items: [
        { catalogItemId: "PSV-CAM", quantity: 2, unitPrice: 200, discountAmount: 0, serials: ["SN-2", "SN-1"] },
        { catalogItemId: "PSV-OIL", quantity: 3, unitPrice: 30, discountAmount: 0, lots: [{ lotNumber: "L-1", quantity: 3 }] },
        { catalogItemId: "PSV-1", quantity: 1, unitPrice: 10, discountAmount: 0 },
      ],
    };

    await saveCustomerSale(sale);
    await updateCustomerSale("SAL-1", sale);

    const [[, saved], [, edited]] = rpcMutationMock.mock.calls;
    for (const args of [saved, edited]) {
      expect(args.items[0].serials).toEqual(["SN-2", "SN-1"]);
      expect(args.items[1].lots).toEqual([{ lotNumber: "L-1", quantity: 3 }]);
      expect(args.items[2]).not.toHaveProperty("serials");
      expect(args.items[2]).not.toHaveProperty("lots");
    }
    expect(saved.clientMutationId).not.toBe(edited.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(["tracking.listSerials", "tracking.listLots"]));
    createClientMutationIdMock.mockImplementation(() => "cmid-test");
  });

  it("routes deleteCustomerSale with id and mutation id only", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteCustomerSale } = await import("./storage");

    await deleteCustomerSale("SAL-1");
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "customerSales.deleteCustomerSale",
    );
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "SAL-1",
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(SALE_QUERIES));
  });

  it("reads customer sales via the list query", async () => {
    rpcQueryMock.mockResolvedValue([{ id: "SAL-1" }]);
    const { getCustomerSales } = await import("./storage");

    const sales = await getCustomerSales();
    expect(rpcQueryMock.mock.calls[0][0]).toBe(
      "customerSales.listCustomerSales",
    );
    expect(sales).toEqual([{ id: "SAL-1" }]);
    expect(rpcMutationMock).not.toHaveBeenCalled();
  });
});

// Issuing or removing a document changes the invoices list and the sales and receivables views that show it.
const INVOICE_QUERIES = [
  "invoices.listInvoices",
  "customerSales.listCustomerSales",
  "pageData.getReportsPageData",
  "receivables.getAging",
];

describe("invoice creators server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcListRowMock.mockReset();
    removeRpcListRowMock.mockReset();
    createClientMutationIdMock.mockImplementation(() => "cmid-test");
  });

  it("routes createCustomerSaleInvoice with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ publicId: "INV-1" });
    const { createCustomerSaleInvoice } = await import("./invoices-storage");

    const invoice = await createCustomerSaleInvoice("SAL-1", { language: "el" });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("invoices.createCustomerSaleInvoice");
    expect(args.id).toBe("SAL-1");
    expect(args.language).toBe("el");
    expect(args.clientMutationId).toBe("cmid-test");
    expect(invoice).toEqual({ publicId: "INV-1" });
    // Write-through primes the invoices list cache with the returned row.
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "invoices.listInvoices",
      expect.objectContaining({ publicId: "INV-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(INVOICE_QUERIES));
  });

  it("sends the owner's choice of invoice or receipt, and a draft, as given", async () => {
    rpcMutationMock.mockResolvedValue({ publicId: "INV-1" });
    const { createCustomerSaleInvoice } = await import("./invoices-storage");

    await createCustomerSaleInvoice("SAL-1", { kind: "receipt", draft: true });
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({ id: "SAL-1", kind: "receipt", draft: true, clientMutationId: "cmid-test" });
  });

  it("issues a draft with its id and a mutation id, refreshing the documents", async () => {
    rpcMutationMock.mockResolvedValue({ publicId: "INV-1", documentNumber: "INV-00001" });
    const { issueInvoice } = await import("./invoices-storage");

    await issueInvoice("INV-1");
    expect(rpcMutationMock.mock.calls[0]).toEqual(["invoices.issueInvoice", { id: "INV-1", clientMutationId: "cmid-test" }]);
    expect(upsertRpcListRowMock).toHaveBeenCalledWith("invoices.listInvoices", expect.objectContaining({ documentNumber: "INV-00001" }));
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(INVOICE_QUERIES));
  });

  it("routes createCreditNote with the credited invoice and a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ publicId: "INV-2", relatedInvoicePublicId: "INV-1" });
    const { createCreditNote } = await import("./invoices-storage");

    await createCreditNote("INV-1");
    expect(rpcMutationMock.mock.calls[0][0]).toBe("invoices.createCreditNote");
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({ id: "INV-1", clientMutationId: "cmid-test" });
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "invoices.listInvoices",
      expect.objectContaining({ publicId: "INV-2" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(INVOICE_QUERIES));
  });

  it("sends a fresh client mutation id with every invoice and credit-note submit", async () => {
    createClientMutationIdMock.mockImplementation(() => crypto.randomUUID());
    rpcMutationMock.mockResolvedValue({ publicId: "INV-1" });
    const storage = await import("./invoices-storage");

    await storage.createCustomerSaleInvoice("SAL-1", {});
    await storage.createCustomerSaleInvoice("SAL-1", {});
    await storage.createCreditNote("INV-1");
    await storage.createCreditNote("INV-1");
    await storage.createDeliveryNote("SAL-1");
    await storage.updateDeliveryStatus("INV-3", "delivered");
    await storage.updateInvoiceLanguage("INV-1", "en");
    await storage.deleteInvoice("INV-2");
    await storage.issueInvoice("INV-4");
    await storage.issueInvoice("INV-4");
    const ids = rpcMutationMock.mock.calls.map(([, args]) => args.clientMutationId);
    expect(new Set(ids).size).toBe(10);
    for (const call of invalidateRpcMock.mock.calls) {
      expect(call[0]).toEqual(expect.arrayContaining(INVOICE_QUERIES));
    }
  });

  it("has no email-send RPC: the window drafts the email in the owner's mail app", async () => {
    const storage = await import("./invoices-storage");
    expect("emailInvoice" in storage).toBe(false);
  });

  it("routes createRepairOrderInvoice with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ publicId: "INV-2" });
    const { createRepairOrderInvoice } = await import("./invoices-storage");

    await createRepairOrderInvoice("ROR-1", {
      paymentMethod: "cash",
      language: "el",
    });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("invoices.createRepairOrderInvoice");
    expect(args.id).toBe("ROR-1");
    expect(args.paymentMethod).toBe("cash");
    expect(args.clientMutationId).toBe("cmid-test");
    // Vehicles cluster is invalidated because RO invoicing lives there.
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining([
        "invoices.listInvoices",
        "pageData.getVehiclesPageData",
      ]),
    );
  });

  // A new draft option reaches every creator without editing each one.
  it.each(["createRepairOrderInvoice", "createVehicleSaleInvoice", "createVehicleRentalInvoice"] as const)(
    "%s forwards every draft option",
    async (creator) => {
      rpcMutationMock.mockResolvedValue({ publicId: "INV-3" });
      const storage = await import("./invoices-storage");
      const options = { draft: true, language: "en" as const, issueDate: "2026-11-02", dueDate: "2026-12-02", notes: "Thanks" };

      await storage[creator]("SRC-1", options);
      expect(rpcMutationMock.mock.calls[0][1]).toEqual({ id: "SRC-1", ...options, clientMutationId: "cmid-test" });
    },
  );

  it("routes deleteInvoice with id and mutation id only", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteInvoice } = await import("./invoices-storage");

    await deleteInvoice("INV-1");
    expect(rpcMutationMock.mock.calls[0][0]).toBe("invoices.deleteInvoice");
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "INV-1",
      clientMutationId: "cmid-test",
    });
    expect(removeRpcListRowMock).toHaveBeenCalledWith(
      "invoices.listInvoices",
      "INV-1",
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(INVOICE_QUERIES));
  });

  it("routes updateInvoiceLanguage with the new language", async () => {
    rpcMutationMock.mockResolvedValue({ publicId: "INV-1", language: "en" });
    const { updateInvoiceLanguage } = await import("./invoices-storage");

    await updateInvoiceLanguage("INV-1", "en");
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "invoices.updateInvoiceLanguage",
    );
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "INV-1",
      language: "en",
      clientMutationId: "cmid-test",
    });
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "invoices.listInvoices",
      expect.objectContaining({ publicId: "INV-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalled();
  });
});
