// Quotes domain — client storage (server-authoritative writes + reads via
// useRpcQuery(api.quotes.listQuotes)).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";
import { CUSTOMER_SALE_RPC_QUERIES } from "@/lib/storage";
import type { DocumentNotice } from "@/shared/business-documents";
import type { LineTax } from "@/shared/tax-engine";
import type { DocumentLanguage } from "@/shared/document-wording";
import type { EnumValue } from "@/shared/vocabulary";
import type { QUOTE_STATUSES } from "@/shared/vocabularies";

export type QuoteStatus = EnumValue<typeof QUOTE_STATUSES>;

export type QuoteLine = {
  id?: string;
  catalogItemId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  /** The gross: the line's price through the tax engine. */
  lineTotal: number;
  taxGroupId: string | null;
  netAmount: number;
  taxAmount: number;
  /** Each tax code as it was when the line was saved. */
  taxes: LineTax[];
  notes?: string;
};

export type QuoteRecord = {
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  id: string;
  /** Its number in the quote series, given when it was first saved. */
  documentNumber?: string;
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
  /** The validity notice it was issued with (when first saved), or none. */
  notice?: DocumentNotice;
  /** The language the quote is written in. */
  language?: DocumentLanguage;
  items?: QuoteLine[];
  /** Product names on the quote — returned by listQuotes for the table column. */
  itemNames?: string[];
};

export type QuoteSavePayload = {
  /** An edit: the version the record was opened at. */
  version?: number;
  id?: string;
  customerId?: string;
  issueDate?: string;
  validUntil?: string;
  language?: DocumentLanguage;
  notes?: string;
  items: Array<{
    catalogItemId: string;
    name?: string;
    quantity: number;
    unitPrice: number;
    discountAmount?: number;
    /** The line's own tax group; none takes the customer's, the item's or the business default. */
    taxGroupId?: string;
    notes?: string;
  }>;
};

const QUOTE_QUERIES = [rpcApi.quotes.listQuotes, rpcApi.quotes.getQuote];

export async function saveQuote(payload: QuoteSavePayload): Promise<QuoteRecord> {
  const saved = await rpcMutation<QuoteRecord>(rpcApi.quotes.upsertQuote, {
    id: payload.id ?? undefined,
    customerId: payload.customerId,
    issueDate: payload.issueDate,
    validUntil: payload.validUntil,
    language: payload.language,
    notes: payload.notes,
    items: payload.items,
    ...(payload.version != null ? { expectedVersion: payload.version } : {}),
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
  // An accepted quote is a new unpaid sale: every view of sales, receivables and stock refreshes.
  invalidateRpc([...QUOTE_QUERIES, ...CUSTOMER_SALE_RPC_QUERIES]);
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
