import { BuildingsIcon, ProhibitIcon, CrownIcon, SparkleIcon, UserIcon, UserCheckIcon, type PhosphorIcon } from "@/components/ui/phosphor-icons";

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

const CUSTOMER_SEGMENT_STYLES: Record<
  Customer["customer_segment"],
  {
    variant: "default" | "secondary" | "outline";
    icon: PhosphorIcon;
    className?: string;
  }
> = {
  // Only VIP takes the accent; the other segments stay neutral.
  new: { variant: "outline", icon: SparkleIcon },
  regular: { variant: "secondary", icon: UserCheckIcon },
  vip: { variant: "default", icon: CrownIcon },
  inactive: {
    variant: "outline",
    icon: ProhibitIcon,
    className: "text-muted-foreground",
  },
};


function getSegmentLabel(segment: Customer["customer_segment"]) {
  if (!segment) return t("New");
  return segment === "vip"
    ? "VIP"
    : t(segment.charAt(0).toUpperCase() + segment.slice(1));
}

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

function getCustomerTypeMeta(customerType: Customer["customer_type"]): {
  icon: PhosphorIcon;
  label: string;
} {
  if (customerType === "business") {
    return { icon: BuildingsIcon, label: t("Business") };
  }

  return { icon: UserIcon, label: t("Individual") };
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
  // Defensive: a raw/legacy local record can carry an undefined or unknown
  // segment — fall back to the "new" style rather than crashing the whole list.
  const badge = CUSTOMER_SEGMENT_STYLES[segment] ?? CUSTOMER_SEGMENT_STYLES.new;
  const badgeLabel = getSegmentLabel(segment);
  const badgeNode = (
    <Badge
      icon={badge.icon}
      variant={badge.variant}
      className={cn("cursor-default", badge.className, className)}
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
      <TooltipContent
        side="top"
        align="center"
        className="max-w-64 space-y-1.5 px-3 py-2 text-left font-normal tracking-normal"
      >
        <p className="text-xs font-semibold tracking-[0.02em] text-popover-foreground">
          {badgeLabel}
        </p>
        <p className="text-[0.75rem] leading-5 text-popover-foreground/85">
          {getCustomerSegmentCriteria(segment, formatAmount)}
        </p>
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
  getCustomerTypeMeta,
};
