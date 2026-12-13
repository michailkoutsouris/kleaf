// Country presets are data (data/country-presets.json). This module only reads
// that shape: it holds no country-specific rules.
import * as z from "zod";

import presetFile from "../../data/country-presets.json";
import { DATE_RE, dateInTimeZone } from "./business-dates";

import { DOCUMENT_KINDS, type BusinessDocumentKind, type DocumentValidity } from "./business-documents";
import { normalizeCurrencyCode } from "./currency";
import { FALLBACK_LANGUAGE, isLanguage, type Language } from "./i18n-core";
import { TAX_WORDING_MAX } from "./field-limits";
import { PERCENT } from "./rounding";
import { TAX_KINDS } from "./tax-engine";

const compiles = (pattern: string) => {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
};

// The parts a preset and the settings it seeds share, with the bounds an edit of those settings keeps to.
/** Wording keyed by language code, each text at most `max` long. */
const wordingOf = (max: number) => z.record(z.string().max(16), z.string().max(max));
const text = wordingOf(2_000);
const taxCodeId = z.string().min(1).max(64);
const percent = z.number().finite().min(PERCENT.min).max(PERCENT.max);
/** One tax code as the settings keep it (settings.saveTaxCode takes one). */
export const taxCodeSettings = z.object({
  id: taxCodeId,
  label: wordingOf(TAX_WORDING_MAX.name),
  rate: percent,
  kind: z.enum(TAX_KINDS.values),
  note: wordingOf(TAX_WORDING_MAX.note),
  applyOnTop: z.boolean(),
});
/** One tax group as the settings keep it. */
export const taxGroupSettings = z.object({ id: taxCodeId, label: wordingOf(TAX_WORDING_MAX.name), codes: z.array(taxCodeId).max(20) });
const checksum = z.object({
  algorithm: z.literal("weighted-mod"),
  weights: z.array(z.number().int()).min(1).max(30),
  modulus: z.number().int().min(2),
});
const taxIdRule = z.object({
  label: text,
  prefix: z.string().max(8),
  format: z.string().max(500).refine(compiles, "must be a regular expression"),
  checksum: checksum.nullable(),
});
const documentTitle = z.string().min(1).max(200);
const titles = z.object(
  Object.fromEntries(DOCUMENT_KINDS.map((kind) => [kind, documentTitle])) as Record<BusinessDocumentKind, typeof documentTitle>,
);
const documentTitles = z.record(z.string().max(16), titles);
const labelled = z.object({ label: text });
const businessRegistry = z.object({ number: labelled, office: labelled });

const isoDate = z.string().regex(DATE_RE, "must be a YYYY-MM-DD date");
const sources = z
  .array(z.object({ title: z.string().min(1), url: z.string().url(), accessed: isoDate, note: z.string().optional() }))
  .min(1, "needs at least one source");

/** A preset's groups: one per tax code (same id and label), then the real groups the file lists. */
function withCodeGroups<P extends { taxCodes: Array<{ id: string; label: Record<string, string> }>; taxGroups: Array<{ id: string; label: Record<string, string>; codes: string[] }> }>(preset: P): P {
  return { ...preset, taxGroups: [...preset.taxCodes.map(({ id, label }) => ({ id, label, codes: [id] })), ...preset.taxGroups] };
}

const presetSchema = z.object({
  name: z.string().min(1),
  sourceDate: isoDate,
  currency: z.string().nullable(),
  pricesIncludeTax: z.boolean(),
  locale: z.object({
    languages: z.array(z.string().min(2)).min(1),
    locale: z.string().min(2),
    timeZone: z.string().nullable(),
  }),
  taxCodes: z.array(
    taxCodeSettings.extend({ rate: percent.refine((value) => Number(value.toFixed(4)) === value, "must have at most 4 decimals") }),
  ),
  // Only the real groups (several codes, or none): every code is also its own group (withCodeGroups).
  taxGroups: z.array(taxGroupSettings).default([]),
  defaultTaxGroup: z.string(),
  taxSources: sources,
  taxId: taxIdRule.extend({ sources }).nullable(),
  documentValidity: z.object({
    requiresCertifiedChannel: z.boolean().nullable(),
    notice: z.object({ text }).nullable(),
    note: z.string(),
    sources,
  }),
  documentTitles,
  /** The business registry the business profile asks for (GR: the GEMI number and office); left out where there is none to ask for. */
  businessRegistry: businessRegistry.optional(),
  modules: z.object({
    touristTax: labelled,
    vehicleCheckInLog: z.object({ autoEntries: z.boolean() }),
  }),
}).transform(withCodeGroups);

/**
 * The settings a country preset seeds into a new business file, as
 * getSettings returns them; settings.updateCountrySettings takes any of them
 * but the country.
 */
export const countrySettingsSchema = z.object({
  country: z.string(),
  pricesIncludeTax: z.boolean(),
  taxCodes: z.array(taxCodeSettings).max(200),
  taxGroups: z.array(taxGroupSettings).max(200),
  defaultTaxGroup: taxCodeId,
  /** Null where the preset has no tax-ID rule (Other). */
  taxId: taxIdRule.nullable(),
  documentValidity: z
    .object({
      requiresCertifiedChannel: z.boolean().nullable(),
      notice: z.object({ text, on: z.boolean() }).nullable(),
    })
    // Documents carry the notice unless self-issued ones are valid, so it needs wording.
    .refine((v) => v.requiresCertifiedChannel === false || v.notice !== null, { message: "needs notice wording", path: ["notice"] }) satisfies z.ZodType<DocumentValidity>,
  documentTitles,
  /** Whether a new repair order opens a vehicle check-in log entry on its own. */
  vehicleCheckInLog: z.object({ autoEntries: z.boolean() }),
  /** What the per-stay tourist or city tax is called locally (bookings). */
  touristTax: labelled,
  /** What the business registry's number and office are called; null where the preset has no registry. */
  businessRegistry: businessRegistry.nullable(),
});
export type CountrySettings = z.infer<typeof countrySettingsSchema>;
/** The settings keys a country preset seeds. */
export const COUNTRY_SETTINGS = countrySettingsSchema.keyof().options;

export type CountryPreset = z.infer<typeof presetSchema>;

/** Every country preset by key (data/country-presets.json), read through the preset schema. */
export const COUNTRY_PRESETS: Readonly<Record<string, CountryPreset>> = z.record(z.string(), presetSchema).parse(presetFile.presets);
type TaxIdChecksum = z.infer<typeof checksum>;
export type TaxIdDefinition = Pick<NonNullable<CountryPreset["taxId"]>, "prefix" | "format" | "checksum">;

function crossCheck(preset: CountryPreset): string[] {
  const problems: string[] = [];
  // English too: a document in a language the preset lacks falls back to English, never to a third language.
  const languages = [...new Set([...preset.locale.languages, "en"])];
  const covers = (where: string, wording: Record<string, string>, required = languages) => {
    const missing = required.filter((language) => !wording[language]?.trim());
    if (missing.length) problems.push(`${where} has no wording for ${missing.join(", ")}`);
  };

  if (preset.currency !== null && normalizeCurrencyCode(preset.currency) !== preset.currency) {
    problems.push(`currency ${preset.currency} is not an ISO 4217 code`);
  }
  try {
    Intl.getCanonicalLocales(preset.locale.locale);
    if (preset.locale.timeZone) dateInTimeZone(preset.locale.timeZone);
  } catch {
    problems.push("locale hints name an unknown locale or time zone");
  }

  const codeIds = new Set(preset.taxCodes.map((code) => code.id));
  for (const code of preset.taxCodes) {
    covers(`tax code ${code.id} label`, code.label);
    if (TAX_KINDS.entries[code.kind].printsNote) covers(`tax code ${code.id} note`, code.note);
  }
  for (const group of preset.taxGroups) {
    covers(`tax group ${group.id} label`, group.label);
    for (const id of group.codes) if (!codeIds.has(id)) problems.push(`tax group ${group.id} names missing code ${id}`);
  }
  if (!preset.taxGroups.some((group) => group.id === preset.defaultTaxGroup)) {
    problems.push(`default tax group ${preset.defaultTaxGroup} does not exist`);
  }

  if (preset.taxId) {
    covers("tax-ID label", preset.taxId.label);
    const { format } = preset.taxId;
    if (!compiles(format)) problems.push(`tax-ID format ${format} does not compile`);
    else if (!format.startsWith("^") || !format.endsWith("$")) problems.push(`tax-ID format ${format} is not anchored`);
  }

  const { requiresCertifiedChannel, notice } = preset.documentValidity;
  if (requiresCertifiedChannel === false && notice) problems.push("self-issued documents are valid, so no notice");
  if (requiresCertifiedChannel !== false && !notice) problems.push("needs notice wording");
  // A non-fiscal notice is bilingual (local + English) and stays on; the neutral one (no known rule) can be turned off.
  if (notice) covers("notice", notice.text);

  for (const language of languages) {
    if (!preset.documentTitles[language]) problems.push(`document titles missing for ${language}`);
  }
  covers("tourist-tax label", preset.modules.touristTax.label);
  if (preset.businessRegistry) {
    covers("business registry number label", preset.businessRegistry.number.label);
    covers("business registry office label", preset.businessRegistry.office.label);
  }
  return problems;
}

/** Every problem in a country-preset file, each prefixed with its preset key. Empty means valid. */
export function findCountryPresetProblems(file: unknown): string[] {
  const parsed = z.object({ presets: z.record(z.string(), z.unknown()) }).safeParse(file);
  if (!parsed.success) return ["file: expected { presets: { <key>: preset } }"];
  return Object.entries(parsed.data.presets).flatMap(([key, raw]) => {
    const preset = presetSchema.safeParse(raw);
    const problems = preset.success
      ? crossCheck(preset.data)
      : preset.error.issues.map((issue) => `${issue.path.join(".") || "preset"}: ${issue.message}`);
    return problems.map((problem) => `${key}: ${problem}`);
  });
}

// "weighted-mod": the digit after the weighted ones equals
// (sum of digit × weight) mod modulus, then mod 10.
function checksumHolds(checksum: TaxIdChecksum, id: string) {
  const digits = [...id].map(Number);
  if (digits.length !== checksum.weights.length + 1 || digits.some(Number.isNaN)) return false;
  const sum = checksum.weights.reduce((total, weight, i) => total + weight * digits[i], 0);
  return (sum % checksum.modulus) % 10 === digits[checksum.weights.length];
}

/** True when `value` matches the tax-ID format (and checksum, if any). Callers only warn on false. */
export function checkTaxId(taxId: TaxIdDefinition, value: string): boolean {
  let id = value.replace(/[\s./-]/g, "").toUpperCase();
  if (taxId.prefix && id.startsWith(taxId.prefix)) id = id.slice(taxId.prefix.length);
  if (!new RegExp(taxId.format).test(id)) return false;
  return !taxId.checksum || checksumHolds(taxId.checksum, id);
}

/**
 * The language a business's documents take when none is chosen: the first of
 * its country preset's languages that documents are worded in, else English.
 * The window's document dialogs and the service both start from it.
 */
export function businessDocumentLanguage(country: string | null | undefined): Language {
  const languages = country ? COUNTRY_PRESETS[country]?.locale.languages ?? [] : [];
  return languages.find(isLanguage) ?? FALLBACK_LANGUAGE;
}

/**
 * Regional locales from data/country-presets.json (those carrying a region,
 * like "de-AT"), sorted and deduplicated, plus any `extra` locales a caller
 * offers (e.g. "en-US" for the window format picker).
 */
export function presetFormatLocales(extra: readonly string[] = []): readonly string[] {
  return [
    ...new Set([
      ...Object.values(COUNTRY_PRESETS)
        .map((preset) => preset.locale.locale)
        .filter((locale) => locale.includes("-")),
      ...extra,
    ]),
  ].sort();
}

/**
 * The formats a business can print its documents' dates and numbers in: every country preset's
 * regional locale ("de-AT"), and British English for a preset with no region.
 */
export const DOCUMENT_FORMATS: readonly string[] = presetFormatLocales(["en-GB"]);

export const isDocumentFormat = (value: unknown): value is string => typeof value === "string" && DOCUMENT_FORMATS.includes(value);

/**
 * The format a business's documents print dates and numbers in, whatever their language: the one
 * chosen in Settings (`chosen`), else its country preset's locale ("de-AT"). A preset with no region
 * (Other) prints British English, never US dates.
 */
export function businessFormatLocale(country: string | null | undefined, chosen?: string | null): string {
  if (isDocumentFormat(chosen)) return chosen;
  const locale = country ? COUNTRY_PRESETS[country]?.locale.locale : undefined;
  return locale?.includes("-") ? locale : "en-GB";
}
