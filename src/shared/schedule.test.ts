import { describe, expect, it } from "vitest";

import { appointmentMinutes, isoWeekday, normalizeSlotMinutes, readScheduleSettings, staffClosureApplies } from "./schedule";

describe("the shared schedule rules", () => {
  it("keeps a duration within 5 minutes and a day, and refuses anything shorter", () => {
    expect([4, 5, 50.7, 2000, "45", null, Number.NaN].map(appointmentMinutes)).toEqual([undefined, 5, 50, 1440, 45, undefined, undefined]);
  });

  it("rounds the slot interval up to 5 minutes, 5 to 240", () => {
    expect([1, 17, 30, 999, Number.NaN].map(normalizeSlotMinutes)).toEqual([5, 20, 30, 240, 30]);
  });

  it("reads a weekday the same on any computer: from the date, not the local clock", () => {
    expect(isoWeekday("2026-07-12")).toBe(7);
    expect(isoWeekday("2026-07-13")).toBe(1);
    const weekly = {
      id: "c1",
      staffIds: ["PER-1"],
      dateFrom: "2026-07-01",
      dateTo: "2026-07-31",
      allDay: true,
      start: "09:00",
      end: "17:00",
      recurrence: "weekly" as const,
      weekdays: [7],
    };
    expect(staffClosureApplies(weekly, "2026-07-12", "PER-1")).toBe(true);
    expect(staffClosureApplies(weekly, "2026-07-13", "PER-1")).toBe(false);
  });

  it("has the service's defaults for a business that saved none", () => {
    expect(readScheduleSettings(null)).toMatchObject({ slotMinutes: 30, bufferMinutes: 0, backToBack: "on", durationMode: "exact", anchorMode: "clock" });
  });
});
