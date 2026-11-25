import { describe, expect, it } from "vitest";

import {
  readBookingSettings,
  serviceForStaff,
  staffClosureApplies,
} from "../src/routes/booking";

describe("public booking policy", () => {
  it("normalizes appearance settings, keeps a usable language and prices in the business currency", () => {
    const booking = readBookingSettings({
      currency: "usd",
      data: {
        booking: {
          template: "bold",
          radius: "round",
          accentColor: "#AABBCC",
          languages: ["en"],
          defaultLanguage: "el",
          currency: "GBP", // a booking page currency of its own is ignored
        },
      },
    });

    expect(booking.template).toBe("bold");
    expect(booking.radius).toBe("round");
    expect(booking.accentColor).toBe("#aabbcc");
    expect(booking.languages).toEqual(["en"]);
    expect(booking.defaultLanguage).toBe("en");
    expect(booking.currency).toBe("USD");
  });

  it("applies the selected staff member's duration and price", () => {
    const topic = { id: "PSV-1", durationMinutes: 30, price: 45 };
    expect(
      serviceForStaff(topic, {
        serviceOverrides: {
          "PSV-1": { durationMinutes: 90, price: 120 },
        },
      }),
    ).toEqual({ id: "PSV-1", durationMinutes: 90, price: 120 });
  });

  it("applies weekly closures to every selected staff member", () => {
    const closure = {
      id: "closure-1",
      staffIds: ["PER-1", "PER-2"],
      dateFrom: "2026-07-01",
      dateTo: "2026-07-31",
      allDay: true,
      start: "09:00",
      end: "17:00",
      recurrence: "weekly" as const,
      weekdays: [3],
    };

    expect(staffClosureApplies(closure, "2026-07-15", "PER-2")).toBe(true);
    expect(staffClosureApplies(closure, "2026-07-16", "PER-2")).toBe(false);
    expect(staffClosureApplies(closure, "2026-07-15", "PER-3")).toBe(false);
  });
});
