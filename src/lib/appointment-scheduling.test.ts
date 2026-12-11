import { describe, expect, it } from "vitest";

import {
  normalizeSlotMinutes,
  normalizeStaffWorkingHours,
  resolveAppointmentTopicForStaff,
  roundedDurationMinutes,
  weeklyWorkingMinutes,
} from "@/lib/appointment-scheduling";

describe("appointment scheduling helpers", () => {
  it("normalizes slot intervals to the five-minute policy", () => {
    expect(normalizeSlotMinutes(17)).toBe(20);
    expect(normalizeSlotMinutes(1)).toBe(5);
    expect(normalizeSlotMinutes(999)).toBe(240);
  });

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

  it("resolves staff-specific topic duration and price without changing defaults", () => {
    const topic = { id: "PSV-1", durationMinutes: 30, price: 50 };
    expect(
      resolveAppointmentTopicForStaff(topic, {
        "PSV-1": { durationMinutes: 75, price: 85 },
      }),
    ).toEqual({ id: "PSV-1", durationMinutes: 75, price: 85 });
    expect(topic).toEqual({ id: "PSV-1", durationMinutes: 30, price: 50 });
  });
});
