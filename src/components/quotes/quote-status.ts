import type { BadgeProps } from "@/components/ui/badge";
import type { QuoteStatus } from "@/lib/quotes-storage";

/** A quote's status as its badge says it (a `t()` key), everywhere a quote is shown. */
export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};

/** Sent is the status that waits on someone, so it alone takes the accent. */
export const QUOTE_STATUS_VARIANT: Record<QuoteStatus, NonNullable<BadgeProps["variant"]>> = {
  draft: "outline",
  sent: "default",
  accepted: "success",
  declined: "destructive",
};
