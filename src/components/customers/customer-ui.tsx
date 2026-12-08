import { BuildingsIcon, ProhibitIcon, CrownIcon, SparkleIcon, UserIcon, UserCheckIcon } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CustomerCountryFigure } from "@/components/customers/customer-country-figure";
import { formatAddressDisplay } from "@/shared/address";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatDate } from "@/lib/formats";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { type Customer } from "@/lib/storage";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { defineVocabulary } from "@/lib/vocabulary";

/** A customer's segment. Only VIP takes the accent; the other segments stay neutral. */
export const CUSTOMER_SEGMENT = defineVocabulary<Customer["customer_segment"]>({
  new: { label: "New", tone: "neutral", icon: SparkleIcon },
  regular: { label: "Regular", tone: "neutral", icon: UserCheckIcon },
  vip: { label: "VIP", tone: "info", icon: CrownIcon },
  inactive: { label: "Inactive", tone: "neutral", icon: ProhibitIcon },
});

export const CUSTOMER_TYPE = defineVocabulary<Customer["customer_type"]>({
  individual: { label: "Individual", icon: UserIcon },
  business: { label: "Business", icon: BuildingsIcon },
});

function getCustomerSegmentCriteria(
  segment: Customer["customer_segment"],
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

function getCustomerInitials(customer: Customer) {
  const parts = (customer.full_name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (parts.length === 0) return "CU";
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function getCustomerAddress(customer: Customer) {
  return (
    formatAddressDisplay(
      {
        address: customer.address,
        city: customer.city,
        postalCode: customer.postal_code,
        country: customer.country,
      },
    ) || t("Not recorded")
  );
}

function CustomerSegmentBadge({
  segment,
  className,
  showTooltip = true,
}: {
  segment: Customer["customer_segment"];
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
  CustomerCountryFigure,
  CustomerSegmentBadge,
  formatCustomerDate,
  getCustomerAddress,
  getCustomerInitials,
};
