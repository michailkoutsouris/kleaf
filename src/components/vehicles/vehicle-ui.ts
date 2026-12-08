// Shared formatting helpers and translated label maps for the Vehicles
// operation page. Kept tiny and pure so tables/dialogs/detail pages can
// reuse the same labels without duplicating switch statements.

import { formatDate, formatMoney } from "@/lib/formats";
import { defineVocabulary } from "@/lib/vocabulary";
import { ACQUISITION_SOURCES, LISTING_STATUSES, RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES, REPAIR_ORDER_STATUSES, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "@/shared/vocabularies";

export const VEHICLE_OWNERSHIP = defineVocabulary(VEHICLE_OWNERSHIPS.entries);

export const VEHICLE_FUEL = defineVocabulary(VEHICLE_FUEL_TYPES.entries);

export const VEHICLE_TRANSMISSION = defineVocabulary(VEHICLE_TRANSMISSIONS.entries);

// Status tones (DESIGN.md): the accent marks the one status that is live work,
// green a finished step, amber one that waits on something, red one that stopped.
export const REPAIR_ORDER_STATUS = defineVocabulary(REPAIR_ORDER_STATUSES.entries);

export const LISTING_STATUS = defineVocabulary(LISTING_STATUSES.entries);

export const ACQUISITION_SOURCE = defineVocabulary(ACQUISITION_SOURCES.entries);

export const RENTAL_STATUS = defineVocabulary(RENTAL_STATUSES.entries);

export const RENTAL_PAYMENT_STATUS = defineVocabulary(RENTAL_PAYMENT_STATUSES.entries);

/** An amount in the business currency (useOrganizationCurrency). */
export function formatVehicleCurrency(amount: number | undefined | null, currencyCode: string | null) {
  const value = Number(amount ?? 0);
  return formatMoney(Number.isFinite(value) ? value : 0, currencyCode, { minimumFractionDigits: 2 });
}

export function formatVehicleDate(dateValue?: string | null) {
  if (!dateValue) return "";
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return dateValue;
  return formatDate(parsed, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

export function formatVehicleDateTime(dateValue?: string | null) {
  if (!dateValue) return "";
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return dateValue;
  return formatDate(parsed, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVehicleHeadline(args: {
  make?: string;
  model?: string;
  year?: number;
}) {
  const parts = [args.year ? String(args.year) : "", args.make, args.model]
    .filter(Boolean)
    .map((part) => part!.trim())
    .filter(Boolean);
  return parts.join(" ");
}
