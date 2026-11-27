// Document series: each kind of business document's prefix and yearly restart,
// business-file settings that settings.getSettings returns as `documentSeries`;
// and the document-validity setting's notice switch (`documentValidity`).
import { rpcApi } from "@/lib/rpc-client";
import { saveSettingsChange } from "@/lib/settings-storage";
import type { DocumentSeries, DocumentValidity } from "@/shared/business-documents";

export const saveDocumentSeries = async (series: DocumentSeries) => {
  await saveSettingsChange(rpcApi.settings.saveDocumentSeries, series);
};

/** Turns a notice the owner can turn off (Other's neutral one) on or off for documents issued from now on. */
export const switchDocumentNotice = async (validity: DocumentValidity & { notice: NonNullable<DocumentValidity["notice"]> }, on: boolean) => {
  await saveSettingsChange(rpcApi.settings.updateCountrySettings, {
    documentValidity: { ...validity, notice: { ...validity.notice, on } },
  });
};
