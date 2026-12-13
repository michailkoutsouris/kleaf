import {
  FactoryIcon,
  HandshakeIcon,
  ShoppingBagIcon,
  StorefrontIcon,
  TruckIcon,
  WrenchIcon,
} from "@/components/ui/phosphor-icons";

import { VocabularyBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCountryDisplayName } from "@/shared/country";
import type { InventorySupplier } from "./suppliers-storage";
import { t } from "@/lib/i18n";
import { currentLanguage } from "@/lib/preferences";
import { defineVocabulary } from "@/lib/vocabulary";
import {
  SUPPLIER_PAYMENT_METHODS,
  SUPPLIER_PAYMENT_TERMS as PAYMENT_TERMS,
  SUPPLIER_TYPES,
  type SupplierType,
} from "@/shared/vocabularies";
import { cn } from "@/lib/utils";

/** A supplier's kind; its icon stands in for the supplier's photo until it has one. */
export const SUPPLIER_TYPE = defineVocabulary(SUPPLIER_TYPES.entries, { manufacturer: FactoryIcon, distributor: TruckIcon, wholesaler: StorefrontIcon, retailer: ShoppingBagIcon, service_provider: WrenchIcon, other: HandshakeIcon });

export const SUPPLIER_PAYMENT_TERMS = defineVocabulary(PAYMENT_TERMS.entries);

export const SUPPLIER_PAYMENT_METHOD = defineVocabulary(SUPPLIER_PAYMENT_METHODS.entries);

/** "City, Country", or nothing when neither is recorded. */
function getSupplierLocation(supplier: InventorySupplier) {
  return [supplier.city, formatCountryDisplayName(supplier.country, currentLanguage())].filter(Boolean).join(", ");
}

interface SupplierTypeBadgeProps {
  type: SupplierType;
  className?: string;
}

function SupplierTypeBadge({ type, className }: SupplierTypeBadgeProps) {
  return (
    <VocabularyBadge vocabulary={SUPPLIER_TYPE} value={type} className={cn("cursor-default", className)} />
  );
}

interface SupplierRatingProps {
  rating: number | null | undefined;
  /** Makes the stars buttons: one sets the rating, the same one again clears it. */
  onChange?: (rating: number) => void;
  className?: string;
}

/** Five stars, the rating's filled; with `onChange`, the stars set it. */
function SupplierRating({ rating, onChange, className }: SupplierRatingProps) {
  const rounded = Math.round(rating ?? 0);
  if (!rounded && !onChange) {
    return <span className={cn("text-xs text-muted-foreground", className)}>{t("Unrated")}</span>;
  }

  // Neutral: a rating on every row is not what the accent is for.
  const star = (value: number) => (
    <span aria-hidden className={cn("text-base leading-none", value <= rounded ? "text-foreground" : "text-muted-foreground/35")}>
      ★
    </span>
  );

  if (onChange) {
    return (
      <div className={cn("flex h-[var(--control-h)] items-center gap-1", className)}>
        {[1, 2, 3, 4, 5].map((value) => (
          <Button
            key={value}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("Rate {{rating}} out of 5", { rating: value })}
            aria-pressed={value === rounded}
            onClick={() => onChange(value === rounded ? 0 : value)}
          >
            {star(value)}
          </Button>
        ))}
        {rounded > 0 ? <span className="ml-2 text-sm text-muted-foreground">{rounded}/5</span> : null}
      </div>
    );
  }

  return (
    <div className={cn("inline-flex items-center gap-0.5", className)}>
      {[1, 2, 3, 4, 5].map((value) => (
        <span key={value}>{star(value)}</span>
      ))}
      <span className="sr-only">
        {t("{{rating}} out of 5 stars", { rating: rounded })}
      </span>
    </div>
  );
}

export {
  SupplierRating,
  SupplierTypeBadge,
  getSupplierLocation,
};
