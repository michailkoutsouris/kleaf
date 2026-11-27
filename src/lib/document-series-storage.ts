// Document series: each kind of business document's prefix and yearly restart,
// business-file settings that settings.getSettings returns as `documentSeries`.
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import type { DocumentSeries } from "@/shared/business-documents";

export const saveDocumentSeries = async (series: DocumentSeries) => {
  await rpcMutation(rpcApi.settings.saveDocumentSeries, { ...series, clientMutationId: createClientMutationId() });
  invalidateRpc(["settings.getSettings"]);
};
