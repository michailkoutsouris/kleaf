import { businessDate, businessToday } from "@/lib/formats";
import { defineVocabulary } from "@/lib/vocabulary";
import { KeyIcon, StorefrontIcon, UserIcon } from "@/components/ui/phosphor-icons";
import { ACQUISITION_SOURCES, LISTING_STATUSES, RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES, REPAIR_ORDER_LINE_TYPES, REPAIR_ORDER_STATUSES, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "@/shared/vocabularies";

export const VEHICLE_OWNERSHIP = defineVocabulary(VEHICLE_OWNERSHIPS.entries, { customer: UserIcon, dealer_stock: StorefrontIcon, rental_fleet: KeyIcon });

export const VEHICLE_FUEL = defineVocabulary(VEHICLE_FUEL_TYPES.entries);

export const VEHICLE_TRANSMISSION = defineVocabulary(VEHICLE_TRANSMISSIONS.entries);

// Status tones (DESIGN.md): the accent marks the one status that is live work,
// green a finished step, amber one that waits on something, red one that stopped.
export const REPAIR_ORDER_STATUS = defineVocabulary(REPAIR_ORDER_STATUSES.entries);

export const REPAIR_ORDER_LINE_TYPE = defineVocabulary(REPAIR_ORDER_LINE_TYPES.entries);

export const LISTING_STATUS = defineVocabulary(LISTING_STATUSES.entries);

export const ACQUISITION_SOURCE = defineVocabulary(ACQUISITION_SOURCES.entries);

export const RENTAL_STATUS = defineVocabulary(RENTAL_STATUSES.entries);

export const RENTAL_PAYMENT_STATUS = defineVocabulary(RENTAL_PAYMENT_STATUSES.entries);

/** True when a vehicle's due date (service, inspection, insurance) is before today in the business's time zone. */
export const isVehicleDateOverdue = (date: string | null | undefined, timeZone: string): boolean => {
  if (!date) return false;
  const day = businessDate(date, timeZone);
  return Boolean(day) && day < businessToday(timeZone);
};
