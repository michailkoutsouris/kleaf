import { defineVocabulary } from "@/lib/vocabulary";
import { BuildingApartmentIcon, GlobeIcon, HouseIcon, KeyIcon, StorefrontIcon } from "@/components/ui/phosphor-icons";
import { BOOKING_PLATFORMS, BOOKING_STATUSES } from "@/shared/vocabularies";

export { DEFAULT_BOOKING_PLATFORM } from "@/shared/vocabularies";

/** Where a booking came from. A value outside the list (one saved before the list) reads as itself. */
export const BOOKING_PLATFORM = defineVocabulary(BOOKING_PLATFORMS.entries, { direct: StorefrontIcon, airbnb: HouseIcon, booking: BuildingApartmentIcon, vrbo: KeyIcon, other: GlobeIcon });

/** A booking's status, set by the owner; a new booking is confirmed. */
export const BOOKING_STATUS = defineVocabulary(BOOKING_STATUSES.entries);
