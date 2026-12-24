import { isPhonePrefixOnly, normalizePhoneToE164, type PhoneContext } from "../../../src/shared/phone";

/**
 * An optional text as it is stored: trimmed, and null for none. Never undefined, which an update
 * reads as "leave the column alone": a field the person emptied would keep what it held.
 */
export function toOptionalString(value: unknown): string | null {
  return (typeof value === "string" && value.trim()) || null;
}

/**
 * The one phone rule for every record that keeps a phone: blank or only a
 * dialling prefix is none, a number that parses is stored as E.164, and one
 * that does not is kept as typed, trimmed. A local number is read in
 * `context`'s country, else the business country (session.businessCountry);
 * with neither (Other) it is kept as typed rather than read in a guessed one.
 * A phone is optional, so it never refuses its record.
 */
export function toOptionalPhone(value: unknown, context: PhoneContext): string | null {
  const next = toOptionalString(value);
  if (!next || isPhonePrefixOnly(next, context)) return null;
  return normalizePhoneToE164(next, context) ?? next;
}
