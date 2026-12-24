// How a business document (invoice, quote, reminder letter) prints its figures:
// in the business's format (`locale`, businessFormatLocale in country-presets.ts),
// whatever the document's language or the computer's locale, and an amount in its
// currency's own decimals. The window's sheets and the service's letters
// both use these; the screen uses src/lib/formats.ts.
import { isCalendarDate } from "./business-dates";
import { currencyDecimals, getCurrencyData, normalizeCurrencyCode } from "./currency";

/** Separator between per-currency totals on screen and on documents ("£120.00 · US$50.25"). */
export const CURRENCY_TOTAL_SEPARATOR = " · ";

/** Amounts summed once per normalised currency (never across currencies), in order of first appearance. */
export function sumByCurrency(
  rows: ReadonlyArray<{ amount: number | null | undefined; currency?: string | null }>,
): Array<{ currency: string | null; amount: number }> {
  const totals = new Map<string | null, number>();
  for (const { amount, currency } of rows) {
    const code = normalizeCurrencyCode(currency) ?? null;
    totals.set(code, (totals.get(code) ?? 0) + (amount ?? 0));
  }
  return [...totals].map(([currency, amount]) => ({ currency, amount }));
}

/** An amount without its currency, for a column whose currency the document names once: the currency's own decimals, two without one. */
export const formatDocumentAmount = (amount: number, currencyCode: string | null | undefined, locale: string): string =>
  formatAmount(amount, currencyCode, locale, {});

/** An amount: the currency's own decimals, two without a currency. */
export function formatDocumentMoney(amount: number, currencyCode: string | null | undefined, locale: string): string {
  const currency = getCurrencyData(currencyCode);
  return formatAmount(amount, currencyCode, locale, currency ? { style: "currency", currency: currency.code } : {});
}

function formatAmount(amount: number, currencyCode: string | null | undefined, locale: string, style: Intl.NumberFormatOptions): string {
  const digits = currencyDecimals(currencyCode);
  // Adding 0 turns -0 into 0, which would print with a minus.
  return new Intl.NumberFormat(locale, { ...style, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount + 0);
}

/** Document amounts totalled per currency and joined ("£120.00 · US$50.25"); never added across currencies. */
export function formatDocumentTotalsByCurrency(
  rows: ReadonlyArray<{ amount: number | null | undefined; currency?: string | null }>,
  locale: string,
  emptyCurrency: string | null = null,
): string {
  const totals = sumByCurrency(rows);
  if (totals.length === 0) return formatDocumentMoney(0, emptyCurrency, locale);
  return totals
    .map(({ currency, amount }) => formatDocumentMoney(amount, currency, locale))
    .join(CURRENCY_TOTAL_SEPARATOR);
}

/** A tax rate (24 for 24%), always with two decimals. */
export const formatDocumentPercent = (rate: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(rate / 100);

/** A quantity. */
export const formatDocumentNumber = (value: number, locale: string): string => new Intl.NumberFormat(locale).format(value);

/** A wall-clock time ("14:30") as the business writes times. */
export const formatDocumentTime = (clock: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(`1970-01-01T${clock}:00Z`));

/**
 * A date in digits; "—" when there is none. A date-only value ("2026-11-30") is
 * that calendar day; a moment reads in `timeZone` (the computer's when left out).
 */
export function formatDocumentDate(value: string | null | undefined, locale: string, timeZone?: string): string {
  if (!value) return "—";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const zone = isCalendarDate(value) ? "UTC" : timeZone;
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: zone }).format(at);
}
