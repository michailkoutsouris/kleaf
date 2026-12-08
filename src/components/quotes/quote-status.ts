import type { QuoteStatus } from "@/lib/quotes-storage";
import { defineVocabulary } from "@/lib/vocabulary";

/** A quote's status words. Sent is the status that waits on someone, so it alone takes the accent. */
export const QUOTE_STATUS = defineVocabulary<QuoteStatus>({
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  accepted: { label: "Accepted", tone: "success" },
  declined: { label: "Declined", tone: "danger" },
});

/** Draft and sent quotes are open: they can still be edited and count toward the open value. */
export const OPEN_QUOTE_STATUSES: QuoteStatus[] = ["draft", "sent"];

export const isQuoteOpen = (status: QuoteStatus) => OPEN_QUOTE_STATUSES.includes(status);
