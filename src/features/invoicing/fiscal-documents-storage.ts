// Recorded fiscal documents: tax documents the owner issued outside the app,
// recorded by channel, number and authority mark against a sale or a business
// document. Entered by the owner, never verified, never printed on the app's
// own documents. Reads use useRpcQuery(api.fiscalDocuments.listFiscalDocuments).
import { rpcMutation } from "@/lib/rpc-client";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";
import type { FiscalDocumentChannel } from "@/shared/vocabularies";

export const FISCAL_DOCUMENT_CHANNELS: Record<FiscalDocumentChannel, string> = {
  authority_app: "Tax authority app",
  provider: "Provider",
  fiscal_device: "Fiscal device",
};

export type FiscalDocumentRecord = RpcResult<"fiscalDocuments.listFiscalDocuments">[number];

/** What a record covers: a sale or a business document. */
export type FiscalDocumentTarget = { saleId: string; invoiceId?: never } | { invoiceId: string; saleId?: never };

export type FiscalDocumentSave = RpcArgs<"fiscalDocuments.upsertFiscalDocument">;


export async function saveFiscalDocument(payload: FiscalDocumentSave) {
  const saved = await rpcMutation(api.fiscalDocuments.upsertFiscalDocument, {
    ...payload,
  });
  return saved;
}

export async function deleteFiscalDocument(id: string) {
  const result = await rpcMutation(api.fiscalDocuments.deleteFiscalDocument, {
    id,
  });
  return result;
}
