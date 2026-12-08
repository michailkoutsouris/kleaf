import { FactoryIcon, HandshakeIcon, ShoppingBagIcon, StorefrontIcon, TruckIcon, WrenchIcon, type PhosphorIcon } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import { CustomerCountryFigure } from "@/components/customers/customer-country-figure";
import { formatAddressDisplay } from "@/shared/address";
import { formatCountryDisplayName } from "@/shared/country";
import { formatMoney } from "@/shared/currency";
import { formatDate } from "@/lib/formats";
import {
  type InventorySupplier,
  type InventorySupplierPaymentMethod,
  type InventorySupplierPaymentTerms,
  type InventorySupplierType,
} from "@/lib/storage";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SUPPLIER_TYPE_META: Record<
  InventorySupplierType,
  { icon: PhosphorIcon; label: () => string }
> = {
  manufacturer: { icon: FactoryIcon, label: () => t("Manufacturer") },
  distributor: { icon: TruckIcon, label: () => t("Distributor") },
  wholesaler: { icon: StorefrontIcon, label: () => t("Wholesaler") },
  retailer: { icon: ShoppingBagIcon, label: () => t("Retailer") },
  service_provider: { icon: WrenchIcon, label: () => t("Service Provider") },
  other: { icon: HandshakeIcon, label: () => t("Other") },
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


function formatSupplierDate(dateString: string | null | undefined) {
  if (!dateString) return t("Not recorded");

  try {
    return formatDate(dateString, { dateStyle: "medium" });
  } catch {
    return t("Not recorded");
  }
}

function formatSupplierCurrency(
  amount: number | null | undefined,
  currency?: string,
) {
  if (amount === null || amount === undefined) return t("Not recorded");
  return formatMoney(amount, currency);
}

function getSupplierTypeMeta(type: InventorySupplierType): {
  icon: PhosphorIcon;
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
    country);
}

/** "City, Country", or nothing when neither is recorded. */
function getSupplierLocation(supplier: InventorySupplier) {
  return [supplier.city, getCountryLabel(supplier.country)].filter(Boolean).join(", ");
}

function getSupplierAddress(supplier: InventorySupplier) {
  return (
    formatAddressDisplay(
      {
        address: supplier.address,
        city: supplier.city,
        postalCode: supplier.postalCode,
        country: supplier.country,
      },
    ) || t("Not recorded")
  );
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
            // Neutral: a rating on every row is not what the accent is for.
            star <= rounded ? "text-foreground" : "text-muted-foreground/35",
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
  getSupplierInitials,
  getSupplierLocation,
  getSupplierPaymentMethodLabel,
  getSupplierPaymentTermsLabel,
  getSupplierTypeMeta,
};
