// The business countries setup offers: one per country preset in
// data/country-presets.json. Only the data decides what each one seeds.
import presetFile from "../../data/country-presets.json";

import { countryName } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { normalizeCountryToAlpha3 } from "@/shared/country";

const PRESETS: Record<string, { name: string; currency: string | null }> = presetFile.presets;

/** A business country's name in the interface language; a preset that is no country (Other) goes by its own name. */
export const businessCountryName = (code: string): string =>
  countryName(code) ?? t(Object.prototype.hasOwnProperty.call(PRESETS, code) ? PRESETS[code].name : code);

/**
 * Setup's choices by name in the interface language, presets that are no
 * country (Other) last. `currency` is the preset's: null means setup asks for one.
 */
export const businessCountries = () =>
  Object.entries(PRESETS)
    .map(([code, { currency }]) => ({ code, currency, name: businessCountryName(code), isCountry: Boolean(countryName(code)) }))
    .sort((a, b) => Number(b.isCountry) - Number(a.isCountry) || a.name.localeCompare(b.name));

// The business file's country (its preset's key), which useBusinessCountrySync
// keeps on the setting. New customers and suppliers start in it, and a phone
// typed without its country code is read as one of its numbers.
let businessCountry: string | null = null;

export const setBusinessCountry = (code: string | null | undefined) => {
  businessCountry = code ?? null;
};

/** ISO alpha-3 of the business country; "" for a preset that is no country (Other) or before settings load. */
export const businessCountryAlpha3 = (): string => normalizeCountryToAlpha3(businessCountry) ?? "";

/** ISO alpha-2 of the business country, or undefined when there is none. */
export const businessCountryAlpha2 = (): string | undefined =>
  businessCountryAlpha3() ? (businessCountry ?? undefined) : undefined;
