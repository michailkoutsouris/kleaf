import { describe, expect, it } from "vitest";

import {
  formatPhoneDisplayValue,
  getPhoneCallingCode,
  isPhonePrefixOnly,
  normalizePhoneSearchToken,
  normalizePhoneToE164,
  resolveDefaultPhoneCountryAlpha2,
  resolvePhoneInput,
} from "./phone";

describe("phone helpers", () => {
  it("normalizes complete phone numbers to E.164", () => {
    expect(
      normalizePhoneToE164("6971234567", {
        country: "GRC",
      }),
    ).toBe("+306971234567");
  });

  it("converts 00 prefixes to international E.164 values", () => {
    expect(normalizePhoneToE164("004915112345678")).toBe("+4915112345678");
  });

  it("resolves the default region from country context or calling code", () => {
    expect(resolveDefaultPhoneCountryAlpha2({ country: "Ελλάδα" })).toBe("GR");
    expect(resolveDefaultPhoneCountryAlpha2({ countryCode: "+49" })).toBe("DE");
  });

  it("reads a local number in the business country, never in a guessed one", () => {
    expect(normalizePhoneToE164("030 12345678", { businessCountry: "DE" })).toBe("+493012345678");
    expect(normalizePhoneToE164("06 12 34 56 78", { businessCountry: "FRA" })).toBe("+33612345678");
    expect(normalizePhoneToE164("6971234567", { country: "GRC", businessCountry: "DE" })).toBe("+306971234567");
    expect(resolveDefaultPhoneCountryAlpha2({})).toBeUndefined();
    expect(normalizePhoneToE164("6971234567")).toBeUndefined();
    expect(isPhonePrefixOnly("30")).toBe(false);
  });

  it("treats bare calling-code prefixes as empty", () => {
    expect(isPhonePrefixOnly("+30", { country: "GRC" })).toBe(true);
    expect(
      normalizePhoneToE164("+30", {
        country: "GRC",
      }),
    ).toBeUndefined();
  });

  it("formats stored E.164 values for UI display and search", () => {
    expect(formatPhoneDisplayValue("+306971234567")).toBe("+30 697 123 4567");
    expect(normalizePhoneSearchToken("+30 697 123 4567")).toBe("306971234567");
    expect(getPhoneCallingCode("GR")).toBe("+30");
  });

  it("reports unresolved values when a number cannot be parsed safely", () => {
    expect(resolvePhoneInput("123", { country: "GRC" })).toEqual({
      status: "unresolved",
      rawInput: "123",
      normalizedInput: "123",
      defaultCountryAlpha2: "GR",
      alpha2: "GR",
    });
  });
});
