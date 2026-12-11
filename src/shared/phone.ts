import { lookup } from "country-data-list";
import {
  getCountries,
  getCountryCallingCode,
  parseIncompletePhoneNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";

import { resolveCountryInput } from "./country";

const PREFERRED_CALLING_CODE_COUNTRIES: Record<string, CountryCode> = {
  "1": "US",
  "44": "GB",
};

export type PhoneCountryData = {
  alpha2: string;
  alpha3: string;
  countryCallingCodes: string[];
  currencies: string[];
  emoji?: string;
  ioc: string;
  languages: string[];
  name: string;
  status: string;
};

type PhoneResolution =
  | {
      status: "missing";
      rawInput: null;
      normalizedInput: "";
      defaultCountryAlpha2: string | undefined;
    }
  | {
      status: "empty";
      rawInput: string;
      normalizedInput: string;
      defaultCountryAlpha2: string | undefined;
      alpha2?: string;
    }
  | {
      status: "unresolved";
      rawInput: string;
      normalizedInput: string;
      defaultCountryAlpha2: string | undefined;
      alpha2?: string;
    }
  | {
      status: "resolved";
      rawInput: string;
      normalizedInput: string;
      defaultCountryAlpha2: string | undefined;
      alpha2: string;
      e164: string;
      countryCallingCode: string;
      international: string;
      national: string;
      nationalFormatted: string;
    };

export interface PhoneContext {
  country?: string | null;
  countryCode?: string | null;
  defaultCountryAlpha2?: string | null;
  /** The business's country, in any form: a number typed without its code is read in it when nothing closer says. */
  businessCountry?: string | null;
}

const CALLING_CODE_TO_ALPHA2 = new Map<string, CountryCode>();
const CALLING_CODE_PREFIXES = new Set<string>();

for (const alpha2 of getCountries()) {
  const callingCode = getCountryCallingCode(alpha2);

  if (!CALLING_CODE_TO_ALPHA2.has(callingCode)) {
    CALLING_CODE_TO_ALPHA2.set(callingCode, alpha2);
  }

  const preferredCountry = PREFERRED_CALLING_CODE_COUNTRIES[callingCode];
  if (preferredCountry === alpha2) {
    CALLING_CODE_TO_ALPHA2.set(callingCode, alpha2);
  }

  CALLING_CODE_PREFIXES.add(`+${callingCode}`);
}

function normalizeAlpha2(value: string | null | undefined) {
  const next = value?.trim().toUpperCase();
  if (!next) {
    return undefined;
  }

  return getCountries().includes(next as CountryCode)
    ? (next as CountryCode)
    : undefined;
}

export function normalizePhoneSearchToken(value: string | null | undefined) {
  return String(value ?? "").replace(/\D/g, "");
}

export function normalizePhoneDraftValue(value: string | null | undefined) {
  const rawValue = String(value ?? "").trim();

  if (!rawValue) {
    return "";
  }

  const normalizedStart = rawValue.replace(/^00/, "+");
  const parsed = parseIncompletePhoneNumber(normalizedStart);
  const digits = parsed.replace(/\D/g, "").slice(0, 15);

  if (!digits) {
    return normalizedStart.startsWith("+") ? "+" : "";
  }

  return normalizedStart.startsWith("+") ? `+${digits}` : digits;
}

function resolveAlpha2FromCountry(value: string | null | undefined) {
  const resolved = resolveCountryInput(value);
  return resolved.status === "resolved"
    ? (resolved.alpha2 as CountryCode)
    : undefined;
}

function resolveAlpha2FromCallingCode(value: string | null | undefined) {
  const normalized = normalizePhoneDraftValue(value);
  if (!normalized) {
    return undefined;
  }

  const digits = normalizePhoneSearchToken(normalized);
  if (!digits) {
    return undefined;
  }

  return CALLING_CODE_TO_ALPHA2.get(digits);
}

function resolveAlpha2FromPhone(value: string | null | undefined) {
  const normalized = normalizePhoneDraftValue(value);
  if (!normalized) {
    return undefined;
  }

  try {
    const parsed = parsePhoneNumberFromString(normalized);
    return parsed?.country;
  } catch {
    return undefined;
  }
}

export function resolveDefaultPhoneCountryAlpha2(
  context: PhoneContext & { rawInput?: string | null | undefined } = {},
) {
  return (
    normalizeAlpha2(context.defaultCountryAlpha2) ||
    resolveAlpha2FromCountry(context.country) ||
    resolveAlpha2FromCallingCode(context.countryCode) ||
    resolveAlpha2FromPhone(context.rawInput) ||
    resolveAlpha2FromCountry(context.businessCountry)
  );
}

function inferAlpha2FromValue(
  normalizedInput: string,
  defaultCountryAlpha2: string | undefined,
) {
  return (
    resolveAlpha2FromPhone(normalizedInput) ||
    resolveAlpha2FromCallingCode(normalizedInput) ||
    normalizeAlpha2(defaultCountryAlpha2)
  );
}

export function isPhonePrefixOnly(
  value: string | null | undefined,
  context: PhoneContext = {},
) {
  const normalizedInput = normalizePhoneDraftValue(value);
  if (!normalizedInput) {
    return true;
  }

  if (normalizedInput === "+") {
    return true;
  }

  if (CALLING_CODE_PREFIXES.has(normalizedInput)) {
    return true;
  }

  const defaultCountryAlpha2 = resolveDefaultPhoneCountryAlpha2(context);
  const digits = normalizePhoneSearchToken(normalizedInput);

  if (!digits) {
    return true;
  }

  return defaultCountryAlpha2 !== undefined && digits === getCountryCallingCode(defaultCountryAlpha2);
}

export function resolvePhoneInput(
  rawInput: string | null | undefined,
  context: PhoneContext = {},
): PhoneResolution {
  const defaultCountryAlpha2 = resolveDefaultPhoneCountryAlpha2({
    ...context,
    rawInput,
  });

  if (rawInput === null || rawInput === undefined) {
    return {
      status: "missing",
      rawInput: null,
      normalizedInput: "",
      defaultCountryAlpha2,
    };
  }

  const normalizedInput = normalizePhoneDraftValue(rawInput);
  const trimmedInput = String(rawInput).trim();

  if (!trimmedInput || isPhonePrefixOnly(normalizedInput, context)) {
    return {
      status: "empty",
      rawInput: trimmedInput,
      normalizedInput,
      defaultCountryAlpha2,
      alpha2: inferAlpha2FromValue(normalizedInput, defaultCountryAlpha2),
    };
  }

  try {
    const parsed = parsePhoneNumberFromString(
      normalizedInput,
      normalizedInput.startsWith("+")
        ? undefined
        : defaultCountryAlpha2,
    );

    if (parsed?.isValid() && parsed.number) {
      return {
        status: "resolved",
        rawInput: trimmedInput,
        normalizedInput,
        defaultCountryAlpha2,
        alpha2: (parsed.country || inferAlpha2FromValue(normalizedInput, defaultCountryAlpha2)) as string,
        e164: parsed.number,
        countryCallingCode: parsed.countryCallingCode,
        international: parsed.formatInternational(),
        national: parsed.nationalNumber,
        nationalFormatted: parsed.formatNational(),
      };
    }
  } catch {
    // Ignore parse failures and fall through to unresolved.
  }

  return {
    status: "unresolved",
    rawInput: trimmedInput,
    normalizedInput,
    defaultCountryAlpha2,
    alpha2: inferAlpha2FromValue(normalizedInput, defaultCountryAlpha2),
  };
}

export function normalizePhoneToE164(
  rawInput: string | null | undefined,
  context: PhoneContext = {},
) {
  const resolved = resolvePhoneInput(rawInput, context);
  return resolved.status === "resolved" ? resolved.e164 : undefined;
}

export function formatPhoneDisplayValue(
  rawInput: string | null | undefined,
  context: PhoneContext = {},
) {
  const resolved = resolvePhoneInput(rawInput, context);

  if (resolved.status === "resolved") {
    return resolved.international;
  }

  if (resolved.status === "missing" || resolved.status === "empty") {
    return undefined;
  }

  return resolved.normalizedInput || undefined;
}

export function getPhoneCountryData(alpha2: string | null | undefined) {
  const normalizedAlpha2 = normalizeAlpha2(alpha2);
  if (!normalizedAlpha2) {
    return undefined;
  }

  return lookup.countries({
    alpha2: normalizedAlpha2.toLowerCase(),
  })[0] as PhoneCountryData | undefined;
}

export function getPhoneCallingCode(alpha2: string | null | undefined) {
  const normalizedAlpha2 = normalizeAlpha2(alpha2);
  if (!normalizedAlpha2) {
    return undefined;
  }

  return `+${getCountryCallingCode(normalizedAlpha2)}`;
}
