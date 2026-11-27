// Recorded fiscal document writes: the RPC name and arguments, a fresh client
// mutation id per submit, and the fiscal-document, invoice and sale queries
// they invalidate.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
let mutationIds = 0;

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds}`,
    rpcQuery: vi.fn(),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));

const AFFECTED = [
  "fiscalDocuments.listFiscalDocuments",
  "invoices.listInvoices",
  "customerSales.listCustomerSales",
  "pageData.getReportsPageData",
];

describe("recorded fiscal document writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ id: "FDC-AAAA1111" });
    invalidateRpcMock.mockReset();
  });

  it("record one against a sale or a business document and edit it, with a fresh client mutation id per submit", async () => {
    const { saveFiscalDocument } = await import("./fiscal-documents-storage");
    const receipt = { channel: "authority_app" as const, documentNumber: "ΑΛΠ-1042", authorityMark: "400001234567890" };

    await saveFiscalDocument({ ...receipt, saleId: "SAL-AAAA1111" });
    await saveFiscalDocument({ ...receipt, channel: "provider", invoiceId: "INV-AAAA1111" });
    await saveFiscalDocument({ ...receipt, id: "FDC-AAAA1111", channel: "fiscal_device", expectedVersion: 1 });

    expect(calls()).toEqual([
      {
        name: "fiscalDocuments.upsertFiscalDocument",
        args: { ...receipt, saleId: "SAL-AAAA1111", clientMutationId: "cmid-1" },
      },
      {
        name: "fiscalDocuments.upsertFiscalDocument",
        args: { ...receipt, channel: "provider", invoiceId: "INV-AAAA1111", clientMutationId: "cmid-2" },
      },
      {
        name: "fiscalDocuments.upsertFiscalDocument",
        args: { ...receipt, id: "FDC-AAAA1111", channel: "fiscal_device", expectedVersion: 1, clientMutationId: "cmid-3" },
      },
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledTimes(3);
    for (const [queries] of invalidateRpcMock.mock.calls) expect(queries).toEqual(expect.arrayContaining(AFFECTED));
  });

  it("delete one with its own client mutation id, each submit fresh", async () => {
    const { deleteFiscalDocument } = await import("./fiscal-documents-storage");

    await deleteFiscalDocument("FDC-AAAA1111");
    await deleteFiscalDocument("FDC-AAAA1111");

    expect(calls()).toEqual([
      { name: "fiscalDocuments.deleteFiscalDocument", args: { id: "FDC-AAAA1111", clientMutationId: "cmid-1" } },
      { name: "fiscalDocuments.deleteFiscalDocument", args: { id: "FDC-AAAA1111", clientMutationId: "cmid-2" } },
    ]);
    for (const [queries] of invalidateRpcMock.mock.calls) expect(queries).toEqual(expect.arrayContaining(AFFECTED));
  });

  it("invalidates nothing when the write fails", async () => {
    const { saveFiscalDocument } = await import("./fiscal-documents-storage");
    rpcMutationMock.mockRejectedValueOnce(new Error("Customer sale not found"));

    await expect(
      saveFiscalDocument({ channel: "provider", documentNumber: "1", authorityMark: "2", saleId: "SAL-GONE0000" }),
    ).rejects.toThrow("Customer sale not found");
    expect(invalidateRpcMock).not.toHaveBeenCalled();
  });
});
