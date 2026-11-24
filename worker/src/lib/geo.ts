// Dependency-free country/phone normalization for the Worker.
//
// Country resolution is byte-identical to src/shared/country.ts: the alias map,
// alpha2↔alpha3 table and calling codes in geo-data.ts are GENERATED from the
// same canonical libraries (i18n-iso-countries, libphonenumber-js), so code/name
// inputs resolve exactly as the frontend does — without bundling ~13 MB of libs.
//
// Phone → E.164 is pragmatic: it produces the correct E.164 for valid inputs and
// drops prefix-only/empty values, but does not replicate libphonenumber-js's full
// per-country national-number validation. The frontend already runs the strict
// validator before calling mutations; this is the backend's defensive pass.
import {
  ALPHA2_TO_ALPHA3,
  ALPHA2_TO_CALLING_CODE,
  ALPHA2_TO_NAME_EL,
  ALPHA2_TO_NAME_EN,
  CALLING_CODE_TO_ALPHA2,
  COUNTRY_ALIAS_TO_ALPHA2,
} from "./geo-data";

export type CountryLanguage = "en" | "el";

const DEFAULT_PHONE_COUNTRY_ALPHA2 = "GR";
const ALPHA3_TO_ALPHA2: Record<string, string> = {};
for (const [a2, a3] of Object.entries(ALPHA2_TO_ALPHA3)) ALPHA3_TO_ALPHA2[a3] = a2;
const CALLING_CODE_PREFIXES = new Set(Object.values(ALPHA2_TO_CALLING_CODE).map((c) => `+${c}`));

// ── country ───────────────────────────────────────────────────────────────
export function normalizeCountrySearchToken(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9Ͱ-Ͽ]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function resolveCountryAlpha2(rawInput: string | number | null | undefined): string | undefined {
  if (rawInput === null || rawInput === undefined) return undefined;
  const raw = String(rawInput).trim();
  if (!raw) return undefined;
  const compact = raw.toUpperCase().replace(/\s+/g, "");
  if (/^[A-Z]{2}$/.test(compact) && ALPHA2_TO_ALPHA3[compact]) return compact;
  if (/^[A-Z]{3}$/.test(compact) && ALPHA3_TO_ALPHA2[compact]) return ALPHA3_TO_ALPHA2[compact];
  const token = normalizeCountrySearchToken(raw);
  return token ? COUNTRY_ALIAS_TO_ALPHA2[token] : undefined;
}

export function normalizeCountryToAlpha3(rawInput: string | number | null | undefined): string | undefined {
  const alpha2 = resolveCountryAlpha2(rawInput);
  return alpha2 ? ALPHA2_TO_ALPHA3[alpha2] : undefined;
}

export function resolveRegionCode(value: string | undefined): string {
  const alpha2 = resolveCountryAlpha2(value);
  return alpha2 ? alpha2.toLowerCase() : "gr";
}

export function formatCountryDisplayName(
  rawInput: string | number | null | undefined,
  language: CountryLanguage = "en",
): string | undefined {
  const alpha2 = resolveCountryAlpha2(rawInput);
  if (alpha2) {
    const localized = (language === "el" ? ALPHA2_TO_NAME_EL[alpha2] : ALPHA2_TO_NAME_EN[alpha2]) || ALPHA2_TO_NAME_EN[alpha2];
    if (localized) return localized;
  }
  const fallback = rawInput === null || rawInput === undefined ? "" : String(rawInput).trim();
  return fallback || undefined;
}

// ── phone ─────────────────────────────────────────────────────────────────
export interface PhoneContext {
  country?: string | null;
  countryCode?: string | null;
  defaultCountryAlpha2?: string | null;
}

const normalizePhoneSearchToken = (value: string | null | undefined) => String(value ?? "").replace(/\D/g, "");

export function normalizePhoneDraftValue(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const start = raw.replace(/^00/, "+");
  const digits = start.replace(/\D/g, "").slice(0, 15);
  if (!digits) return start.startsWith("+") ? "+" : "";
  return start.startsWith("+") ? `+${digits}` : digits;
}

const normalizeAlpha2 = (value: string | null | undefined) => {
  const next = value?.trim().toUpperCase();
  return next && ALPHA2_TO_ALPHA3[next] ? next : undefined;
};

// Longest-prefix match of leading digits against known calling codes (1–3 digits).
function alpha2FromLeadingDigits(digits: string): string | undefined {
  for (let len = 3; len >= 1; len -= 1) {
    const cc = digits.slice(0, len);
    if (CALLING_CODE_TO_ALPHA2[cc] && digits.length > len) return CALLING_CODE_TO_ALPHA2[cc];
  }
  return undefined;
}

function resolveAlpha2FromCallingCode(value: string | null | undefined): string | undefined {
  const digits = normalizePhoneSearchToken(normalizePhoneDraftValue(value));
  return digits ? CALLING_CODE_TO_ALPHA2[digits] : undefined;
}
function resolveAlpha2FromPhone(value: string | null | undefined): string | undefined {
  const normalized = normalizePhoneDraftValue(value);
  if (!normalized.startsWith("+")) return undefined;
  return alpha2FromLeadingDigits(normalizePhoneSearchToken(normalized));
}

export function resolveDefaultPhoneCountryAlpha2(context: PhoneContext & { rawInput?: string | null } = {}): string {
  return (
    normalizeAlpha2(context.defaultCountryAlpha2) ||
    resolveCountryAlpha2(context.country ?? undefined) ||
    resolveAlpha2FromCallingCode(context.countryCode) ||
    resolveAlpha2FromPhone(context.rawInput) ||
    DEFAULT_PHONE_COUNTRY_ALPHA2
  );
}

export function isPhonePrefixOnly(value: string | null | undefined, context: PhoneContext = {}): boolean {
  const normalized = normalizePhoneDraftValue(value);
  if (!normalized || normalized === "+") return true;
  if (CALLING_CODE_PREFIXES.has(normalized)) return true;
  const digits = normalizePhoneSearchToken(normalized);
  if (!digits) return true;
  const defaultAlpha2 = resolveDefaultPhoneCountryAlpha2(context);
  return digits === ALPHA2_TO_CALLING_CODE[defaultAlpha2];
}

export function normalizePhoneToE164(rawInput: string | null | undefined, context: PhoneContext = {}): string | undefined {
  if (rawInput === null || rawInput === undefined) return undefined;
  const trimmed = String(rawInput).trim();
  const normalized = normalizePhoneDraftValue(rawInput);
  if (!trimmed || isPhonePrefixOnly(normalized, context)) return undefined;

  let candidate: string;
  if (normalized.startsWith("+")) {
    const digits = normalizePhoneSearchToken(normalized);
    // Leading digits must begin with a known country calling code.
    if (!alpha2FromLeadingDigits(digits) && !CALLING_CODE_TO_ALPHA2[digits.slice(0, 1)] &&
      !CALLING_CODE_TO_ALPHA2[digits.slice(0, 2)] && !CALLING_CODE_TO_ALPHA2[digits.slice(0, 3)]) {
      return undefined;
    }
    candidate = `+${digits}`;
  } else {
    const defaultAlpha2 = resolveDefaultPhoneCountryAlpha2({ ...context, rawInput });
    const cc = ALPHA2_TO_CALLING_CODE[defaultAlpha2];
    if (!cc) return undefined;
    candidate = `+${cc}${normalizePhoneSearchToken(normalized)}`;
  }
  const total = candidate.length - 1; // digits after "+"
  return total >= 8 && total <= 15 ? candidate : undefined;
}
