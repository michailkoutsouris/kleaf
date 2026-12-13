import { t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { DELIVERY_PURPOSES, DELIVERY_STATUSES, DOCUMENT_ISSUE_KINDS } from "@/shared/vocabularies";
import { isDraftInvoice } from "./invoice-document";
import type { InvoiceRecord } from "./invoices-storage";

/** Why goods move under a delivery note. */
export const DELIVERY_PURPOSE = defineVocabulary(DELIVERY_PURPOSES.entries);

/** Where a delivery note's goods are on their way to the customer. */
export const DELIVERY_STATUS = defineVocabulary(DELIVERY_STATUSES.entries);

/** Which document a draft invoice is issued as. */
export const DOCUMENT_ISSUE_KIND = defineVocabulary(DOCUMENT_ISSUE_KINDS.entries);

/** Reason customer-delivery actions stay disabled until a draft document is issued. */
export const draftNotIssuedReason = (invoice: Pick<InvoiceRecord, "documentNumber">): string | undefined =>
  isDraftInvoice(invoice) ? t("Issue the document first.") : undefined;
