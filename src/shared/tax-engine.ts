// The tax engine: one module that the local service and the window both use,
// so a line's taxes come out the same on screen and in the business file.
//
// Tax codes and groups are business-file settings (seeded from the country
// preset). A line's group is the first of: the line's own, the customer's, the
// catalog item's, the business default. Codes apply in the group's order; a
// code flagged applyOnTop is computed on the net plus the taxes before it.
// Exempt and reverse-charge codes put zero tax on the line and keep their note.
//
// Rounding: each code's tax is rounded to the currency's decimals (half away
// from zero) on each line, the line's tax is the sum of those, and a
// document's totals are the sums of its rounded lines. A tax-included price
// stays the line's gross: its tax is backed out and the net is the gross minus
// that tax.
import { roundMoney, roundTo, type MoneyPrecision } from "./rounding";
import { defineEnum, type EnumEntry, type EnumValue } from "./vocabulary";

export interface TaxKindEntry extends EnumEntry {
  /** Whether this kind puts tax on a line; false kinds charge 0% regardless of stored rate. */
  chargesTax: boolean;
  /** Whether this kind carries a legal note printed on documents and required on country presets. */
  printsNote: boolean;
  /** Whether the accountant export names the kind on the column so untaxed codes read apart. */
  untaxedColumn: boolean;
}

/** A tax code's kind; its label is a translation key for t(), and its traits drive tax calculation, documents, presets and the editor. */
export const TAX_KINDS = defineEnum({
  standard: { label: "Standard", chargesTax: true, printsNote: false, untaxedColumn: false },
  reduced: { label: "Reduced", chargesTax: true, printsNote: false, untaxedColumn: false },
  zero: { label: "Zero-rated", chargesTax: false, printsNote: false, untaxedColumn: true },
  exempt: { label: "Exempt", chargesTax: false, printsNote: true, untaxedColumn: true },
  "reverse-charge": { label: "Reverse charge", chargesTax: false, printsNote: true, untaxedColumn: true },
} satisfies Record<string, TaxKindEntry>);
export type TaxKind = EnumValue<typeof TAX_KINDS>;
/** Text keyed by language code, as the country presets carry it. */
export type Wording = Record<string, string>;
export type TaxCode = { id: string; label: Wording; rate: number; kind: TaxKind; note: Wording; applyOnTop: boolean };
export type TaxGroup = { id: string; label: Wording; codes: string[] };
export type TaxSettings = {
  taxCodes?: TaxCode[] | null;
  taxGroups?: TaxGroup[] | null;
  defaultTaxGroup?: string | null;
};

/** What one tax code put on a line: the code as it was then, and its rounded amount. */
export type LineTax = {
  code: string;
  label: Wording;
  rate: number;
  kind: TaxKind;
  note: Wording;
  applyOnTop: boolean;
  amount: number;
};
export type LineTaxes = { taxGroupId: string | null; net: number; tax: number; gross: number; taxes: LineTax[] };

/** The line's tax group: the first one given (line, customer, item), else the business default. */
export function lineTaxGroupId(settings: TaxSettings, ...overrides: Array<string | null | undefined>): string | null {
  return overrides.find((id) => typeof id === "string" && id !== "") ?? settings.defaultTaxGroup ?? null;
}

export const findTaxGroup = (settings: TaxSettings, id: string | null | undefined) =>
  (settings.taxGroups ?? []).find((group) => group.id === id) ?? null;

/** Kinds that do not charge tax put 0 on the line, whatever rate they hold. */
const taxRate = (code: Pick<TaxCode, "rate" | "kind">) => (TAX_KINDS.entries[code.kind].chargesTax ? code.rate / 100 : 0);

/** Effective combined rate as a fraction (e.g. 0.24) of an ordered list of tax codes, with applyOnTop compounding. */
const effectiveFraction = (codes: readonly Pick<TaxCode, "rate" | "kind" | "applyOnTop">[]): number => {
  let total = 0;
  for (const code of codes) {
    const r = taxRate(code);
    total += r * (1 + (code.applyOnTop ? total : 0));
  }
  return total;
};

/**
 * The taxes on one line of `amount` (quantity × price − discount) under the
 * group `taxGroupId`. With `pricesIncludeTax` the amount is the gross and the
 * tax is backed out of it; otherwise it is the net and the tax is added.
 * An unknown or empty group puts no tax on the line.
 */
export function computeLineTaxes(
  settings: TaxSettings,
  { amount, pricesIncludeTax, taxGroupId, currency }: { amount: number; pricesIncludeTax: boolean; taxGroupId: string | null; currency?: MoneyPrecision },
): LineTaxes {
  const byId = new Map((settings.taxCodes ?? []).map((code) => [code.id, code]));
  const group = findTaxGroup(settings, taxGroupId);
  const codes = (group?.codes ?? []).flatMap((id) => byId.get(id) ?? []);
  const snapshot = (code: TaxCode, value: number): LineTax => ({
    code: code.id,
    label: code.label,
    rate: code.rate,
    kind: code.kind,
    note: code.note,
    applyOnTop: code.applyOnTop,
    amount: roundMoney(value, currency),
  });

  let taxes: LineTax[];
  if (pricesIncludeTax) {
    // Each code's share of the net, compounding over the codes before it.
    const shares: number[] = [];
    for (const code of codes) {
      shares.push(taxRate(code) * (1 + (code.applyOnTop ? shares.reduce((sum, share) => sum + share, 0) : 0)));
    }
    const net = amount / (1 + shares.reduce((sum, share) => sum + share, 0));
    taxes = codes.map((code, i) => snapshot(code, net * shares[i]));
  } else {
    taxes = [];
    for (const code of codes) {
      const earlier = code.applyOnTop ? taxes.reduce((sum, tax) => sum + tax.amount, 0) : 0;
      taxes.push(snapshot(code, (amount + earlier) * taxRate(code)));
    }
  }
  const tax = roundMoney(taxes.reduce((sum, entry) => sum + entry.amount, 0), currency);
  const gross = pricesIncludeTax ? roundMoney(amount, currency) : roundMoney(amount + tax, currency);
  return { taxGroupId: group?.id ?? null, net: roundMoney(gross - tax, currency), tax, gross, taxes };
}

/** A tax group's effective rate in percent (or the business default group when none is given); 0 with no tax setup. */
export function taxGroupRate(settings: TaxSettings, taxGroupId?: string | null): number {
  const byId = new Map((settings.taxCodes ?? []).map((code) => [code.id, code]));
  const group = findTaxGroup(settings, lineTaxGroupId(settings, taxGroupId));
  const codes = (group?.codes ?? []).flatMap((id) => byId.get(id) ?? []);
  return roundTo(effectiveFraction(codes) * 100, 2);
}

/** The effective percentage rate of a document line's snapshotted taxes, matching taxGroupRate. */
export const lineTaxesRate = (taxes: readonly LineTax[] | null | undefined): number =>
  roundTo(effectiveFraction(taxes ?? []) * 100, 2);

/** A document line's amount before tax: quantity × unit price less its discount, in money, never below zero. */
export const lineAmount = (quantity: number, unitPrice: number, discountAmount = 0, currency?: MoneyPrecision): number =>
  Math.max(0, roundMoney(quantity * unitPrice - discountAmount, currency));

/** A line whose discount is a percent of it (a purchase order's), as lineAmount. */
export const percentLineAmount = (quantity: number, unitPrice: number, discountPercent = 0, currency?: MoneyPrecision): number =>
  Math.max(0, roundMoney(quantity * unitPrice * (1 - discountPercent / 100), currency));

/**
 * A discount on a whole document (a repair order's own), spread over its
 * lines' amounts in proportion to them, so each line is taxed on what is left
 * of it as a discount on the line itself is: tax is never charged on money the
 * customer doesn't pay. Returns each line's share, in the lines' price basis;
 * the largest line takes the rounding remainder.
 */
export function spreadDiscount(amounts: number[], discount: number, currency?: MoneyPrecision): number[] {
  const base = amounts.map((amount) => Math.max(0, amount));
  const total = roundMoney(base.reduce((sum, amount) => sum + amount, 0), currency);
  const off = Math.min(Math.max(0, roundMoney(discount, currency)), total);
  if (!off) return base.map(() => 0);
  const shares = base.map((amount) => roundMoney((off * amount) / total, currency));
  const largest = base.indexOf(Math.max(...base));
  shares[largest] = roundMoney(shares[largest]! + off - shares.reduce((sum, share) => sum + share, 0), currency);
  return shares;
}

/** The language `pickWording` shows: `language`, else English, else the first one with text. */
export const wordingLanguage = (wording: Wording | null | undefined, language: string) =>
  [language, "en", ...Object.keys(wording ?? {})].find((key) => wording?.[key]) ?? language;

/** Wording in `language`, else English, else the first language it has. */
export const pickWording = (wording: Wording | null | undefined, language: string) =>
  wording?.[wordingLanguage(wording, language)] ?? "";

/**
 * A line's taxes as a document prints them, in `language`: each code's label
 * with its rate (added when the label lacks it), and the notes of its exempt
 * and reverse-charge codes.
 */
export function printedTaxes(taxes: LineTax[] | null | undefined, language: string): { label: string; notes: string[] } {
  const label = (taxes ?? [])
    .map((tax) => {
      const name = pickWording(tax.label, language);
      return name.includes(`${tax.rate}%`) ? name : `${name} ${tax.rate}%`.trim();
    })
    .join(" + ");
  const notes = (taxes ?? [])
    .filter((tax) => TAX_KINDS.entries[tax.kind].printsNote)
    .map((tax) => pickWording(tax.note, language))
    .filter(Boolean);
  return { label, notes };
}
