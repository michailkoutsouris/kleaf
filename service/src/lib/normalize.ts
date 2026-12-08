// Light value normalizers used by the RPC handlers.
import { isPhonePrefixOnly, normalizePhoneToE164, type PhoneContext } from "../../../src/shared/phone";

/** An epoch-ms stamp as an ISO date and time; now when there is none. */
export const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();

export function toOptionalString(value: unknown): string | undefined {
  const next = typeof value === "string" ? value.trim() : "";
  return next ? next : undefined;
}

/**
 * The one phone rule for every record that keeps a phone: blank or only a
 * dialling prefix is none, a number that parses is stored as E.164, and one
 * that does not is kept as typed, trimmed. A local number is read in
 * `context`'s country; with no country it is kept as typed rather than read
 * in a guessed one. A phone is optional, so it never refuses its record.
 */
export function toOptionalPhone(value: unknown, context: PhoneContext = {}): string | undefined {
  const next = toOptionalString(value);
  if (!next || isPhonePrefixOnly(next, context)) return undefined;
  const knowsCountry = Boolean(context.country || context.countryCode || context.defaultCountryAlpha2);
  if (!knowsCountry && !next.startsWith("+")) return next;
  return normalizePhoneToE164(next, context) ?? next;
}
