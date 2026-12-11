import { afterEach, describe, expect, it, vi } from "vitest";

import { startsInDateRange } from "@/components/appointments/appointment-ui";

describe("the appointments table's date-range filter", () => {
  afterEach(() => vi.useRealTimers());

  it("counts today, the next 7 days and the next 30 in business days", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 02:30 on 1 April in Athens, still 31 March in UTC.
    vi.setSystemTime(new Date("2026-03-31T23:30:00Z"));
    const inRange = (range: string | undefined, start: string) => startsInDateRange(range, start, "Europe/Athens");

    expect(inRange(undefined, "2025-01-01T09:00:00Z")).toBe(true);
    expect(inRange("today", "2026-04-01T06:00:00Z")).toBe(true);
    expect(inRange("today", "2026-03-31T20:00:00Z")).toBe(false);
    expect(inRange("today", "2026-04-02T06:00:00Z")).toBe(false);
    expect(inRange("week", "2026-04-07T06:00:00Z")).toBe(true);
    expect(inRange("week", "2026-04-08T06:00:00Z")).toBe(false);
    expect(inRange("month", "2026-04-30T06:00:00Z")).toBe(true);
    expect(inRange("month", "2026-05-01T06:00:00Z")).toBe(false);
  });
});
