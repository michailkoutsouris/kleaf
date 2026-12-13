import { describe, expect, it } from "vitest";

import { roundedDurationMinutes } from "./appointment-scheduling";

describe("appointment scheduling helpers", () => {
  it("supports exact and rounded service durations", () => {
    expect(roundedDurationMinutes(50, 15, "exact")).toBe(50);
    expect(roundedDurationMinutes(50, 15, "round")).toBe(60);
  });
});
