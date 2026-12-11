import { BuildingsIcon, ProhibitIcon, CrownIcon, SparkleIcon, UserIcon, UserCheckIcon } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import type { Customer } from "./customers-storage";
import type { CustomerSaleRecord } from "@/features/sales/sales-storage";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { defineVocabulary } from "@/lib/vocabulary";
import { CUSTOMER_SEGMENTS, CUSTOMER_TYPES } from "@/shared/vocabularies";
import { customerDisplayName, customerOtherName } from "@/shared/customer-name";

/** A customer's segment. Only VIP takes the accent; the other segments stay neutral. */
export const CUSTOMER_SEGMENT = defineVocabulary(CUSTOMER_SEGMENTS.entries, { new: SparkleIcon, regular: UserCheckIcon, vip: CrownIcon, inactive: ProhibitIcon });

export const CUSTOMER_TYPE = defineVocabulary(CUSTOMER_TYPES.entries, { individual: UserIcon, business: BuildingsIcon });

/** A sale's buyer, named as every customer label reads, from what the sale recorded ("" label when unknown). */
export function saleBuyerNames(
  sale: Pick<CustomerSaleRecord, "customerName" | "companyName">,
  customer: Pick<Customer, "customerType" | "fullName" | "companyName"> | undefined,
) {
  const fields = {
    customerType: customer?.customerType,
    fullName: sale.customerName || customer?.fullName,
    companyName: sale.companyName || customer?.companyName,
  };
  return { label: customerDisplayName(fields), other: customerOtherName(fields) };
}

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
  const { formatAmount } = useOrganizationCurrency();
  const criteria = getCustomerSegmentCriteria(segment, formatAmount);
  return (
    <Badge
      icon={CUSTOMER_SEGMENT.icon(segment)}
      tone={CUSTOMER_SEGMENT.tone(segment)}
      className={cn("cursor-default", className)}
      data-tip={criteria}
      aria-description={criteria}
    >
      {CUSTOMER_SEGMENT.label(segment)}
    </Badge>
  );
}

export {
  CustomerSegmentBadge,
};
