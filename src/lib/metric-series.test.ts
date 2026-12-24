import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dayTotals,
  cumulativeSeries,
  dailySeries,
  lastDayKeys,
  monthlySeries,
  monthToDate,
  periodFigures,
  thisWeekBars,
} from "@/lib/metric-series";
import { setFormatOverride } from "@/lib/formats";
import { addDays } from "@/shared/business-dates";

afterEach(() => {
  vi.useRealTimers();
  setFormatOverride(null);
});

const timeZone = "Europe/Athens";

describe("lastDayKeys", () => {
  it("ends on today, oldest first, across a month and a daylight-saving change", () => {
    expect(lastDayKeys(3, "2026-03-01")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
    // Europe changes its clocks on 29 March 2026: still one key a day.
    expect(lastDayKeys(3, "2026-03-30")).toEqual(["2026-03-28", "2026-03-29", "2026-03-30"]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("dailySeries", () => {
  const rows = [
    { date: "2026-11-29", amount: 10 },
    { date: "2026-11-29", amount: 5 },
    { date: "2026-11-27", amount: 3 },
    { date: "2026-10-01", amount: 99 }, // outside the window
    { date: "", amount: 7 }, // no date
    { date: "2026-11-28", amount: Number.NaN }, // not a number
  ];

  it("adds each row's value to its day and counts by default", () => {
    expect(dailySeries(rows, (row) => row.date, { timeZone, value: (row) => row.amount, days: 3, end: "2026-11-29" })).toEqual([3, 0, 15]);
    expect(dailySeries(rows, (row) => row.date, { timeZone, days: 3, end: "2026-11-29" })).toEqual([1, 1, 2]);
  });

  it("puts a moment on the business time zone's day, not the computer's", () => {
    // 11:30 UTC on 29 November is 00:30 on 30 November in Auckland.
    const at = [{ at: "2026-11-29T11:30:00Z" }];
    expect(dailySeries(at, (row) => row.at, { timeZone: "Pacific/Auckland", days: 2, end: "2026-11-30" })).toEqual([0, 1]);
    expect(dailySeries(at, (row) => row.at, { timeZone: "America/Los_Angeles", days: 2, end: "2026-11-30" })).toEqual([1, 0]);
  });

  it("looks ahead when today is moved forward (the week to come)", () => {
    const due = [{ date: "2026-12-01" }, { date: "2026-12-05" }];
    expect(dailySeries(due, (row) => row.date, { timeZone, days: 7, end: addDays("2026-11-29", 6) })).toEqual([0, 0, 1, 0, 0, 0, 1]);
  });
});

describe("periodFigures", () => {
  const series = Array.from({ length: 60 }, (_, index) => index + 1); // 1 … 60, today is 60

  it("sums the period and the same span before it", () => {
    expect(periodFigures(series, "today")).toMatchObject({ current: 60, previous: 59 });
    expect(periodFigures(series, "7d")).toMatchObject({ current: 54 + 55 + 56 + 57 + 58 + 59 + 60, previous: 47 + 48 + 49 + 50 + 51 + 52 + 53 });
    expect(periodFigures(series, "30d").current).toBe(((31 + 60) * 30) / 2);
    expect(periodFigures(series, "30d").previous).toBe(((1 + 30) * 30) / 2);
  });

  it("draws a week for today, and the period's own days otherwise", () => {
    expect(periodFigures(series, "today").window).toEqual([54, 55, 56, 57, 58, 59, 60]);
    expect(periodFigures(series, "30d").window).toHaveLength(30);
  });
});

describe("cumulativeSeries", () => {
  it("starts from what was there before the window and adds each day's", () => {
    const rows = [{ since: "2026-01-01" }, { since: "2026-11-28" }, { since: "2026-11-29" }, { since: "" }];
    expect(cumulativeSeries(rows, (row) => row.since, { timeZone, days: 3, end: "2026-11-29" })).toEqual([1, 2, 3]);
  });
});

describe("monthlySeries and monthToDate", () => {
  it("has a total for every month from the first to this one, empty months included", () => {
    const rows = [
      { date: "2026-09-15", amount: 10 },
      { date: "2026-11-02", amount: 5 },
      { date: "2026-11-20", amount: 1 },
    ];
    expect(monthlySeries(rows, (row) => row.date, { timeZone, value: (row) => row.amount, end: "2026-11-29" })).toEqual([10, 0, 6]);
    expect(monthlySeries([{ date: "2025-12-31" }], (row) => row.date, { timeZone, end: "2026-01-05" })).toEqual([1, 0]);
    expect(monthlySeries([], () => null, { timeZone })).toEqual([]);
  });

  it("keeps this month's days of a daily series", () => {
    expect(monthToDate([1, 2, 3, 4, 5], "2026-11-03")).toEqual([3, 4, 5]);
  });
});

describe("dayTotals", () => {
  it("adds each business day's rows, oldest first, and leaves empty days out", () => {
    const rows = [
      { at: "2026-03-02T23:30:00Z", amount: 5 }, // 3 March in Athens
      { at: "2026-03-01", amount: 2 },
      { at: "2026-03-03T08:00:00Z", amount: 1 },
      { at: null, amount: 9 },
    ];
    expect(dayTotals(rows, (row) => row.at, { timeZone: "Europe/Athens", value: (row) => row.amount })).toEqual([
      { day: "2026-03-01", total: 2 },
      { day: "2026-03-03", total: 6 },
    ]);
  });
});

describe("thisWeekBars", () => {
  it("draws the calendar week from the format locale's first weekday, counting what the service counts", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-07-24T09:00:00Z")); // Wednesday in Athens
    const appointments = [
      { scheduledStart: "2030-07-22T09:00", status: "scheduled" }, // Monday
      { scheduledStart: "2030-07-24T10:00", status: "confirmed" },
      { scheduledStart: "2030-07-24T11:00", status: "cancelled" },
      { scheduledStart: "2030-07-28T23:30", status: "scheduled" }, // late Sunday: still Sunday on a computer in another zone
    ] as const;
    setFormatOverride("el-GR"); // weeks from Monday
    expect(thisWeekBars(appointments, timeZone)).toEqual({ values: [1, 0, 1, 0, 0, 0, 1], current: 2 });
    setFormatOverride("en-US"); // weeks from Sunday
    expect(thisWeekBars(appointments, timeZone)).toEqual({ values: [0, 1, 0, 1, 0, 0, 0], current: 3 });
  });
});
