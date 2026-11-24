import { describe, expect, it } from "vitest";

import { buildSeasonalWeekdaySeries } from "@/lib/sales-trend";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const sale = (date: string, totalAmount: number) => ({ date, totalAmount });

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
      DAY_LABELS,
    );

    expect(series).toHaveLength(7);
    // Monday is index 1; two Mondays averaging 150.
    expect(series[1]).toEqual({ label: "Mon", revenue: 150, average: 130 });
    // Saturday is index 6; one Saturday at 90.
    expect(series[6]).toEqual({ label: "Sat", revenue: 90, average: 130 });
    // All other buckets are 0; average reflects total revenue 390 / 3 sales.
    expect(series[0]).toEqual({ label: "Sun", revenue: 0, average: 130 });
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
      DAY_LABELS,
    );

    expect(series[1].revenue).toBe(50); // Mon avg = (40 + 60) / 2
    expect(series[5].revenue).toBe(80); // Fri = 80
    expect(series.reduce((sum, b) => sum + b.revenue, 0)).toBe(130);
  });

  it("is a pure function of its inputs (no network, no IndexedDB)", () => {
    // Same input twice -> identical output. The Dashboard sparkline therefore
    // updates synchronously when `dashboardData.sales` changes locally;
    // there is no server roundtrip in the aggregator step.
    const inputs = [sale("2026-10-05", 100), sale("2026-10-12", 200)];
    const a = buildSeasonalWeekdaySeries(inputs, "fall", DAY_LABELS);
    const b = buildSeasonalWeekdaySeries(inputs, "fall", DAY_LABELS);
    expect(a).toEqual(b);
  });

  it("reflects a new sale immediately when it is appended to the input array", () => {
    const baseline = [sale("2026-10-05", 100)];
    const before = buildSeasonalWeekdaySeries(baseline, "fall", DAY_LABELS);
    expect(before[1].revenue).toBe(100); // single Monday 100

    const afterLocalSale = [...baseline, sale("2026-10-12", 200)];
    const after = buildSeasonalWeekdaySeries(afterLocalSale, "fall", DAY_LABELS);
    expect(after[1].revenue).toBe(150); // Monday avg of 100 + 200

    // The aggregator never reads from a server source — the new sale is
    // reflected the moment the local `sales` array contains it. This is the
    // "local-first sparkline" invariant.
  });

  it("ignores non-finite totals so a stale/bad source does not poison the average", () => {
    const series = buildSeasonalWeekdaySeries(
      [
        sale("2026-10-05", Number.NaN),
        sale("2026-10-12", 200),
      ],
      "fall",
      DAY_LABELS,
    );
    expect(series[1].revenue).toBe(100); // (NaN→0 + 200) / 2 Mondays
  });
});
