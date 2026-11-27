// Recorded fiscal documents: tax documents the owner issued outside the app,
// recorded by channel, number and authority mark against a sale or a business
// document. Entered by the owner, never verified, never printed on the app's
// own documents. Reads use useRpcQuery(api.fiscalDocuments.listFiscalDocuments).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export type FiscalDocumentChannel = "authority_app" | "provider" | "fiscal_device";

export const FISCAL_DOCUMENT_CHANNELS: Record<FiscalDocumentChannel, string> = {
  authority_app: "Tax authority app",
  provider: "Provider",
  fiscal_device: "Fiscal device",
};

export interface FiscalDocumentRecord {
  id: string;
  channel: FiscalDocumentChannel;
  documentNumber: string;
  authorityMark: string;
  saleId: string | null;
  invoiceId: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

/** What a record covers: a sale or a business document. */
export type FiscalDocumentTarget = { saleId: string; invoiceId?: never } | { invoiceId: string; saleId?: never };

export type FiscalDocumentSave = {
  id?: string;
  expectedVersion?: number;
  channel: FiscalDocumentChannel;
  documentNumber: string;
  authorityMark: string;
  saleId?: string;
  invoiceId?: string;
};

const FISCAL_DOCUMENT_QUERIES = [
  rpcApi.fiscalDocuments.listFiscalDocuments,
  rpcApi.invoices.listInvoices,
  rpcApi.customerSales.listCustomerSales,
  rpcApi.pageData.getReportsPageData,
];

export async function saveFiscalDocument(payload: FiscalDocumentSave) {
  const saved = await rpcMutation<FiscalDocumentRecord>(rpcApi.fiscalDocuments.upsertFiscalDocument, {
    ...payload,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(FISCAL_DOCUMENT_QUERIES);
  return saved;
}

export async function deleteFiscalDocument(id: string) {
  const result = await rpcMutation<{ success: boolean }>(rpcApi.fiscalDocuments.deleteFiscalDocument, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(FISCAL_DOCUMENT_QUERIES);
  return result;
}
