import { describe, expect, it } from "vitest";

import { DATE_PERIODS } from "./date-periods";

describe("DATE_PERIODS", () => {
  it("counts the last N days with today, N days in all", () => {
    expect(DATE_PERIODS["7d"].range("2026-12-12", 1)).toEqual({ from: "2026-12-06", to: "2026-12-12" });
    expect(DATE_PERIODS["30d"].range("2026-12-12", 1)).toEqual({ from: "2026-11-13", to: "2026-12-12" });
  });

  it("ends a year on its last day, this one or the last", () => {
    expect(DATE_PERIODS.year.range("2026-12-12")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(DATE_PERIODS.lastYear.range("2026-12-12")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });

  it("starts the week on the locale's first day", () => {
    // 2026-12-12 is a Saturday.
    expect(DATE_PERIODS.week.range("2026-12-12", 1)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(DATE_PERIODS.week.range("2026-12-12", 0)).toEqual({ from: "2026-12-06", to: "2026-12-12" });
  });
});
