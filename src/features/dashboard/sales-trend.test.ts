import { describe, expect, it } from "vitest";

import { buildSeasonalWeekdaySeries } from "./sales-trend";

// ISO weekdays from Monday, labelled plainly so the test reads in any locale.
const WEEK = [1, 2, 3, 4, 5, 6, 7];
const NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const name = (isoDay: number) => NAMES[isoDay];

const sale = (date: string, totalSales: number) => ({ date, totalSales });

describe("buildSeasonalWeekdaySeries (Dashboard sparkline aggregator)", () => {
  it("aggregates sales into weekday buckets for the requested season only", () => {
    // Fall = [9, 10, 11]. 2026-10-05 is Mon, 2026-10-12 is Mon, 2026-09-05 is Sat.
    // 2026-07-05 is Sun and is OUTSIDE fall — must be excluded.
    const series = buildSeasonalWeekdaySeries(
      [
        sale("2026-10-05", 100),
        sale("2026-10-12", 200),
        sale("2026-09-05", 90),
        sale("2026-07-05", 999),
      ],
      "fall",
      WEEK,
      name,
    );

    expect(series).toHaveLength(7);
    // Monday first; two Mondays averaging 150.
    expect(series[0]).toEqual({ label: "Mon", revenue: 150, average: 130 });
    // One Saturday at 90.
    expect(series[5]).toEqual({ label: "Sat", revenue: 90, average: 130 });
    // All other buckets are 0; average reflects total revenue 390 / 3 sales.
    expect(series[6]).toEqual({ label: "Sun", revenue: 0, average: 130 });
  });

  it("treats winter as a December-through-February span (wraps year boundary)", () => {
    const series = buildSeasonalWeekdaySeries(
      [
        sale("2026-12-25", 80), // Friday 2026
        sale("2027-01-04", 40), // Monday 2027
        sale("2027-02-01", 60), // Monday 2027
        sale("2026-05-01", 100), // Outside winter
      ],
      "winter",
      WEEK,
      name,
    );

    expect(series[0].revenue).toBe(50); // Mon avg = (40 + 60) / 2
    expect(series[4].revenue).toBe(80); // Fri = 80
    expect(series.reduce((sum, b) => sum + b.revenue, 0)).toBe(130);
  });

  it("ignores non-finite totals so a stale/bad source does not poison the average", () => {
    const series = buildSeasonalWeekdaySeries(
      [
        sale("2026-10-05", Number.NaN),
        sale("2026-10-12", 200),
      ],
      "fall",
      WEEK,
      name,
    );
    expect(series[0].revenue).toBe(100); // (NaN→0 + 200) / 2 Mondays
  });

  it("follows the week's order it is given, starting on Sunday too", () => {
    const series = buildSeasonalWeekdaySeries([sale("2026-10-04", 70)], "fall", [7, 1, 2, 3, 4, 5, 6], name);
    expect(series[0]).toEqual({ label: "Sun", revenue: 70, average: 70 });
  });
});
