import { describe, expect, it } from "vitest";

import { RECURRENCE_LIMITS, expandRecurrence, recurrenceOccursOn } from "./recurrence";

describe("expandRecurrence", () => {
  it("runs an endless rule up to the date asked for, past the 500th occurrence", () => {
    const daily = expandRecurrence({ frequency: "daily", interval: 1 }, "2025-01-01", { through: "2026-12-31" });
    expect(daily).toHaveLength(730);
    expect(daily.at(-1)).toBe("2026-12-31");

    const weekdays = expandRecurrence({ frequency: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] }, "2024-01-01", { through: "2026-12-31" });
    expect(weekdays.length).toBeGreaterThan(500);
    expect(weekdays.at(-1)).toBe("2026-12-31"); // a Thursday
    expect(recurrenceOccursOn({ frequency: "daily", interval: 1 }, "2020-01-01", "2026-12-24")).toBe(true);
  });

  it("stops at the rule's own end, and at the general limit when nothing else stops it", () => {
    expect(expandRecurrence({ frequency: "daily", interval: 1, count: 3 }, "2026-01-01", { through: "2026-12-31" })).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(expandRecurrence({ frequency: "daily", interval: 1, until: "2026-01-02" }, "2026-01-01", { through: "2026-12-31" })).toEqual(["2026-01-01", "2026-01-02"]);
    expect(expandRecurrence({ frequency: "daily", interval: 1 }, "2026-01-01")).toHaveLength(RECURRENCE_LIMITS.count.max);
  });
});
