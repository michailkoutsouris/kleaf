import { describe, expect, it } from "vitest";

import { currencyDecimals } from "./currency";
import { roundMoney } from "./rounding";

describe("a currency's decimals", () => {
  it.each([
    ["EUR", 2],
    ["BYN", 2],
    ["MKD", 2],
    ["HUF", 2],
    ["COP", 2],
    ["JPY", 0],
    ["UGX", 0],
    ["KWD", 3],
    [null, 2],
  ])("are ISO 4217's: %s has %i", (code, decimals) => {
    expect(currencyDecimals(code)).toBe(decimals);
  });

  it("round an amount without losing the cents people keep", () => {
    expect(roundMoney(1234.565, "BYN")).toBe(1234.57);
    expect(roundMoney(99.5, "MKD")).toBe(99.5);
    expect(roundMoney(99.5, "UGX")).toBe(100);
  });
});
