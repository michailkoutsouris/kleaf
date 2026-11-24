import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import {
  Building2,
  CircleOff,
  Crown,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  User,
  UserCheck,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CustomerCountryFigure } from "@/components/customers/customer-country-map";
import {
  buildCustomerAddressValue,
  formatAddressDisplay,
} from "@/shared/address";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatCountryDisplayName } from "@/shared/country";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";
import { formatPhoneDisplayValue } from "@/shared/phone";
import { getCachedSettings, type Customer } from "@/lib/storage";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const CUSTOMER_SEGMENT_STYLES: Record<
  Customer["customer_segment"],
  {
    variant: "default" | "secondary" | "outline";
    icon: LucideIcon;
    className?: string;
  }
> = {
  new: { variant: "secondary", icon: Sparkles },
  regular: { variant: "default", icon: UserCheck },
  vip: {
    variant: "default",
    icon: Crown,
    className: "bg-primary text-primary-foreground",
  },
  inactive: {
    variant: "outline",
    icon: CircleOff,
    className: "text-muted-foreground",
  },
};

function getLocale() {
  return getLanguage() === "el" ? el : enUS;
}

function getSegmentLabel(segment: Customer["customer_segment"]) {
  if (!segment) return t("New");
  return segment === "vip"
    ? "VIP"
    : t(segment.charAt(0).toUpperCase() + segment.slice(1));
}

function getCustomerSegmentCriteria(segment: Customer["customer_segment"]) {
  const visitThreshold = String(CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD);
  const amountThreshold = formatCustomerCurrency(
    CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
  );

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
    return format(new Date(dateString), "dd MMM yyyy", { locale: getLocale() });
  } catch {
    return t("Not recorded");
  }
}

function formatCustomerCurrency(amount: number) {
  return formatMoney(amount, getCachedSettings().currency, {
    locale: getCurrencyLocale(getLanguage() === "el" ? "el" : "en"),
  });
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
  icon: LucideIcon;
  label: string;
} {
  if (customerType === "business") {
    return { icon: Building2, label: t("Business") };
  }

  return { icon: User, label: t("Individual") };
}

function getCountryLabel(country: Customer["country"]) {
  return formatCountryDisplayName(
    country,
    getLanguage() === "el" ? "el" : "en",
  );
}

function getCustomerLocation(customer: Customer) {
  return (
    [customer.city, getCountryLabel(customer.country)]
      .filter(Boolean)
      .join(", ") || t("Not recorded")
  );
}

function getCustomerAddress(customer: Customer) {
  return (
    formatAddressDisplay(
      buildCustomerAddressValue(
        {
          address: customer.address,
          city: customer.city,
          postalCode: customer.postal_code,
          country: customer.country,
        },
        getLanguage() === "el" ? "el" : "en",
      ),
      getLanguage() === "el" ? "el" : "en",
    ) || t("Not recorded")
  );
}

function getCustomerContactItems(customer: Customer): Array<{
  icon: LucideIcon;
  label: string;
  value: string;
}> {
  const items: Array<{ icon: LucideIcon; label: string; value: string }> = [];

  if (customer.email) {
    items.push({ icon: Mail, label: t("Email"), value: customer.email });
  }

  if (customer.phone) {
    items.push({
      icon: Phone,
      label: t("Phone"),
      value: formatPhoneDisplayValue(customer.phone) || customer.phone,
    });
  }

  const location = [customer.city, getCountryLabel(customer.country)]
    .filter(Boolean)
    .join(", ");
  if (location) {
    items.push({ icon: MapPin, label: t("Location"), value: location });
  }

  return items;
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
          {getCustomerSegmentCriteria(segment)}
        </p>
      </TooltipContent>
    </Tooltip>
  );
}

export {
  CustomerCountryFigure,
  CustomerSegmentBadge,
  formatCustomerCurrency,
  formatCustomerDate,
  getCustomerAddress,
  getCustomerContactItems,
  getCustomerInitials,
  getCustomerTypeMeta,
};
