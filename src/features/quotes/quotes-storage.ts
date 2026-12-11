// Quotes domain — client storage (server-authoritative writes + reads via
// useRpcQuery(api.quotes.listQuotes)).
import { rpcMutation } from "@/lib/rpc-client";
import type { Language } from "@/shared/i18n-core";
import type { EnumValue } from "@/shared/vocabulary";
import type { QUOTE_STATUSES } from "@/shared/vocabularies";
import { api, type RpcResult } from "@/lib/rpc-api";

export type QuoteStatus = EnumValue<typeof QUOTE_STATUSES>;

/** A quote as quotes.listQuotes returns it, with its lines and the product names for the table. */
export type QuoteRecord = RpcResult<"quotes.listQuotes">[number];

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


export async function saveQuote(payload: QuoteSavePayload) {
  const saved = await rpcMutation(api.quotes.upsertQuote, {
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
) {
  const saved = await rpcMutation(api.quotes.updateQuoteStatus, {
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
  const result = await rpcMutation(
    api.quotes.convertToSale,
    { id, expectedVersion: version },
  );
  return result;
}

export async function deleteQuote(id: string): Promise<{ success: boolean }> {
  const result = await rpcMutation(api.quotes.deleteQuote, {
    id,
  });
  return result;
}
