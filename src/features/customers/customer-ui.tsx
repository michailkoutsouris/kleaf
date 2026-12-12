import { BuildingsIcon, ProhibitIcon, CrownIcon, SparkleIcon, UserIcon, UserCheckIcon } from "@/components/ui/phosphor-icons";

import { VocabularyBadge } from "@/components/ui/badge";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { useBusinessCurrency } from "@/context/BusinessContext";
import type { Customer } from "./customers-storage";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { defineVocabulary } from "@/lib/vocabulary";
import { CONTACT_METHODS, CUSTOMER_SEGMENTS, CUSTOMER_TYPES } from "@/shared/vocabularies";

/** A customer's segment. Only VIP takes the accent; the other segments stay neutral. */
/** What screens call a record with no customer: the term its documents print (document-wording's walkInCustomer). */
export const walkInLabel = () => t("Walk-in customer");
/** A record's customer as screens name it: its stored name, else the walk-in term. */
export const customerOrWalkIn = (name: string | null | undefined) => name?.trim() || walkInLabel();

export const CUSTOMER_SEGMENT = defineVocabulary(CUSTOMER_SEGMENTS.entries, { new: SparkleIcon, regular: UserCheckIcon, vip: CrownIcon, inactive: ProhibitIcon });

export const CUSTOMER_TYPE = defineVocabulary(CUSTOMER_TYPES.entries, { individual: UserIcon, business: BuildingsIcon });

/** How a customer prefers to be contacted. */
export const CONTACT_METHOD = defineVocabulary(CONTACT_METHODS.entries);

function getCustomerSegmentCriteria(
  segment: Customer["customerSegment"],
  formatAmount: (amount: number) => string,
) {
  const visitThreshold = String(CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD);
  const amountThreshold = formatAmount(CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD);

  switch (segment) {
    case "vip":
      return t(
        "Customers with more than {{amount}} in total purchases.", { amount: amountThreshold });
    case "regular":
      return t(
        "Customers with at least {{visits}} visits while total purchases stay at or below {{amount}}.", { visits: visitThreshold, amount: amountThreshold });
    case "inactive":
      return t(
        "Shown for customers already marked inactive. This label is not assigned by the current automatic sales rules.",
      );
    case "new":
    default:
      return t(
        "Customers with fewer than {{visits}} visits and total purchases up to {{amount}}.", { visits: visitThreshold, amount: amountThreshold });
  }
}

/** The segment as a badge; its tip says what puts a customer in it. */
function CustomerSegmentBadge({ segment, className }: { segment: Customer["customerSegment"]; className?: string }) {
  const { formatAmount } = useBusinessCurrency();
  const criteria = getCustomerSegmentCriteria(segment, formatAmount);
  return (
    <VocabularyBadge
      vocabulary={CUSTOMER_SEGMENT}
      value={segment}
      className={cn("cursor-default", className)}
      data-tip={criteria}
      aria-description={criteria}
    />
  );
}

export {
  CustomerSegmentBadge,
};
