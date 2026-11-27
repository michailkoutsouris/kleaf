// Document series: each kind of business document's prefix and yearly restart,
// business-file settings that settings.getSettings returns as `documentSeries`;
// and the document-validity setting's notice switch (`documentValidity`).
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import type { DocumentSeries, DocumentValidity } from "@/shared/business-documents";

export const saveDocumentSeries = async (series: DocumentSeries) => {
  await rpcMutation(rpcApi.settings.saveDocumentSeries, { ...series, clientMutationId: createClientMutationId() });
  invalidateRpc(["settings.getSettings"]);
};

/** Turns a notice the owner can turn off (Other's neutral one) on or off for documents issued from now on. */
export const switchDocumentNotice = async (validity: DocumentValidity & { notice: NonNullable<DocumentValidity["notice"]> }, on: boolean) => {
  await rpcMutation(rpcApi.settings.updateCountrySettings, {
    documentValidity: { ...validity, notice: { ...validity.notice, on } },
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(["settings.getSettings"]);
};
