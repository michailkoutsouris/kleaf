import { defineVocabulary } from "@/lib/vocabulary";
import { BOOKING_PLATFORMS } from "@/shared/vocabularies";

/** Where a booking came from. A value outside the list (the sample business's "direct") reads as itself. */
export const BOOKING_PLATFORM = defineVocabulary(BOOKING_PLATFORMS.entries);

/** A new booking's platform, and the one a booking saved without one reads as. */
export const DEFAULT_BOOKING_PLATFORM = "airbnb";

/** A booking's status; the service saves every booking as confirmed. */
export const BOOKING_STATUS = defineVocabulary<"confirmed">({
  confirmed: { label: "Confirmed" },
});
