import { describe, expect, it } from "vitest";

import { bookingSchema } from "./form-schemas";

describe("bookingSchema", () => {
  it("rejects bookings where check-out precedes check-in", () => {
    expect(() =>
      bookingSchema.parse({
        platform: "airbnb",
        guestName: "Guest",
        checkInDate: "2026-03-10",
        checkOutDate: "2026-03-09",
        numNights: 1,
        numGuests: 2,
        totalPrice: 150,
        currency: "EUR",
        touristTax: 8,
      }),
    ).toThrow("Check-out date must be after check-in date");
  });

  it("treats calling-code-only guest phones as empty optional values", () => {
    const parsed = bookingSchema.parse({
      platform: "airbnb",
      guestName: "Guest",
      guestPhone: "+30",
      guestCountry: "GRC",
      checkInDate: "2026-03-10",
      checkOutDate: "2026-03-12",
      numNights: 2,
      numGuests: 2,
      totalPrice: 150,
      currency: "EUR",
      touristTax: 8,
    });

    expect(parsed.guestPhone).toBeUndefined();
  });
});
