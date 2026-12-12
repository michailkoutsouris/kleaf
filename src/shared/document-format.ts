// How a business document (invoice, quote, reminder letter) prints its figures:
// in the document's own language, whatever the computer's locale, and an amount
// in its currency's own decimals. The window's sheets and the service's letters
// both use these; the screen uses src/lib/formats.ts.
import { isCalendarDate } from "./business-dates";
import { getCurrencyData } from "./currency";

/** An amount: the currency's own decimals, two without a currency. */
export function formatDocumentMoney(amount: number, currencyCode: string | null | undefined, language: string): string {
  const currency = getCurrencyData(currencyCode);
  const digits = currency?.decimals ?? 2;
  return new Intl.NumberFormat(language, {
    ...(currency ? { style: "currency", currency: currency.code } : {}),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

/** A tax rate (24 for 24%), always with two decimals. */
export const formatDocumentPercent = (rate: number, language: string): string =>
  new Intl.NumberFormat(language, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(rate / 100);

/** A quantity. */
export const formatDocumentNumber = (value: number, language: string): string => new Intl.NumberFormat(language).format(value);

/**
 * A date in digits; "—" when there is none. A date-only value ("2026-11-30") is
 * that calendar day; a moment reads in `timeZone` (the computer's when left out).
 */
export function formatDocumentDate(value: string | null | undefined, language: string, timeZone?: string): string {
  if (!value) return "—";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const zone = isCalendarDate(value) ? "UTC" : timeZone;
  return new Intl.DateTimeFormat(language, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: zone }).format(at);
}
