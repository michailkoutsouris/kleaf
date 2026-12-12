import countries from "i18n-iso-countries";
import deLocale from "i18n-iso-countries/langs/de.json" with { type: "json" };
import elLocale from "i18n-iso-countries/langs/el.json" with { type: "json" };
import enLocale from "i18n-iso-countries/langs/en.json" with { type: "json" };
import esLocale from "i18n-iso-countries/langs/es.json" with { type: "json" };
import frLocale from "i18n-iso-countries/langs/fr.json" with { type: "json" };
import itLocale from "i18n-iso-countries/langs/it.json" with { type: "json" };

import { LANGUAGE_CODES, type Language } from "./i18n-core";
import { searchKey } from "./search";

// Bundled names only to read typed input (an import's "Deutschland"), in every
// language the app ships; displayed names come from the platform.
const LOCALES: Record<Language, countries.LocaleData> = { de: deLocale, el: elLocale, en: enLocale, es: esLocale, fr: frLocale, it: itLocale };
for (const language of LANGUAGE_CODES) countries.registerLocale(LOCALES[language]);
const COUNTRY_LOOKUP_LANGUAGES = LANGUAGE_CODES;

const MANUAL_COUNTRY_ALIASES: Record<string, string> = {
  "czech republic": "CZ",
  england: "GB",
  iran: "IR",
  laos: "LA",
  moldova: "MD",
  "north korea": "KP",
  palestine: "PS",
  russia: "RU",
  "south korea": "KR",
  syria: "SY",
  tanzania: "TZ",
  uae: "AE",
  uk: "GB",
  usa: "US",
  vatican: "VA",
  venezuela: "VE",
  vietnam: "VN",
};

type CountryMatchType = "alpha2" | "alpha3" | "numeric" | "name";

type CountryResolution =
  | {
      status: "missing";
      rawInput: null;
      normalizedQuery: "";
    }
  | {
      status: "unresolved";
      rawInput: string;
      normalizedQuery: string;
    }
  | {
      status: "resolved";
      rawInput: string;
      normalizedQuery: string;
      alpha2: string;
      alpha3: string;
      numeric: string;
      name: string;
      matchType: CountryMatchType;
    };

function normalizeIsoNumericCode(value: string) {
  if (!/^\d{1,3}$/.test(value)) {
    return null;
  }

  return value.padStart(3, "0");
}

/** A region's name (ISO alpha-2) from the platform, in `language`; undefined when it has none. */
export function regionName(alpha2: string, language: string): string | undefined {
  try {
    return new Intl.DisplayNames([language], { type: "region", fallback: "none" }).of(alpha2.toUpperCase());
  } catch {
    return undefined;
  }
}

function normalizeCountrySearchToken(value: string) {
  return searchKey(value)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u0370-\u03ff]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function addCountryAlias(
  aliasMap: Map<string, string>,
  duplicateAliases: Set<string>,
  alias: string,
  alpha2: string,
) {
  const normalizedAlias = normalizeCountrySearchToken(alias);

  if (!normalizedAlias || duplicateAliases.has(normalizedAlias)) {
    return;
  }

  const existing = aliasMap.get(normalizedAlias);

  if (existing && existing !== alpha2) {
    aliasMap.delete(normalizedAlias);
    duplicateAliases.add(normalizedAlias);
    return;
  }

  aliasMap.set(normalizedAlias, alpha2);
}

function buildCountryAliasMap() {
  const aliasMap = new Map<string, string>();
  const duplicateAliases = new Set<string>();

  for (const alpha2 of Object.keys(countries.getAlpha2Codes())) {
    addCountryAlias(aliasMap, duplicateAliases, alpha2, alpha2);

    const alpha3 = countries.alpha2ToAlpha3(alpha2);
    if (alpha3) {
      addCountryAlias(aliasMap, duplicateAliases, alpha3, alpha2);
    }

    const numeric = countries.alpha2ToNumeric(alpha2);
    if (numeric) {
      addCountryAlias(aliasMap, duplicateAliases, numeric, alpha2);
      addCountryAlias(aliasMap, duplicateAliases, String(Number(numeric)), alpha2);
    }
  }

  for (const language of COUNTRY_LOOKUP_LANGUAGES) {
    const localizedNames = countries.getNames(language, { select: "all" });

    for (const [alpha2, names] of Object.entries(localizedNames)) {
      if (Array.isArray(names)) {
        for (const name of names) {
          addCountryAlias(aliasMap, duplicateAliases, name, alpha2);
        }
        continue;
      }

      addCountryAlias(aliasMap, duplicateAliases, names, alpha2);
    }
  }

  for (const [alias, alpha2] of Object.entries(MANUAL_COUNTRY_ALIASES)) {
    aliasMap.set(normalizeCountrySearchToken(alias), alpha2);
  }

  return aliasMap;
}

const COUNTRY_ALIAS_TO_ALPHA2 = buildCountryAliasMap();

function resolveAlpha2Code(rawInput: string) {
  const compactValue = rawInput.toUpperCase().replace(/\s+/g, "");

  if (/^[A-Z]{2}$/.test(compactValue) && countries.isValid(compactValue)) {
    return { alpha2: compactValue, matchType: "alpha2" as const };
  }

  if (/^[A-Z]{3}$/.test(compactValue)) {
    const alpha2 = countries.alpha3ToAlpha2(compactValue);
    if (alpha2) {
      return { alpha2, matchType: "alpha3" as const };
    }
  }

  const normalizedNumericCode = normalizeIsoNumericCode(rawInput);
  if (normalizedNumericCode) {
    const alpha2 = countries.numericToAlpha2(normalizedNumericCode);
    if (alpha2) {
      return { alpha2, matchType: "numeric" as const };
    }
  }

  const normalizedQuery = normalizeCountrySearchToken(rawInput);
  if (!normalizedQuery) {
    return null;
  }

  const alpha2 = COUNTRY_ALIAS_TO_ALPHA2.get(normalizedQuery);

  if (!alpha2) {
    return null;
  }

  return { alpha2, matchType: "name" as const };
}

export function resolveCountryInput(
  rawInput: string | number | null | undefined,
): CountryResolution {
  if (rawInput === null || rawInput === undefined) {
    return {
      status: "missing",
      rawInput: null,
      normalizedQuery: "",
    };
  }

  const normalizedRawInput = String(rawInput).trim();

  if (!normalizedRawInput) {
    return {
      status: "missing",
      rawInput: null,
      normalizedQuery: "",
    };
  }

  const resolvedAlpha2 = resolveAlpha2Code(normalizedRawInput);
  const normalizedQuery = normalizeCountrySearchToken(normalizedRawInput);

  if (!resolvedAlpha2) {
    return {
      status: "unresolved",
      rawInput: normalizedRawInput,
      normalizedQuery,
    };
  }

  const alpha3 = countries.alpha2ToAlpha3(resolvedAlpha2.alpha2);
  const numeric = countries.alpha2ToNumeric(resolvedAlpha2.alpha2);
  const name = countries.getName(resolvedAlpha2.alpha2, "en");

  if (!alpha3 || !numeric || !name) {
    return {
      status: "unresolved",
      rawInput: normalizedRawInput,
      normalizedQuery,
    };
  }

  return {
    status: "resolved",
    rawInput: normalizedRawInput,
    normalizedQuery,
    alpha2: resolvedAlpha2.alpha2,
    alpha3,
    numeric,
    name,
    matchType: resolvedAlpha2.matchType,
  };
}

/** Every country the app reads and stores, as its ISO codes: the one list a country picker offers. */
export const COUNTRY_CODES: ReadonlyArray<{ alpha2: string; alpha3: string }> = Object.entries(countries.getAlpha3Codes()).map(
  ([alpha3, alpha2]) => ({ alpha2, alpha3 }),
);

export function normalizeCountryToAlpha3(
  rawInput: string | number | null | undefined,
) {
  const resolved = resolveCountryInput(rawInput);
  return resolved.status === "resolved" ? resolved.alpha3 : undefined;
}

/**
 * A country's name from the platform's display names in `language` (the
 * interface language on screen); input it cannot resolve is shown as typed.
 */
export function formatCountryDisplayName(rawInput: string | number | null | undefined, language: string) {
  const resolved = resolveCountryInput(rawInput);
  if (resolved.status === "resolved") return regionName(resolved.alpha2, language) || resolved.name;

  const fallback = rawInput === null || rawInput === undefined ? "" : String(rawInput).trim();
  return fallback || undefined;
}

export function getCountrySearchAliases(alpha2: string) {
  const aliases = new Set<string>();
  const alpha2Upper = alpha2.trim().toUpperCase();

  if (!countries.isValid(alpha2Upper)) {
    return [];
  }

  aliases.add(alpha2Upper);

  const alpha3 = countries.alpha2ToAlpha3(alpha2Upper);
  if (alpha3) {
    aliases.add(alpha3);
  }

  const numeric = countries.alpha2ToNumeric(alpha2Upper);
  if (numeric) {
    aliases.add(numeric);
    aliases.add(String(Number(numeric)));
  }

  for (const language of COUNTRY_LOOKUP_LANGUAGES) {
    const names = countries.getNames(language, { select: "all" })[alpha2Upper];
    const values = Array.isArray(names) ? names : names ? [names] : [];

    for (const value of values) {
      aliases.add(value);
    }
  }

  for (const [alias, aliasAlpha2] of Object.entries(MANUAL_COUNTRY_ALIASES)) {
    if (aliasAlpha2 === alpha2Upper) {
      aliases.add(alias);
    }
  }

  return Array.from(aliases);
}
