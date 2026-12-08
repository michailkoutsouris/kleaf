import { FactoryIcon, HandshakeIcon, ShoppingBagIcon, StorefrontIcon, TruckIcon, WrenchIcon } from "@/components/ui/phosphor-icons";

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
import { defineVocabulary } from "@/lib/vocabulary";
import { cn } from "@/lib/utils";

/** A supplier's kind; its icon stands in for the supplier's photo until it has one. */
export const SUPPLIER_TYPE = defineVocabulary<InventorySupplierType>({
  manufacturer: { label: "Manufacturer", icon: FactoryIcon },
  distributor: { label: "Distributor", icon: TruckIcon },
  wholesaler: { label: "Wholesaler", icon: StorefrontIcon },
  retailer: { label: "Retailer", icon: ShoppingBagIcon },
  service_provider: { label: "Service Provider", icon: WrenchIcon },
  other: { label: "Other", icon: HandshakeIcon },
});

export const SUPPLIER_PAYMENT_TERMS = defineVocabulary<InventorySupplierPaymentTerms>({
  immediate: { label: "Immediate" },
  net_7: { label: "Net 7 days" },
  net_15: { label: "Net 15 days" },
  net_30: { label: "Net 30 days" },
  net_45: { label: "Net 45 days" },
  net_60: { label: "Net 60 days" },
  net_90: { label: "Net 90 days" },
  custom: { label: "Custom" },
});

export const SUPPLIER_PAYMENT_METHOD = defineVocabulary<InventorySupplierPaymentMethod>({
  bank_transfer: { label: "Bank Transfer" },
  cash: { label: "Cash" },
  check: { label: "Check" },
  credit_card: { label: "Credit Card" },
  other: { label: "Other" },
});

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
  return (
    <Badge icon={SUPPLIER_TYPE.icon(type)} tone="neutral" className={cn("cursor-default", className)}>
      {SUPPLIER_TYPE.label(type)}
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
};
