// The window's names for business documents: the kinds with a numbered series
// and the languages a document can be written in.
import { LANGUAGES } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { INVOICE_DOCUMENT_KINDS, type BusinessDocumentKind, type InvoiceDocumentKind } from "@/shared/business-documents";
import { LANGUAGE_CODES } from "@/shared/i18n-core";

/** The languages a document can be issued in, each by its own name, for a language picker. */
export const DOCUMENT_LANGUAGE_OPTIONS = LANGUAGE_CODES.map((value) => ({ value, label: LANGUAGES[value].name }));

/** The kinds of document the invoicing page lists, by their names in the interface. */
export const INVOICE_DOCUMENT_KIND = defineVocabulary<InvoiceDocumentKind>(INVOICE_DOCUMENT_KINDS.entries);

/** Every kind of business document with a numbered series: the invoicing ones and the quote. */
export const DOCUMENT_KIND = defineVocabulary<BusinessDocumentKind>({
  ...INVOICE_DOCUMENT_KINDS.entries,
  quote: { label: "Quote / pro-forma" },
});
