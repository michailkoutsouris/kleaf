// The tax-ID check behind the customer and supplier forms (spec stories 63 and 64).
// It runs on this computer from the country preset data only, and only warns:
// the form saves the tax ID as typed whatever it says.
import { resolveCountryInput } from "@/shared/country";
import { checkTaxId, type CountryPreset } from "@/shared/country-presets";

import presetFile from "../../data/country-presets.json";
import { getLanguage, t } from "./i18n";

const presets = presetFile.presets as unknown as Record<string, CountryPreset>;

/** The tax-ID rule of `country`'s preset (any country input), or null. */
function taxIdRule(country: string | null | undefined) {
  const resolved = resolveCountryInput(country);
  return resolved.status === "resolved" ? (presets[resolved.alpha2]?.taxId ?? null) : null;
}

/** What a preset calls its tax ID: in the interface language when it has one, else in the preset's own. */
const labelOf = (rule: NonNullable<CountryPreset["taxId"]>) => rule.label[getLanguage()] ?? Object.values(rule.label)[0];

/** The tax-ID field's label for a party or business in `country`; plain "Tax ID" where its preset has none. */
export const taxIdLabel = (country: string | null | undefined): string => {
  const rule = taxIdRule(country);
  return rule ? labelOf(rule) : t("Tax ID");
};

/**
 * The warning for a tax ID that fails the format (and checksum) of its country's
 * preset, naming that preset's tax-ID label; null when it passes, is empty, or the
 * country has no preset with a tax-ID rule ("Other", or none at all).
 */
export function taxIdWarning(country: string | null | undefined, taxId: string): string | null {
  const rule = taxIdRule(country);
  if (!rule || !taxId.trim() || checkTaxId(rule, taxId)) return null;
  return t("This doesn't look like a valid {{label}}. Check it for typos; you can still save it.").replace(
    "{{label}}",
    labelOf(rule),
  );
}
