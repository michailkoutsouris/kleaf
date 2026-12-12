import { describe, expect, it } from "vitest";

import {
  normalizeStaffWorkingHours,
  roundedDurationMinutes,
  weeklyWorkingMinutes,
} from "./appointment-scheduling";

describe("appointment scheduling helpers", () => {
  it("subtracts configured breaks from weekly staff capacity", () => {
    const hours = normalizeStaffWorkingHours({
      "1": {
        enabled: true,
        start: "09:00",
        end: "17:00",
        breakStart: "13:00",
        breakEnd: "13:30",
      },
    });
    expect(weeklyWorkingMinutes(hours)).toBe(39.5 * 60);
  });

  it("supports exact and rounded service durations", () => {
    expect(roundedDurationMinutes(50, 15, "exact")).toBe(50);
    expect(roundedDurationMinutes(50, 15, "round")).toBe(60);
  });
});
