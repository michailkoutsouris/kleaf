// The window's names for business documents: the kinds with a numbered series
// and the languages a document can be written in.
import { LANGUAGES } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import type { BusinessDocumentKind, InvoiceDocumentKind } from "@/shared/business-documents";
import { LANGUAGE_CODES } from "@/shared/i18n-core";
import type { EnumEntry } from "@/shared/vocabulary";

/** The languages a document can be issued in, each by its own name, for a language picker. */
export const DOCUMENT_LANGUAGE_OPTIONS = LANGUAGE_CODES.map((value) => ({ value, label: LANGUAGES[value].name }));

const INVOICE_KIND_ENTRIES = {
  invoice: { label: "Invoice" },
  receipt: { label: "Receipt" },
  credit_note: { label: "Credit note" },
  delivery_note: { label: "Delivery note" },
} satisfies Record<InvoiceDocumentKind, EnumEntry>;

/** The kinds of document the invoicing page lists, by their names in the interface. */
export const INVOICE_DOCUMENT_KIND = defineVocabulary<InvoiceDocumentKind>(INVOICE_KIND_ENTRIES);

/** Every kind of business document with a numbered series: the invoicing ones and the quote. */
export const DOCUMENT_KIND = defineVocabulary<BusinessDocumentKind>({
  ...INVOICE_KIND_ENTRIES,
  quote: { label: "Quote / pro-forma" },
});
