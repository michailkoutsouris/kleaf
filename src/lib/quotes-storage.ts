// Quotes domain — client storage (server-authoritative writes + reads via
// useRpcQuery(api.quotes.listQuotes)).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export type QuoteStatus = "draft" | "sent" | "accepted" | "declined";

export type QuoteLine = {
  id?: string;
  catalogItemId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  vatRate: number;
  lineTotal: number;
  notes?: string;
};

export type QuoteRecord = {
  id: string;
  customerPublicId: string | null;
  customerName?: string;
  customerEmail?: string;
  status: QuoteStatus;
  issueDate?: string;
  validUntil?: string;
  currency: string;
  subtotal: number;
  vatAmount: number;
  discountAmount: number;
  total: number;
  notes?: string;
  acceptedSalePublicId?: string;
  items?: QuoteLine[];
  /** Product names on the quote — returned by listQuotes for the table column. */
  itemNames?: string[];
};

export type QuoteSavePayload = {
  id?: string;
  customerId?: string;
  issueDate?: string;
  validUntil?: string;
  notes?: string;
  items: Array<{
    catalogItemId: string;
    name?: string;
    quantity: number;
    unitPrice: number;
    discountAmount?: number;
    vatRate?: number;
    notes?: string;
  }>;
};

const QUOTE_QUERIES = [rpcApi.quotes.listQuotes];

export async function saveQuote(payload: QuoteSavePayload): Promise<QuoteRecord> {
  const saved = await rpcMutation<QuoteRecord>(rpcApi.quotes.upsertQuote, {
    id: payload.id ?? undefined,
    customerId: payload.customerId,
    issueDate: payload.issueDate,
    validUntil: payload.validUntil,
    notes: payload.notes,
    items: payload.items,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(QUOTE_QUERIES);
  return saved;
}

export async function updateQuoteStatus(
  id: string,
  status: "draft" | "sent" | "declined",
): Promise<QuoteRecord> {
  const saved = await rpcMutation<QuoteRecord>(rpcApi.quotes.updateQuoteStatus, {
    id,
    status,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(QUOTE_QUERIES);
  return saved;
}

export async function convertQuoteToSale(
  id: string,
): Promise<{ quoteId: string; saleId: string; status: string }> {
  const result = await rpcMutation<{ quoteId: string; saleId: string; status: string }>(
    rpcApi.quotes.convertToSale,
    { id, clientMutationId: createClientMutationId() },
  );
  invalidateRpc([
    ...QUOTE_QUERIES,
    rpcApi.customerSales.listCustomerSales,
    "pageData.getReportsPageData",
  ]);
  return result;
}

export async function deleteQuote(id: string): Promise<{ success: boolean }> {
  const result = await rpcMutation<{ success: boolean }>(rpcApi.quotes.deleteQuote, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(QUOTE_QUERIES);
  return result;
}
