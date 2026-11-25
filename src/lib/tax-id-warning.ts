// The tax-ID check behind the customer and supplier forms (spec stories 63 and 64).
// It runs on this computer from the country preset data only, and only warns:
// the form saves the tax ID as typed whatever it says.
import { resolveCountryInput } from "@/shared/country";
import { checkTaxId, type CountryPreset } from "@/shared/country-presets";

import presetFile from "../../data/country-presets.json";
import { getLanguage, t } from "./i18n";

const presets = presetFile.presets as unknown as Record<string, CountryPreset>;

/**
 * The warning for a tax ID that fails the format (and checksum) of its country's
 * preset, naming that preset's tax-ID label; null when it passes, is empty, or the
 * country has no preset with a tax-ID rule ("Other", or none at all).
 */
export function taxIdWarning(country: string | null | undefined, taxId: string): string | null {
  const resolved = resolveCountryInput(country);
  const rule = resolved.status === "resolved" ? presets[resolved.alpha2]?.taxId : null;
  if (!rule || !taxId.trim() || checkTaxId(rule, taxId)) return null;
  const label = rule.label[getLanguage()] ?? Object.values(rule.label)[0];
  return t("This doesn't look like a valid {{label}}. Check it for typos; you can still save it.").replace(
    "{{label}}",
    label,
  );
}
