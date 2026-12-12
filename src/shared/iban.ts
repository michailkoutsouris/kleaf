// An IBAN (ISO 13616), the one rule for every account the business keeps: its
// own bank account (Settings → Bank account) and its suppliers'. Stored without
// spaces in capitals, refused unless its mod-97 checksum holds.
import * as z from "zod";

/** The longest IBAN (34 characters) as people type it, a space every four. */
export const IBAN_MAX = 42;

export const normalizeIban = (raw: string) => raw.replace(/\s+/g, "").toUpperCase();

/** The mod-97 check: the first four characters moved to the end, letters as 10..35, the number mod 97 is 1. */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** An IBAN argument: normalized, and "" (no account) or a valid IBAN. */
export const ibanField = z
  .string()
  .max(IBAN_MAX)
  .transform(normalizeIban)
  .refine((iban) => iban === "" || isValidIban(iban), { message: "Invalid IBAN" });
