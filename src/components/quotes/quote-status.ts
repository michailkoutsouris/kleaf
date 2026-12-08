import type { QuoteStatus } from "@/lib/quotes-storage";
import { defineVocabulary } from "@/lib/vocabulary";
import { EDITABLE_QUOTE_STATUSES, QUOTE_STATUSES } from "@/shared/vocabularies";

/** A quote's status words. Sent is the status that waits on someone, so it alone takes the accent. */
export const QUOTE_STATUS = defineVocabulary(QUOTE_STATUSES.entries);

/** Draft and sent quotes are open: they can still be edited and count toward the open value. */
export const isQuoteOpen = (status: QuoteStatus) => EDITABLE_QUOTE_STATUSES.includes(status);
