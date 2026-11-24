import { describe, expect, it } from "vitest";
import { appointmentUtcRange, zonedDateTimeToUtc } from "./zonedDateTime";

describe("zonedDateTimeToUtc", () => {
  it("converts Athens wall time using the date-specific offset", () => {
    expect(zonedDateTimeToUtc("2026-07-15T10:30", "Europe/Athens")?.toISOString())
      .toBe("2026-07-15T07:30:00.000Z");
    expect(zonedDateTimeToUtc("2026-01-15T10:30", "Europe/Athens")?.toISOString())
      .toBe("2026-01-15T08:30:00.000Z");
  });

  it("preserves explicit offsets and rejects invalid ranges", () => {
    expect(zonedDateTimeToUtc("2026-07-15T10:30:00+03:00", "UTC")?.toISOString())
      .toBe("2026-07-15T07:30:00.000Z");
    expect(appointmentUtcRange({
      scheduledStart: "2026-07-15T10:30",
      scheduledEnd: "2026-07-15T10:00",
      durationMinutes: 30,
      timeZone: "Europe/Athens",
    })).toBeNull();
  });
});
