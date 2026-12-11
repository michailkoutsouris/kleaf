// Quotes domain — client storage (server-authoritative writes + reads via
// useRpcQuery(api.quotes.listQuotes)).
import { rpcMutation } from "@/lib/rpc-client";
import type { DocumentNotice, IssuerSnapshot } from "@/shared/business-documents";
import type { LineTax } from "@/shared/tax-engine";
import type { Language } from "@/shared/i18n-core";
import type { EnumValue } from "@/shared/vocabulary";
import type { QUOTE_STATUSES } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";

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
  language?: Language;
  /** The issuer frozen when the quote left draft; none on a draft, which prints the live profile. */
  issuerSnapshot?: IssuerSnapshot | null;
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
  language?: Language;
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


export async function saveQuote(payload: QuoteSavePayload): Promise<QuoteRecord> {
  const saved = await rpcMutation<QuoteRecord>(api.quotes.upsertQuote, {
    id: payload.id ?? undefined,
    customerId: payload.customerId,
    issueDate: payload.issueDate,
    validUntil: payload.validUntil,
    language: payload.language,
    notes: payload.notes,
    items: payload.items,
    ...(payload.version != null ? { expectedVersion: payload.version } : {}),
  });
  return saved;
}

export async function updateQuoteStatus(
  id: string,
  version: number,
  status: "draft" | "sent" | "declined",
): Promise<QuoteRecord> {
  const saved = await rpcMutation<QuoteRecord>(api.quotes.updateQuoteStatus, {
    id,
    expectedVersion: version,
    status,
  });
  return saved;
}

export async function convertQuoteToSale(
  id: string,
  version: number,
): Promise<{ quoteId: string; saleId: string; status: string }> {
  const result = await rpcMutation<{ quoteId: string; saleId: string; status: string }>(
    api.quotes.convertToSale,
    { id, expectedVersion: version },
  );
  return result;
}

export async function deleteQuote(id: string): Promise<{ success: boolean }> {
  const result = await rpcMutation<{ success: boolean }>(api.quotes.deleteQuote, {
    id,
  });
  return result;
}
