import { describe, expect, it } from "vitest";

import { spreadDiscount } from "./tax-engine";

describe("a discount on a whole document", () => {
  it("is spread over the lines in proportion to them, the largest taking the rounding remainder", () => {
    expect(spreadDiscount([100, 50, 50], 10)).toEqual([5, 2.5, 2.5]);
    expect(spreadDiscount([10, 10, 10], 10)).toEqual([3.34, 3.33, 3.33]);
  });

  it("never takes more than the lines hold, and gives a line of nothing no share", () => {
    expect(spreadDiscount([30, 0], 50)).toEqual([30, 0]);
    expect(spreadDiscount([30, 20], 0)).toEqual([0, 0]);
    expect(spreadDiscount([], 10)).toEqual([]);
  });
});
