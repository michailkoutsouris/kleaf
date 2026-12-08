import { BuildingsIcon, ProhibitIcon, CrownIcon, SparkleIcon, UserIcon, UserCheckIcon } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatDate } from "@/lib/formats";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { type Customer, type CustomerSaleRecord } from "@/lib/storage";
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
        "Customers with more than {{amount}} in total purchases.",
      ).replace("{{amount}}", amountThreshold);
    case "regular":
      return t(
        "Customers with at least {{visits}} visits while total purchases stay at or below {{amount}}.",
      )
        .replace("{{visits}}", visitThreshold)
        .replace("{{amount}}", amountThreshold);
    case "inactive":
      return t(
        "Shown for customers already marked inactive. This label is not assigned by the current automatic sales rules.",
      );
    case "new":
    default:
      return t(
        "Customers with fewer than {{visits}} visits and total purchases up to {{amount}}.",
      )
        .replace("{{visits}}", visitThreshold)
        .replace("{{amount}}", amountThreshold);
  }
}

function formatCustomerDate(dateString: string | null | undefined) {
  if (!dateString) return t("Not recorded");

  try {
    return formatDate(dateString, { dateStyle: "medium" });
  } catch {
    return t("Not recorded");
  }
}

function CustomerSegmentBadge({
  segment,
  className,
  showTooltip = true,
}: {
  segment: Customer["customerSegment"];
  className?: string;
  showTooltip?: boolean;
}) {
  const { formatAmount } = useOrganizationCurrency();
  const badgeLabel = CUSTOMER_SEGMENT.label(segment);
  const badgeNode = (
    <Badge
      icon={CUSTOMER_SEGMENT.icon(segment)}
      tone={CUSTOMER_SEGMENT.tone(segment)}
      className={cn("cursor-default", className)}
    >
      {badgeLabel}
    </Badge>
  );

  if (!showTooltip) {
    return badgeNode;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-default" tabIndex={-1}>
          {badgeNode}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" align="center" className="max-w-64 space-y-1 text-left">
        <p className="font-medium">{badgeLabel}</p>
        <p>{getCustomerSegmentCriteria(segment, formatAmount)}</p>
      </TooltipContent>
    </Tooltip>
  );
}

export {
  CustomerSegmentBadge,
  formatCustomerDate,
};
