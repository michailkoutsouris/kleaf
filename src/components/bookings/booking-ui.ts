import { defineVocabulary } from "@/lib/vocabulary";

/** Where a booking came from. A value outside the list (the sample business's "direct") reads as itself. */
export const BOOKING_PLATFORM = defineVocabulary<"airbnb" | "booking" | "vrbo" | "other">({
  airbnb: { label: "Airbnb" },
  booking: { label: "Booking.com" },
  vrbo: { label: "VRBO" },
  other: { label: "Other" },
});

/** A new booking's platform, and the one a booking saved without one reads as. */
export const DEFAULT_BOOKING_PLATFORM = "airbnb";
