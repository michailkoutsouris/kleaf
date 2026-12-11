// Country presets are data (data/country-presets.json). This module only reads
// that shape: it holds no country-specific rules.
import * as z from "zod";

import { dateInTimeZone } from "./business-dates";

import { normalizeCurrencyCode } from "./currency";

export const DOCUMENT_KINDS = ["invoice", "receipt", "creditNote", "deliveryNote", "quote"] as const;
export const TAX_KINDS = ["standard", "reduced", "zero", "exempt", "reverse-charge"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a YYYY-MM-DD date");
const sources = z
  .array(z.object({ title: z.string().min(1), url: z.string().url(), accessed: isoDate, note: z.string().optional() }))
  .min(1, "needs at least one source");
/** Wording keyed by language code; must cover the preset's languages. */
const text = z.record(z.string(), z.string());
const rate = z
  .number()
  .min(0)
  .max(100)
  .refine((value) => Number(value.toFixed(4)) === value, "must have at most 4 decimals");
const checksum = z.object({
  algorithm: z.literal("weighted-mod"),
  weights: z.array(z.number().int()).min(1),
  modulus: z.number().int().min(2),
});
const titles = z.object(
  Object.fromEntries(DOCUMENT_KINDS.map((kind) => [kind, z.string().min(1)])) as Record<
    (typeof DOCUMENT_KINDS)[number],
    z.ZodString
  >,
);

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
    z.object({
      id: z.string().min(1),
      label: text,
      rate,
      kind: z.enum(TAX_KINDS),
      note: text,
      applyOnTop: z.boolean(),
    }),
  ),
  taxGroups: z.array(z.object({ id: z.string().min(1), label: text, codes: z.array(z.string()) })).min(1),
  defaultTaxGroup: z.string(),
  taxSources: sources,
  taxId: z
    .object({ label: text, prefix: z.string(), format: z.string(), checksum: checksum.nullable(), sources })
    .nullable(),
  documentValidity: z.object({
    requiresCertifiedChannel: z.boolean().nullable(),
    notice: z.object({ text, canTurnOff: z.boolean() }).nullable(),
    note: z.string(),
    sources,
  }),
  documentTitles: z.record(z.string(), titles),
  /** The business registry the business profile asks for (GR: the GEMI number and office); left out where there is none to ask for. */
  businessRegistry: z.object({ number: z.object({ label: text }), office: z.object({ label: text }) }).optional(),
  modules: z.object({
    touristTax: z.object({ label: text }),
    vehicleCheckInLog: z.object({ label: text, autoEntries: z.boolean() }),
  }),
});

export type CountryPreset = z.infer<typeof presetSchema>;
export type TaxIdChecksum = z.infer<typeof checksum>;
export type TaxIdDefinition = Pick<NonNullable<CountryPreset["taxId"]>, "prefix" | "format" | "checksum">;

function compiles(pattern: string) {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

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
    if (code.kind === "exempt" || code.kind === "reverse-charge") covers(`tax code ${code.id} note`, code.note);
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
  if (notice) {
    // A non-fiscal notice is bilingual (local + English) and stays on; the neutral one can be turned off.
    covers("notice", notice.text);
    if (notice.canTurnOff !== (requiresCertifiedChannel === null)) {
      problems.push("only the neutral notice (no known rule) can be turned off");
    }
  }

  for (const language of languages) {
    if (!preset.documentTitles[language]) problems.push(`document titles missing for ${language}`);
  }
  covers("tourist-tax label", preset.modules.touristTax.label);
  if (preset.businessRegistry) {
    covers("business registry number label", preset.businessRegistry.number.label);
    covers("business registry office label", preset.businessRegistry.office.label);
  }
  covers("vehicle check-in log label", preset.modules.vehicleCheckInLog.label);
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
