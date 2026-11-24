import { describe, expect, it } from "vitest";

import { checkTaxId } from "@/shared/country-presets";

import presetFile from "../../data/country-presets.json";

const presets = presetFile.presets;

describe("Greek tax ID (ΑΦΜ)", () => {
  const afm = presets.GR.taxId;

  it("accepts fabricated, checksum-valid numbers, with or without the EL prefix", () => {
    expect(checkTaxId(afm, "123456783")).toBe(true);
    expect(checkTaxId(afm, "448756087")).toBe(true);
    expect(checkTaxId(afm, "EL 448 756 087")).toBe(true);
    expect(checkTaxId(afm, "el448756087")).toBe(true);
  });

  it("rejects mistyped numbers", () => {
    expect(checkTaxId(afm, "123456784")).toBe(false); // wrong check digit
    expect(checkTaxId(afm, "123456738")).toBe(false); // swapped digits
    expect(checkTaxId(afm, "12345678")).toBe(false); // digit missing
    expect(checkTaxId(afm, "1234567833")).toBe(false); // digit doubled
    expect(checkTaxId(afm, "12345678O")).toBe(false); // letter O for zero
  });
});
