import { describe, expect, it } from "vitest";

import { isLowMargin, profitMargin } from "./margin";

describe("profitMargin", () => {
  it("is a percent of the price, not of the cost", () => {
    expect(profitMargin(100, 75)).toBe(25);
    expect(profitMargin(100, 125)).toBe(-25);
    expect(profitMargin(0, 10)).toBeNull();
    expect(profitMargin(10, 0)).toBeNull();
  });

  it("reads under 20% as low, a loss not", () => {
    expect([25, 19.9, 0, -5, null].map(isLowMargin)).toEqual([false, true, true, false, false]);
  });
});
