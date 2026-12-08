import { describe, expect, it } from "vitest";

import {
  canMoveScheduleItem,
  isScheduleClosure,
  normalizeSlotMinutes,
  normalizeStaffWorkingHours,
  resolveAppointmentTopicForStaff,
  roundedDurationMinutes,
  staffClosureBlocks,
  weeklyWorkingMinutes,
} from "@/lib/appointment-scheduling";
import { staffClosureApplies } from "@/shared/schedule";

describe("appointment scheduling helpers", () => {
  it("normalizes slot intervals to ORARIO's five-minute policy", () => {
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

  it("keeps appointment and closure drag modes isolated", () => {
    expect(isScheduleClosure("closure")).toBe(true);
    expect(canMoveScheduleItem("internal", "appointment")).toBe(true);
    expect(canMoveScheduleItem("closure", "appointment")).toBe(false);
    expect(canMoveScheduleItem("closure", "closure")).toBe(true);
    expect(canMoveScheduleItem("internal", "closure")).toBe(false);
    expect(canMoveScheduleItem("closure", "locked")).toBe(false);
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

  it("matches multi-staff recurring closures only inside their date span", () => {
    const weekly = {
      id: "closure-1",
      staffIds: ["PER-1", "PER-2"],
      dateFrom: "2026-07-01",
      dateTo: "2026-07-31",
      allDay: true,
      start: "09:00",
      end: "17:00",
      recurrence: "weekly" as const,
      weekdays: [3],
    };
    expect(staffClosureApplies(weekly, "2026-07-15", "PER-2")).toBe(true);
    expect(staffClosureApplies(weekly, "2026-07-15", "PER-3")).toBe(false);
    expect(staffClosureApplies(weekly, "2026-08-05", "PER-2")).toBe(false);
  });

  it("keeps the schedule off a staff member's closure rule, all day or by hours", () => {
    const rule = {
      id: "r1",
      staffIds: ["PER-1"],
      dateFrom: "2030-07-01",
      dateTo: "2030-07-31",
      allDay: false,
      start: "09:00",
      end: "10:00",
      recurrence: "weekly" as const,
      weekdays: [1],
    };
    // Monday 22 July 2030: blocked 09:00-10:00 only, for PER-1 only.
    expect(staffClosureBlocks([rule], "PER-1", "2030-07-22", 9 * 60 + 30, 10 * 60 + 30)).toBe(true);
    expect(staffClosureBlocks([rule], "PER-1", "2030-07-22", 10 * 60, 11 * 60)).toBe(false);
    expect(staffClosureBlocks([rule], "PER-2", "2030-07-22", 9 * 60, 10 * 60)).toBe(false);
    expect(staffClosureBlocks([rule], "PER-1", "2030-07-23", 9 * 60, 10 * 60)).toBe(false);
    expect(staffClosureBlocks([{ ...rule, allDay: true }], "PER-1", "2030-07-22", 15 * 60, 16 * 60)).toBe(true);
  });
});
