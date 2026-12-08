import type { Tone } from "@/components/ui/tone";
import type { QuoteStatus } from "@/lib/quotes-storage";

/** A quote's status as its badge says it (a `t()` key), everywhere a quote is shown. */
export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};

/** Sent is the status that waits on someone, so it alone takes the accent. */
export const QUOTE_STATUS_VARIANT: Record<QuoteStatus, Tone> = {
  draft: "neutral",
  sent: "info",
  accepted: "success",
  declined: "danger",
};
