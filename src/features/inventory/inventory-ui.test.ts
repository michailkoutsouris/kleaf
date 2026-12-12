import { describe, expect, it } from "vitest";

import { stockLevel } from "./inventory-ui";

describe("stockLevel", () => {
  it("puts every item in exactly one level, empty before low", () => {
    expect(stockLevel({ currentStock: 0, lowStock: true })).toBe("out");
    expect(stockLevel({ currentStock: -2, lowStock: false })).toBe("out");
    expect(stockLevel({ currentStock: 3, lowStock: true })).toBe("low");
    expect(stockLevel({ currentStock: 3, lowStock: false })).toBe("in");
  });
});
