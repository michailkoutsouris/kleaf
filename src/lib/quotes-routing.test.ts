// Quote writes on the business file: the RPC name and arguments, a fresh
// client mutation id per submit, and the quote and customer-sale queries they
// invalidate.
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
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

const QUOTE_QUERIES = ["quotes.listQuotes", "quotes.getQuote"];
// An accepted quote is a new unpaid sale: the sales list, receivables and stock refresh too.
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

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
const invalidated = () => invalidateRpcMock.mock.calls.flatMap(([names]) => names as string[]);

describe("quote writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ id: "QUO-AAAA1111" });
    invalidateRpcMock.mockReset();
  });

  it("save a quote with its lines and a fresh client mutation id per submit, refreshing the quotes", async () => {
    const { saveQuote } = await import("./quotes-storage");
    const quote = {
      id: "QUO-AAAA1111",
      customerId: "CUS-AAAA1111",
      issueDate: "2026-11-25",
      validUntil: "2026-12-25",
      notes: "Spring offer",
      items: [{ catalogItemId: "PSV-AAAA1111", name: "Consulting", quantity: 2, unitPrice: 100, discountAmount: 10, taxGroupId: "vat-13" }],
    };

    await saveQuote(quote);
    await saveQuote(quote);

    expect(calls()).toEqual([
      { name: "quotes.upsertQuote", args: { ...quote, clientMutationId: "cmid-1" } },
      { name: "quotes.upsertQuote", args: { ...quote, clientMutationId: "cmid-2" } },
    ]);
    expect(invalidated()).toEqual([...QUOTE_QUERIES, ...QUOTE_QUERIES]);
  });

  it("record the customer's answer: sent or declined through the status action", async () => {
    const { updateQuoteStatus } = await import("./quotes-storage");

    await updateQuoteStatus("QUO-AAAA1111", "sent");
    await updateQuoteStatus("QUO-AAAA1111", "declined");

    expect(calls()).toEqual([
      { name: "quotes.updateQuoteStatus", args: { id: "QUO-AAAA1111", status: "sent", clientMutationId: "cmid-1" } },
      { name: "quotes.updateQuoteStatus", args: { id: "QUO-AAAA1111", status: "declined", clientMutationId: "cmid-2" } },
    ]);
    expect(new Set(invalidated())).toEqual(new Set(QUOTE_QUERIES));
  });

  it("accept a quote by converting it into a sale, refreshing the quotes and every view of sales", async () => {
    const { convertQuoteToSale } = await import("./quotes-storage");
    rpcMutationMock.mockResolvedValue({ quoteId: "QUO-AAAA1111", saleId: "SAL-AAAA1111", status: "accepted" });

    await expect(convertQuoteToSale("QUO-AAAA1111")).resolves.toEqual({ quoteId: "QUO-AAAA1111", saleId: "SAL-AAAA1111", status: "accepted" });
    await convertQuoteToSale("QUO-AAAA1111");

    expect(calls()).toEqual([
      { name: "quotes.convertToSale", args: { id: "QUO-AAAA1111", clientMutationId: "cmid-1" } },
      { name: "quotes.convertToSale", args: { id: "QUO-AAAA1111", clientMutationId: "cmid-2" } },
    ]);
    expect(invalidated()).toEqual(expect.arrayContaining([...QUOTE_QUERIES, ...SALE_QUERIES]));
  });

  it("delete a quote with a fresh client mutation id", async () => {
    const { deleteQuote } = await import("./quotes-storage");

    await deleteQuote("QUO-AAAA1111");

    expect(calls()).toEqual([{ name: "quotes.deleteQuote", args: { id: "QUO-AAAA1111", clientMutationId: "cmid-1" } }]);
    expect(new Set(invalidated())).toEqual(new Set(QUOTE_QUERIES));
  });
});
