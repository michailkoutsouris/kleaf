// The one phone rule every record with a phone uses.
import { describe, expect, it } from "vitest";

import { toOptionalPhone } from "../../src/lib/normalize";

describe("toOptionalPhone", () => {
  it("stores a number that parses as E.164, keeps one that does not, and never guesses a country", () => {
    expect(toOptionalPhone("  ", {})).toBeUndefined();
    expect(toOptionalPhone("+30", {})).toBeUndefined();
    expect(toOptionalPhone("6900000000", { country: "GRC" })).toBe("+306900000000");
    expect(toOptionalPhone("+30 690 000 0000", {})).toBe("+306900000000");
    expect(toOptionalPhone("6900000000", {})).toBe("6900000000");
    expect(toOptionalPhone("12345", { country: "GRC" })).toBe("12345");
  });

  it("reads a number typed without its code in the business country, unless the record names its own", () => {
    expect(toOptionalPhone("030 12345678", { businessCountry: "DE" })).toBe("+493012345678");
    expect(toOptionalPhone("+49", { businessCountry: "DE" })).toBeUndefined();
    expect(toOptionalPhone("6900000000", { country: "GRC", businessCountry: "DE" })).toBe("+306900000000");
    expect(toOptionalPhone("6900000000", { businessCountry: "OTHER" })).toBe("6900000000");
  });
});
