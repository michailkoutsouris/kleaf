import { describe, expect, it } from "vitest";
import { addDays, addMonths, appointmentUtcRange, calendarWeek, daysBetween, dateInTimeZone, isCalendarDate, rentalDays, startOfDayInTimeZone, zonedDateTimeToUtc } from "./business-dates";
import { daysOpen } from "./balances";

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

describe("business days", () => {
  it("start at midnight in the business time zone, or at its first hour when DST skips midnight", () => {
    expect(new Date(startOfDayInTimeZone("2026-11-25", "America/Los_Angeles")).toISOString()).toBe("2026-11-25T08:00:00.000Z");
    expect(new Date(startOfDayInTimeZone("2026-11-25", "Pacific/Auckland")).toISOString()).toBe("2026-11-24T11:00:00.000Z");
    // Chile moves its clocks from 00:00 to 01:00 on 6 September 2026.
    expect(new Date(startOfDayInTimeZone("2026-09-06", "America/Santiago")).toISOString()).toBe("2026-09-06T04:00:00.000Z");
    expect(startOfDayInTimeZone("not a date", "UTC")).toBeNaN();
  });

  it("are the local date of a moment, and move by whole days and months as calendar dates", () => {
    const lateEvening = Date.parse("2026-12-01T07:30:00Z"); // 23:30 on 30 November in Los Angeles
    expect(dateInTimeZone("America/Los_Angeles", lateEvening)).toBe("2026-11-30");
    expect(dateInTimeZone("Pacific/Auckland", lateEvening)).toBe("2026-12-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    // A month-end date stays in its target month: it never runs on into the next one.
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2027-03-31", 1)).toBe("2027-04-30");
    expect(addMonths("2027-01-15", 12)).toBe("2028-01-15");
    expect(addMonths("2027-03-31", -1)).toBe("2027-02-28");
  });
});

describe("daysBetween", () => {
  it("counts calendar days, across a DST change too", () => {
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-03-30", "2026-03-28")).toBe(-2);
  });
});

describe("calendarWeek", () => {
  it("runs from the week's first weekday to the next one", () => {
    // 2030-07-24 is a Wednesday.
    expect(calendarWeek("2030-07-24", 1)).toEqual({ start: "2030-07-22", end: "2030-07-29" });
    expect(calendarWeek("2030-07-24", 0)).toEqual({ start: "2030-07-21", end: "2030-07-28" });
    expect(calendarWeek("2030-07-21", 1)).toEqual({ start: "2030-07-15", end: "2030-07-22" });
    expect(calendarWeek("2030-07-27", 6)).toEqual({ start: "2030-07-27", end: "2030-08-03" });
  });
});

describe("isCalendarDate", () => {
  it("takes a bare YYYY-MM-DD date only", () => {
    expect(isCalendarDate("2026-03-29")).toBe(true);
    expect(isCalendarDate("2026-03-29T10:00")).toBe(false);
    expect(isCalendarDate(20260329)).toBe(false);
    expect(isCalendarDate(undefined)).toBe(false);
  });
});

describe("rentalDays", () => {
  // Regression: the count read the times in the computer's zone, so a night the clocks went back made 25 hours and an extra day.
  it("counts started days whatever the computer's daylight-saving changes, at least one", () => {
    expect(rentalDays("2026-10-24T10:00", "2026-10-26T10:00")).toBe(2);
    expect(rentalDays("2026-03-28T10:00", "2026-03-30T10:00")).toBe(2);
    expect(rentalDays("2026-06-01T10:00", "2026-06-03T10:01")).toBe(3);
    expect(rentalDays("2026-06-01", "2026-06-04")).toBe(3);
    expect(rentalDays("2026-06-01T10:00", "2026-06-01T09:00")).toBe(1);
  });
});

describe("daysOpen", () => {
  it("counts calendar days to today, none for a future, blank or unreadable date", () => {
    // Across the March DST change, still whole days.
    expect(daysOpen("2026-03-01", "2026-04-01")).toBe(31);
    expect(daysOpen("2026-03-01T22:30:00.000Z", "2026-03-02")).toBe(1);
    expect(daysOpen("2026-05-01", "2026-04-01")).toBe(0);
    expect(daysOpen(null, "2026-04-01")).toBe(0);
    expect(daysOpen("soon", "2026-04-01")).toBe(0);
  });
});
