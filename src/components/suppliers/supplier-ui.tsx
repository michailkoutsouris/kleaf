import { FactoryIcon, HandshakeIcon, ShoppingBagIcon, StorefrontIcon, TruckIcon, WrenchIcon } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import { formatCountryDisplayName } from "@/shared/country";
import { formatDate, formatMoney } from "@/lib/formats";
import {
  type InventorySupplier,
  type InventorySupplierType,
} from "@/lib/storage";
import { getLanguage, t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS as PAYMENT_TERMS, SUPPLIER_TYPES } from "@/shared/vocabularies";
import { cn } from "@/lib/utils";

/** A supplier's kind; its icon stands in for the supplier's photo until it has one. */
export const SUPPLIER_TYPE = defineVocabulary(SUPPLIER_TYPES.entries, { manufacturer: FactoryIcon, distributor: TruckIcon, wholesaler: StorefrontIcon, retailer: ShoppingBagIcon, service_provider: WrenchIcon, other: HandshakeIcon });

export const SUPPLIER_PAYMENT_TERMS = defineVocabulary(PAYMENT_TERMS.entries);

export const SUPPLIER_PAYMENT_METHOD = defineVocabulary(SUPPLIER_PAYMENT_METHODS.entries);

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

/** "City, Country", or nothing when neither is recorded. */
function getSupplierLocation(supplier: InventorySupplier) {
  return [supplier.city, formatCountryDisplayName(supplier.country, getLanguage())].filter(Boolean).join(", ");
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
  SupplierRating,
  SupplierTypeBadge,
  formatSupplierCurrency,
  formatSupplierDate,
  getSupplierLocation,
};
