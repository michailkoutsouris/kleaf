import { describe, expect, it } from "vitest";

import { appointmentMinutes, availabilityOn, readWeek, DEFAULT_OPENING_HOURS, clashes, isBookableTopic, isoWeekday, normalizeSlotMinutes, readScheduleSettings, slotIsFree, slotStarts, staffDay, staffOffersTopic, topicForStaff, type StaffAvailability } from "./schedule";
import { expandRecurrence, nthRecurrenceDate, recurrenceOccursOn } from "./recurrence";

describe("the shared schedule rules", () => {
  it("keeps a duration within 5 minutes and a day, and refuses anything shorter", () => {
    expect([4, 5, 50.7, 2000, "45", null, Number.NaN].map(appointmentMinutes)).toEqual([undefined, 5, 50, 1440, 45, undefined, undefined]);
  });

  it("rounds the slot interval up to 5 minutes, 5 to 240", () => {
    expect([1, 17, 30, 999, Number.NaN].map(normalizeSlotMinutes)).toEqual([5, 20, 30, 240, 30]);
    // A saved interval reads by the same rule.
    expect(readScheduleSettings({ data: { schedule: { slotMinutes: 999 } } }).slotMinutes).toBe(240);
  });

  it("finds a clash by one rule: ends exclusive, the buffer kept, freed time ignored", () => {
    const other = { start: 600, end: 660 };
    expect(clashes(660, 720, other)).toBe(false);
    expect(clashes(660, 720, other, 15)).toBe(true);
    expect(clashes(630, 690, other)).toBe(true);
    expect(clashes(630, 690, { ...other, status: "cancelled" })).toBe(false);
  });

  it("reads a weekday the same on any computer: from the date, not the local clock", () => {
    expect(isoWeekday("2026-07-12")).toBe(7);
    expect(isoWeekday("2026-07-13")).toBe(1);
    const sundays: StaffAvailability = {
      personnelIds: ["PER-1"], everyone: false, kind: "off", startDate: "2026-07-01", endDate: "2026-07-01", allDay: true,
      recurrence: { frequency: "weekly", interval: 1, until: "2026-07-31", weekdays: [7] },
    };
    expect(availabilityOn(sundays, "2026-07-12")).toEqual({ from: 0, to: 1440 });
    expect(availabilityOn(sundays, "2026-07-13")).toBeNull();
  });

  it("has the service's defaults for a business that saved none", () => {
    expect(readScheduleSettings(null)).toMatchObject({ slotMinutes: 30, bufferMinutes: 0, backToBack: "on", durationMode: "exact", anchorMode: "clock" });
  });
});

describe("a week of hours", () => {
  it("reads each day over the business's same day: a missing day or a bad time follows it, a break needs both ends", () => {
    const week = readWeek({ "1": { open: true, from: "10:00", to: "8pm", breakFrom: "12:00" }, "0": { open: true } }, DEFAULT_OPENING_HOURS);
    expect(week["1"]).toEqual({ open: true, from: "10:00", to: "17:00", breakFrom: null, breakTo: null });
    expect(week["6"]).toEqual({ ...DEFAULT_OPENING_HOURS["6"], breakFrom: null, breakTo: null });
    expect(Object.keys(week)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
  });
});

describe("booking start times", () => {
  const hours = { open: true, from: 540, to: 720 }; // 09:00-12:00
  const policy = { slotMinutes: 60, bufferMinutes: 15, anchorMode: "clock" as const, backToBack: "on" as const };
  const booking = { start: 540, end: 570 }; // 09:00-09:30

  it("starts on the grid and right after a booking and its buffer, clear of the break", () => {
    const starts = slotStarts({ hours, durationMinutes: 30, schedule: policy, bookings: [booking], blocked: [{ from: 660, to: 690 }] });
    // 11:00 is in the break, and the break's end is no booking to start after.
    expect(starts).toEqual([540, 585, 600]);
    expect(starts.filter((start) => slotIsFree(start, start + 30, [booking], policy.bufferMinutes))).toEqual([585, 600]);
  });

  it("with back-to-back only, offers just the starts touching a booking the buffer apart; a cancelled one frees its time", () => {
    const only = { ...policy, backToBack: "only" as const };
    expect(slotStarts({ hours, durationMinutes: 30, schedule: only, bookings: [{ start: 600, end: 630 }], blocked: [] })).toEqual([645]);
    expect(slotStarts({ hours, durationMinutes: 60, schedule: only, bookings: [{ ...booking, status: "cancelled" }], blocked: [] })).toEqual([540, 600, 660]);
  });
});

describe("a repeat", () => {
  it("lands on its pattern from the first date, within its end date and count", () => {
    const fortnightly = { frequency: "weekly" as const, interval: 2, weekdays: [1, 3] };
    // Wednesday 1 July 2026 starts it: Mon 13 and Wed 15 are the next week it repeats.
    expect(recurrenceOccursOn(fortnightly, "2026-07-01", "2026-07-01")).toBe(true);
    expect(recurrenceOccursOn(fortnightly, "2026-07-06", "2026-07-06")).toBe(true);
    expect(recurrenceOccursOn(fortnightly, "2026-07-01", "2026-07-08")).toBe(false);
    expect(recurrenceOccursOn(fortnightly, "2026-07-01", "2026-07-13")).toBe(true);
    expect(recurrenceOccursOn(fortnightly, "2026-07-01", "2026-06-29")).toBe(false);
    expect(recurrenceOccursOn({ frequency: "daily", interval: 1, count: 3 }, "2026-07-01", "2026-07-03")).toBe(true);
    expect(recurrenceOccursOn({ frequency: "daily", interval: 1, count: 3 }, "2026-07-01", "2026-07-04")).toBe(false);
    expect(recurrenceOccursOn({ frequency: "monthly", interval: 1 }, "2026-01-31", "2026-02-28")).toBe(true);
    expect(recurrenceOccursOn({ frequency: "monthly", interval: 1, until: "2026-03-30" }, "2026-01-31", "2026-03-31")).toBe(false);
    expect(recurrenceOccursOn({ frequency: "yearly", interval: 1 }, "2026-07-01", "2027-07-01")).toBe(true);
  });

  it("steps to the same dates a calendar event repeats on, a month-end start staying at month end", () => {
    const monthly = { frequency: "monthly" as const, interval: 1 };
    const dates = [0, 1, 2].map((n) => nthRecurrenceDate(monthly, "2026-01-31", n));
    expect(dates).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(dates.every((date) => recurrenceOccursOn(monthly, "2026-01-31", date))).toBe(true);
    expect(nthRecurrenceDate({ frequency: "yearly", interval: 1 }, "2028-02-29", 1)).toBe("2029-02-28");
    expect(nthRecurrenceDate({ frequency: "weekly", interval: 2 }, "2026-07-01", 1)).toBe("2026-07-15");
  });

  it("expands weekly rules with weekdays to the exact dates recurrenceOccursOn accepts", () => {
    const rule = { frequency: "weekly" as const, interval: 2, weekdays: [1, 3, 5], count: 5 };
    // Wed 1 Jul 2026 -> Wed 1, Fri 3, then fortnight later Mon 13, Wed 15, Fri 17.
    const expanded = expandRecurrence(rule, "2026-07-01");
    expect(expanded).toEqual(["2026-07-01", "2026-07-03", "2026-07-13", "2026-07-15", "2026-07-17"]);
    expect(expanded.every((date) => recurrenceOccursOn(rule, "2026-07-01", date))).toBe(true);
    expect(recurrenceOccursOn(rule, "2026-07-01", "2026-07-27")).toBe(false);
  });
});

describe("a staff member's day", () => {
  const weekly = { "1": { open: true, from: "09:00", to: "17:00", breakFrom: "13:00", breakTo: "13:30" } };
  const schedule = { ...readScheduleSettings(null), closures: ["2030-07-29"] };

  it("is their weekly hours and break, with the stretches their time off closes", () => {
    const off: StaffAvailability = { personnelIds: ["PER-1"], everyone: false, kind: "off", startDate: "2030-07-22", endDate: "2030-07-23", allDay: false, startTime: "15:00", endTime: "10:00" };
    // Time off once runs on from its start (Monday 15:00) to its end (Tuesday 10:00).
    const monday = staffDay({ date: "2030-07-22", weekly, schedule, entries: [off] });
    expect(monday.hours).toEqual({ open: true, from: "09:00", to: "17:00", breakFrom: "13:00", breakTo: "13:30" });
    expect(monday.breakTime).toEqual({ from: 780, to: 810 });
    expect(monday.closed.map(({ from, to }) => [from, to])).toEqual([[900, 1440]]);
    expect(staffDay({ date: "2030-07-23", weekly, schedule, entries: [off] }).closed.map(({ from, to }) => [from, to])).toEqual([[0, 600]]);
  });

  it("takes an hours entry's hours instead of the usual ones, without the break", () => {
    const saturday: StaffAvailability = { personnelIds: ["PER-1"], everyone: false, kind: "hours", startDate: "2030-07-27", endDate: "2030-07-27", allDay: false, startTime: "10:00", endTime: "14:00" };
    const day = staffDay({ date: "2030-07-27", weekly, schedule, entries: [saturday] });
    expect(day.hours).toEqual({ open: true, from: "10:00", to: "14:00" });
    expect(day.breakTime).toBeNull();
  });

  it("is closed on a business closure, whatever their own hours", () => {
    expect(staffDay({ date: "2030-07-29", weekly, schedule, entries: [] }).hours.open).toBe(false);
  });
});

describe("appointment topics for a staff member", () => {
  const topic = { id: "PSV-1", appointmentDurationMinutes: 30, defaultPrice: 50 };

  it("takes the staff member's own duration and price, else the topic's", () => {
    expect(topicForStaff(topic, { bookableServiceOverrides: { "PSV-1": { durationMinutes: 75, price: 85 } } })).toEqual({ durationMinutes: 75, price: 85 });
    expect(topicForStaff(topic, { bookableServiceOverrides: { "PSV-1": { durationMinutes: null, price: null } } })).toEqual({ durationMinutes: 30, price: 50 });
    expect(topicForStaff({ id: "PSV-2" }, undefined)).toEqual({ durationMinutes: 30, price: 0 });
  });

  it("books active topics only, and a staff member's own list when they have one", () => {
    expect(isBookableTopic({})).toBe(true);
    expect(isBookableTopic({ isActive: false })).toBe(false);
    expect(isBookableTopic({ isAppointmentTopic: false })).toBe(false);
    expect(staffOffersTopic({ bookableServiceIds: [] }, "PSV-1")).toBe(true);
    expect(staffOffersTopic({ bookableServiceIds: ["PSV-2"] }, "PSV-1")).toBe(false);
  });
});
