import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import {
  Building2,
  Factory,
  Globe,
  Handshake,
  Mail,
  MapPin,
  Phone,
  ShoppingBag,
  Store,
  Truck,
  Wrench,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import { CustomerCountryFigure } from "@/components/customers/customer-country-map";
import {
  buildCustomerAddressValue,
  formatAddressDisplay,
} from "@/shared/address";
import { formatCountryDisplayName } from "@/shared/country";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";
import { formatPhoneDisplayValue } from "@/shared/phone";
import {
  type InventorySupplier,
  type InventorySupplierPaymentMethod,
  type InventorySupplierPaymentTerms,
  type InventorySupplierType,
} from "@/lib/storage";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SUPPLIER_TYPE_META: Record<
  InventorySupplierType,
  { icon: LucideIcon; label: () => string }
> = {
  manufacturer: { icon: Factory, label: () => t("Manufacturer") },
  distributor: { icon: Truck, label: () => t("Distributor") },
  wholesaler: { icon: Store, label: () => t("Wholesaler") },
  retailer: { icon: ShoppingBag, label: () => t("Retailer") },
  service_provider: { icon: Wrench, label: () => t("Service Provider") },
  other: { icon: Handshake, label: () => t("Other") },
};

const SUPPLIER_TYPE_BADGE_STYLES: Record<
  InventorySupplierType,
  { variant: "default" | "secondary" | "outline"; className?: string }
> = {
  manufacturer: { variant: "secondary" },
  distributor: { variant: "secondary" },
  wholesaler: { variant: "secondary" },
  retailer: { variant: "secondary" },
  service_provider: { variant: "secondary" },
  other: { variant: "outline", className: "text-muted-foreground" },
};

const PAYMENT_TERMS_LABELS: Record<InventorySupplierPaymentTerms, () => string> = {
  immediate: () => t("Immediate"),
  net_7: () => t("Net 7 days"),
  net_15: () => t("Net 15 days"),
  net_30: () => t("Net 30 days"),
  net_45: () => t("Net 45 days"),
  net_60: () => t("Net 60 days"),
  net_90: () => t("Net 90 days"),
  custom: () => t("Custom"),
};

const PAYMENT_METHOD_LABELS: Record<InventorySupplierPaymentMethod, () => string> = {
  bank_transfer: () => t("Bank Transfer"),
  cash: () => t("Cash"),
  check: () => t("Check"),
  credit_card: () => t("Credit Card"),
  other: () => t("Other"),
};

function getLocale() {
  return getLanguage() === "el" ? el : enUS;
}

function formatSupplierDate(dateString: string | null | undefined) {
  if (!dateString) return t("Not recorded");

  try {
    return format(new Date(dateString), "dd MMM yyyy", { locale: getLocale() });
  } catch {
    return t("Not recorded");
  }
}

function formatSupplierCurrency(
  amount: number | null | undefined,
  currency?: string,
) {
  if (amount === null || amount === undefined) return t("Not recorded");
  return formatMoney(amount, currency, {
    locale: getCurrencyLocale(getLanguage() === "el" ? "el" : "en"),
  });
}

function getSupplierTypeMeta(type: InventorySupplierType): {
  icon: LucideIcon;
  label: string;
} {
  const meta = SUPPLIER_TYPE_META[type] ?? SUPPLIER_TYPE_META.other;
  return { icon: meta.icon, label: meta.label() };
}

function getSupplierPaymentTermsLabel(terms: InventorySupplierPaymentTerms) {
  const label = PAYMENT_TERMS_LABELS[terms];
  return label ? label() : t("Not recorded");
}

function getSupplierPaymentMethodLabel(method: InventorySupplierPaymentMethod) {
  const label = PAYMENT_METHOD_LABELS[method];
  return label ? label() : t("Not recorded");
}

function getCountryLabel(country: InventorySupplier["country"]) {
  return formatCountryDisplayName(
    country,
    getLanguage() === "el" ? "el" : "en",
  );
}

function getSupplierLocation(supplier: InventorySupplier) {
  return (
    [supplier.city, getCountryLabel(supplier.country)]
      .filter(Boolean)
      .join(", ") || t("Not recorded")
  );
}

function getSupplierAddress(supplier: InventorySupplier) {
  return (
    formatAddressDisplay(
      buildCustomerAddressValue(
        {
          address: supplier.address,
          city: supplier.city,
          postalCode: supplier.postalCode,
          country: supplier.country,
        },
        getLanguage() === "el" ? "el" : "en",
      ),
      getLanguage() === "el" ? "el" : "en",
    ) || t("Not recorded")
  );
}

function getSupplierContactItems(supplier: InventorySupplier): Array<{
  icon: LucideIcon;
  label: string;
  value: string;
}> {
  const items: Array<{ icon: LucideIcon; label: string; value: string }> = [];

  if (supplier.email) {
    items.push({ icon: Mail, label: t("Email"), value: supplier.email });
  }

  if (supplier.phone) {
    items.push({
      icon: Phone,
      label: t("Phone"),
      value: formatPhoneDisplayValue(supplier.phone) || supplier.phone,
    });
  }

  const location = [supplier.city, getCountryLabel(supplier.country)]
    .filter(Boolean)
    .join(", ");
  if (location) {
    items.push({ icon: MapPin, label: t("Location"), value: location });
  }

  if (supplier.website) {
    items.push({
      icon: Globe,
      label: t("Website"),
      value: supplier.website.replace(/^https?:\/\//, ""),
    });
  }

  return items;
}

function getSupplierInitials(supplier: InventorySupplier) {
  const parts = supplier.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (parts.length === 0) return "SP";
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
}

interface SupplierTypeBadgeProps {
  type: InventorySupplierType;
  className?: string;
}

function SupplierTypeBadge({ type, className }: SupplierTypeBadgeProps) {
  const badge = SUPPLIER_TYPE_BADGE_STYLES[type] ?? SUPPLIER_TYPE_BADGE_STYLES.other;
  const meta = getSupplierTypeMeta(type);

  return (
    <Badge
      icon={meta.icon}
      variant={badge.variant}
      className={cn("cursor-default", badge.className, className)}
    >
      {meta.label}
    </Badge>
  );
}

interface SupplierRatingProps {
  rating: number | null | undefined;
  className?: string;
  emptyLabel?: string;
  starClassName?: string;
}

function SupplierRating({
  rating,
  className,
  emptyLabel,
  starClassName,
}: SupplierRatingProps) {
  if (!rating) {
    return (
      <span className={cn("text-xs text-muted-foreground", className)}>
        {emptyLabel ?? t("Unrated")}
      </span>
    );
  }

  const rounded = Math.round(rating);

  return (
    <div className={cn("inline-flex items-center gap-0.5", className)}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span
          key={star}
          aria-hidden
          className={cn(
            "text-base leading-none",
            starClassName,
            star <= rounded ? "text-primary" : "text-muted-foreground/35",
          )}
        >
          ★
        </span>
      ))}
      <span className="sr-only">
        {rounded} / 5 {t("Stars")}
      </span>
    </div>
  );
}

export {
  CustomerCountryFigure as SupplierCountryFigure,
  SupplierRating,
  SupplierTypeBadge,
  formatSupplierCurrency,
  formatSupplierDate,
  getSupplierAddress,
  getSupplierContactItems,
  getSupplierInitials,
  getSupplierPaymentMethodLabel,
  getSupplierPaymentTermsLabel,
  getSupplierTypeMeta,
};
