import { describe, expect, it } from "vitest";

import {
  computeLineTaxes,
  lineAmount,
  lineTaxesRate,
  percentLineAmount,
  printedTaxes,
  spreadDiscount,
  TAX_KINDS,
  taxGroupRate,
  type TaxSettings,
} from "./tax-engine";
import { moneyStep, roundMoney } from "./rounding";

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

describe("lineAmount", () => {
  it("is quantity × price less the discount, in money, never below zero", () => {
    expect(lineAmount(0.5, 3.333, 0)).toBe(1.67);
    expect(lineAmount(2, 10, 5)).toBe(15);
    expect(lineAmount(1, 10, 25)).toBe(0);
  });

  it("takes a percent discount for a purchase order's line", () => {
    expect(percentLineAmount(3, 9.99, 10)).toBe(26.97);
    expect(percentLineAmount(3, 9.99)).toBe(29.97);
  });
});

describe("taxGroupRate and lineTaxesRate", () => {
  const settings: TaxSettings = {
    taxCodes: [
      { id: "gst", label: { en: "GST" }, rate: 5, kind: "standard", note: {}, applyOnTop: false },
      { id: "qst", label: { en: "QST" }, rate: 9.975, kind: "standard", note: {}, applyOnTop: true },
      { id: "exempt", label: { en: "Exempt" }, rate: 24, kind: "exempt", note: { en: "Exempt" }, applyOnTop: false },
    ],
    taxGroups: [
      { id: "qc", label: { en: "QC" }, codes: ["gst", "qst"] },
      { id: "ex", label: { en: "Exempt" }, codes: ["exempt"] },
    ],
    defaultTaxGroup: "qc",
  };

  it("derives the effective rate from the tax group, compounding applyOnTop and zeroing exempt codes", () => {
    expect(taxGroupRate(settings)).toBe(15.47);
    expect(taxGroupRate(settings, "qc")).toBe(15.47);
    expect(taxGroupRate(settings, "ex")).toBe(0);
    expect(taxGroupRate({})).toBe(0);
    expect(
      lineTaxesRate([
        { code: "gst", label: { en: "GST" }, rate: 5, kind: "standard", note: {}, applyOnTop: false, amount: 5 },
        { code: "qst", label: { en: "QST" }, rate: 9.975, kind: "standard", note: {}, applyOnTop: true, amount: 10.47 },
      ]),
    ).toBe(15.47);
  });

  it("rounds taxes, line amounts, discounts and steps to the currency's own decimals", () => {
    const vat10: TaxSettings = {
      taxCodes: [{ id: "vat", label: { en: "VAT" }, rate: 10, kind: "standard", note: {}, applyOnTop: false }],
      taxGroups: [{ id: "std", label: { en: "Standard" }, codes: ["vat"] }],
      defaultTaxGroup: "std",
    };
    // 0-decimal currency (JPY): tax and totals stay whole yen, so lines add up to the printed total.
    expect(roundMoney(100.5, "JPY")).toBe(101);
    expect(moneyStep("JPY")).toBe(1);
    expect(lineAmount(1, 333.4, 0, "JPY")).toBe(333);
    expect(computeLineTaxes(vat10, { amount: 105, pricesIncludeTax: false, taxGroupId: "std", currency: "JPY" })).toMatchObject({
      net: 105,
      tax: 11,
      gross: 116,
    });
    expect(spreadDiscount([10, 10, 10], 10, "JPY")).toEqual([4, 3, 3]);

    // 3-decimal currency (KWD): keeps its third decimal digit.
    expect(roundMoney(1.2345, "KWD")).toBe(1.235);
    expect(moneyStep("KWD")).toBe(0.001);
    expect(lineAmount(1, 1.235, 0, "KWD")).toBe(1.235);
    expect(computeLineTaxes(vat10, { amount: 1.235, pricesIncludeTax: false, taxGroupId: "std", currency: "KWD" })).toMatchObject({
      net: 1.235,
      tax: 0.124,
      gross: 1.359,
    });
  });

  it("uses TAX_KINDS traits for zero-rate charging and printed notes", () => {
    const zeroAndStandard: TaxSettings = {
      taxCodes: [
        { id: "zero", label: { en: "Zero" }, rate: 20, kind: "zero", note: { en: "Ignored note" }, applyOnTop: false },
        { id: "std", label: { en: "VAT" }, rate: 20, kind: "standard", note: { en: "Ignored standard note" }, applyOnTop: false },
        { id: "rc", label: { en: "Reverse charge" }, rate: 20, kind: "reverse-charge", note: { en: "Customer accounts for VAT" }, applyOnTop: false },
      ],
      taxGroups: [
        { id: "z", label: { en: "Zero" }, codes: ["zero"] },
        { id: "rc", label: { en: "RC" }, codes: ["rc"] },
      ],
    };
    expect(TAX_KINDS.entries.zero).toMatchObject({ chargesTax: false, printsNote: false, untaxedColumn: true });
    expect(TAX_KINDS.entries.exempt).toMatchObject({ chargesTax: false, printsNote: true, untaxedColumn: true });
    expect(TAX_KINDS.entries.standard).toMatchObject({ chargesTax: true, printsNote: false, untaxedColumn: false });
    expect(taxGroupRate(zeroAndStandard, "z")).toBe(0);
    expect(taxGroupRate(zeroAndStandard, "rc")).toBe(0);
    expect(
      printedTaxes(
        [
          { code: "std", label: { en: "VAT" }, rate: 20, kind: "standard", note: { en: "Ignored" }, applyOnTop: false, amount: 20 },
          { code: "zero", label: { en: "Zero" }, rate: 0, kind: "zero", note: { en: "Ignored" }, applyOnTop: false, amount: 0 },
          { code: "rc", label: { en: "RC" }, rate: 0, kind: "reverse-charge", note: { en: "Customer accounts" }, applyOnTop: false, amount: 0 },
        ],
        "en",
      ).notes,
    ).toEqual(["Customer accounts"]);
  });
});
