import { defineVocabulary } from "@/lib/vocabulary";
import { BOOKING_PLATFORMS } from "@/shared/vocabularies";

export { DEFAULT_BOOKING_PLATFORM } from "@/shared/vocabularies";

/** Where a booking came from. A value outside the list (one saved before the list) reads as itself. */
export const BOOKING_PLATFORM = defineVocabulary(BOOKING_PLATFORMS.entries);

/** A booking's status; a new booking is confirmed. A value outside the list reads as itself. */
export const BOOKING_STATUS = defineVocabulary<"confirmed">({
  confirmed: { label: "Confirmed" },
});
