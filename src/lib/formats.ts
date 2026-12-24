// The one place the UI formats dates, times, numbers, percentages and amounts.
// Formats follow the computer's locale, which the desktop shell hands over,
// never the interface language. ESLint keeps every other formatter out of src/.
import { useMemo, useSyncExternalStore, type DependencyList } from "react";

import { desktop } from "@/lib/desktop";
import { currentLanguage, getPreference, setPreference, subscribePreference, useLanguage } from "@/lib/preferences";
import { DAY_MS, MINUTE_MS, dateInTimeZone, isCalendarDate, wallClockInTimeZone } from "@/shared/business-dates";
import { regionName } from "@/shared/country";
import { presetFormatLocales } from "@/shared/country-presets";
import { currencyDecimals, getCurrencyData, getCurrencyInputSuffix } from "@/shared/currency";
import { CURRENCY_TOTAL_SEPARATOR, sumByCurrency } from "@/shared/document-format";

/**
 * A BCP 47 tag for what the shell reports, or undefined. macOS reports its
 * region setting ICU-style, "en-US@rg=dezzzz" for English with the region set
 * to Germany: that is the language with the region's formats, "en-DE".
 */
function readLocale(reported: string | undefined): string | undefined {
  const [tag, region] = (reported ?? "").split(/@rg=/i);
  try {
    const locale = new Intl.Locale(tag.replace(/_/g, "-"));
    return region ? `${locale.language}-${region.slice(0, 2).toUpperCase()}` : locale.toString();
  } catch {
    return undefined;
  }
}

const computerLocale = readLocale(desktop?.systemLocale) ?? navigator.language;

/** The locales Settings offers: every country preset's (data/country-presets.json) and US English. */
export const FORMAT_LOCALES: readonly string[] = presetFormatLocales(["en-US"]);

/** A locale's name in the interface language, e.g. "German (Austria)". */
export const localeName = (locale: string): string =>
  new Intl.DisplayNames([currentLanguage()], { type: "language", languageDisplay: "standard" }).of(locale) ?? locale;

/** The locale chosen in Settings, or null to follow the computer. */
let override: { stored: string | null; locale: string | null } | undefined;
export function getFormatOverride(): string | null {
  // Every format asks: the parsed locale is kept while the stored one is the same.
  const stored = getPreference("formatLocale");
  if (override?.stored !== stored) override = { stored, locale: readLocale(stored ?? undefined) ?? null };
  return override.locale;
}

export function setFormatOverride(locale: string | null) {
  setPreference("formatLocale", (locale && readLocale(locale)) || null);
}

// Discreet mode is a preference of this computer: every amount on screen reads as hidden. It is here because the
// amount formatter is what hides them, so no page has to remember to (docs/discreet-mode.md).
// The style sheet blurs what is hidden (index.css, "Discreet mode"): the preferences store marks <html>.

/** An invisible character that opens every hidden amount, so one can be told in any text on screen. */
export const HIDDEN_MARK = "\u2063";

/** Whether discreet mode is on: amounts are hidden, and documents and dialogs with prices stay closed. */
export const isDiscreet = (): boolean => getPreference("discreet");

export function setDiscreet(on: boolean) {
  setPreference("discreet", on);
}

/** Re-renders when discreet mode turns on or off. */
export const useDiscreet = (): boolean => useSyncExternalStore(subscribeFormats, isDiscreet);

/**
 * A hidden amount in `format`'s own shape: the currency where the locale puts it, the figure as
 * dots of one length, so neither the amount nor its size shows.
 */
export function hiddenAmount(format?: Intl.NumberFormat): string {
  let shown = false;
  const figure = () => (shown ? "" : ((shown = true), "•••••"));
  const text = format
    ? format.formatToParts(0).map((part) => (/^(integer|group|decimal|fraction)$/.test(part.type) ? figure() : part.value)).join("")
    : figure();
  return HIDDEN_MARK + text;
}

/** What discreet mode gives in place of an amount's formatter. */
const hiddenFormat = (format: Intl.NumberFormat) =>
  ({
    format: () => hiddenAmount(format),
    formatToParts: () => [{ type: "literal", value: hiddenAmount(format) }],
    resolvedOptions: () => format.resolvedOptions(),
  }) as unknown as Intl.NumberFormat;

/** Calls `onChange` after the format locale or discreet mode changes (both preferences, src/lib/preferences.ts). */
export function subscribeFormats(onChange: () => void): () => void {
  const unsubscribe = [subscribePreference("formatLocale", onChange), subscribePreference("discreet", onChange)];
  return () => unsubscribe.forEach((stop) => stop());
}

/** The locale every format uses: the override, else the computer's. */
export const formatLocale = (): string => getFormatOverride() ?? computerLocale;

/** Re-renders on a format change; returns the format locale. */
export const useFormatLocale = (): string => useSyncExternalStore(subscribeFormats, formatLocale);

/**
 * useMemo for what the screen shows in words or formats (t(), the formatters):
 * it is worked out again when the language or the format locale changes, which
 * those read from outside React. List only the memo's own deps.
 */
export function useDisplayMemo<T>(factory: () => T, deps: DependencyList): T {
  const language = useLanguage();
  const locale = useFormatLocale();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller's deps (checked at the call site) plus what t() and the formatters read
  return useMemo(factory, [...deps, language, locale]);
}

type WeekInfo = { firstDay: number };

/** The locale's first day of the week, 0 for Sunday to 6 for Saturday (as Date.getDay and FullCalendar count). */
export function weekStartsOn(): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  const locale = new Intl.Locale(formatLocale()) as Intl.Locale & {
    getWeekInfo?: () => WeekInfo;
    weekInfo?: WeekInfo;
  };
  // shortcut: engines without week data (Firefox) start on Monday; they only run the dev web build.
  const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
  return (firstDay % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/** The ISO weekdays (1 Mon … 7 Sun) in the locale's week order. */
export function weekdaysInOrder(): number[] {
  const first = weekStartsOn() || 7;
  return Array.from({ length: 7 }, (_, index) => ((first - 1 + index) % 7) + 1);
}

/** An ISO weekday's name (1 Mon … 7 Sun) in the format locale. */
export const weekdayName = (isoDay: number, width: "long" | "short" = "long"): string =>
  // 1 January 2024 was a Monday.
  formatDate(new Date(2024, 0, isoDay), { weekday: width });

/** A country's name (ISO alpha-2 code) from the platform, in the interface language. */
export const countryName = (alpha2: string): string | undefined => regionName(alpha2, currentLanguage());

const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat>(
  kind: "number" | "date",
  locale: string,
  options: object,
  build: () => T,
): T {
  const key = `${kind}|${locale}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key) as T | undefined;
  if (!formatter) formatters.set(key, (formatter = build()));
  return formatter;
}

/**
 * A number, percentage (`style: "percent"`) or amount (`style: "currency"`; see
 * formatMoney below) in the format locale. `locale` is for words that follow
 * the interface language (a unit's name) or a document's (its total in words).
 */
export function formatNumber(
  value: number | null | undefined,
  options: Intl.NumberFormatOptions = {},
  locale = formatLocale(),
): string {
  // Plus 0: a negated nothing is 0, never "-0".
  return numberFormat(options, locale).format(Number.isFinite(value) ? Number(value) + 0 : 0);
}

/** A number with an explicit sign on non-zero values: "+5", "-3", "0". */
export const formatSignedNumber = (
  value: number | null | undefined,
  options: Intl.NumberFormatOptions = {},
  locale = formatLocale(),
): string => formatNumber(value, { signDisplay: "exceptZero", ...options }, locale);

/** A tax rate stored as a percentage (24, 13.5) in the format locale: "24%", "24 %", "13,5 %". */
export const formatTaxRate = (rate: number | null | undefined): string =>
  formatNumber(Number.isFinite(rate) ? Number(rate) / 100 : 0, { style: "percent", maximumFractionDigits: 4 });

/** A typed number field's value; blank or not a number is undefined. */
export function numberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** The number formatter itself, for code that keeps one (charts); ask again after a format change. */
export const numberFormat = (options: Intl.NumberFormatOptions = {}, locale = formatLocale()) => {
  const format = cached("number", locale, options, () => new Intl.NumberFormat(locale, options));
  return isDiscreet() && options.style === "currency" ? hiddenFormat(format) : format;
};

// A date-only value ("2026-11-30") is a calendar date: it reads as that day, never as UTC midnight.
const toDate = (value: Date | string | number | null | undefined) =>
  value instanceof Date
    ? value
    : value == null || value === ""
      ? null
      : new Date(isCalendarDate(value) ? `${value}T00:00:00` : value);

/** A date in digits only, in the locale's order: 25.11.2026, 25/11/2026, 11/25/2026. */
export const NUMERIC_DATE: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" };

/** A chart axis's day and month: "25 Nov 26", "Nov 26". */
export const CHART_DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "2-digit" };
export const CHART_MONTH: Intl.DateTimeFormatOptions = { month: "short", year: "2-digit" };

/** A record's date on a page or in a table: "25 Nov 2026" in the locale's words. */
export const RECORD_DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

/** A record's date and time: "25 Nov 2026, 14:30". */
export const RECORD_DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** A time of day: "14:30". */
export const TIME: Intl.DateTimeFormatOptions = { timeStyle: "short" };

/** A day as a heading, in full: "Wednesday 25 November 2026". */
export const DAY_HEADING: Intl.DateTimeFormatOptions = { dateStyle: "full" };

/** A month as a row's name: "November 2026". */
export const MONTH: Intl.DateTimeFormatOptions = { month: "long", year: "numeric" };

/** A day and month in a list's detail or a range's start: "25 Nov". */
export const DAY_MONTH: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

/** A day in a column or row header: "Wed 25 Nov". */
export const WEEKDAY_DAY: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };

/** A date, time or both (by `options`, a preset above) in the format locale; "—" when there is none. */
export function formatDate(value: Date | string | number | null | undefined, options: Intl.DateTimeFormatOptions = NUMERIC_DATE): string {
  const date = toDate(value);
  if (!date || Number.isNaN(date.getTime())) return "—";
  const locale = formatLocale();
  return cached("date", locale, options, () => new Intl.DateTimeFormat(locale, options)).format(date);
}

/**
 * A length of time in words, in the interface language like other words: whole
 * hours as hours ("2 hours"), anything else in minutes ("45 minutes"). Every
 * displayed duration goes through it.
 */
export function formatDuration(minutes: number, unitDisplay: "long" | "short" | "narrow" = "long"): string {
  const hours = minutes / 60;
  return minutes > 0 && Number.isInteger(hours)
    ? formatNumber(hours, { style: "unit", unit: "hour", unitDisplay }, currentLanguage())
    : formatNumber(minutes, { style: "unit", unit: "minute", unitDisplay }, currentLanguage());
}

/** A file's size, in the interface language like a duration: "312 kB", "4.2 MB". */
export function formatFileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  return kilobytes < 1024
    ? formatNumber(kilobytes, { style: "unit", unit: "kilobyte" }, currentLanguage())
    : formatNumber(kilobytes / 1024, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 }, currentLanguage());
}

/** Worked hours as a figure, parts of an hour included, in the interface language: "7.5h". */
export const formatHours = (hours: number): string => formatNumber(hours, { style: "unit", unit: "hour", unitDisplay: "narrow" }, currentLanguage());

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * DAY_MS],
  ["month", 30 * DAY_MS],
  ["day", DAY_MS],
  ["hour", 60 * MINUTE_MS],
  ["minute", MINUTE_MS],
];

/** How long ago (or ahead) a moment is, in its largest whole unit: "3 days ago" ("12 sec. ago" in the short style); "now" under a second. */
export function formatTimeAgo(value: Date | string | number, now = Date.now(), style: Intl.RelativeTimeFormatStyle = "long"): string {
  const elapsed = (toDate(value)?.getTime() ?? now) - now;
  const [unit, size] = RELATIVE_UNITS.find(([, ms]) => Math.abs(elapsed) >= ms) ?? ["second", 1000];
  const count = Math.trunc(elapsed / size);
  // numeric "auto" says "now", not "0 seconds ago".
  return new Intl.RelativeTimeFormat(formatLocale(), { numeric: count === 0 ? "auto" : "always", style }).format(count, unit);
}

// The business file's own zone (Settings > Business time zone; components take
// it from useBusiness(), context/BusinessContext.tsx) decides what today, this
// month and a business date are. Times still display in the computer's zone.

/** The business date ("YYYY-MM-DD") of a moment in `timeZone`; a date-only value already is one ("" if invalid). */
export function businessDate(value: Date | string | number, timeZone: string): string {
  const date = toDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  return isCalendarDate(value) ? value : dateInTimeZone(timeZone, date);
}

/** Today in the business time zone, "YYYY-MM-DD": the default for every business date. */
export const businessToday = (timeZone: string): string => businessDate(Date.now(), timeZone);

/**
 * Now on the business's clock, as a local Date whose getters read the
 * business's wall-clock time. Scheduling surfaces work in business wall-clock
 * times (an appointment at 09:00 is 09:00 where the business is), so their
 * "now" (the default start, the now line, refusing past slots) is this, never
 * the computer's clock; `new Date()` stays for real instants.
 */
export function businessNow(timeZone: string): Date {
  const { year, month, day, hour, minute, second } = wallClockInTimeZone(timeZone);
  return new Date(year, month - 1, day, hour, minute, second);
}

/** Every IANA time zone this platform knows (its canonical names), for the business time zone picker. */
export const timeZoneNames = (): string[] =>
  Intl.supportedValuesOf("timeZone");

const pad2 = (n: number) => String(n).padStart(2, "0");

/* The picker family's values are wall-clock strings: a date "YYYY-MM-DD", a
   time "HH:mm", a date-time the two joined by "T". These turn them into local
   Dates and back, for calendar arithmetic. "" is no value. */

/** A local Date's day as a date value, "YYYY-MM-DD". */
export const toDateValue = (date: Date): string => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** A local Date's midnight. */
export const startOfLocalDay = (date: Date): Date => {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
};

/** The local midnight `days` calendar days from `date`'s day (a DST change never shifts it off midnight). */
export const addLocalDays = (date: Date, days: number): Date => {
  const day = startOfLocalDay(date);
  day.setDate(day.getDate() + days);
  return day;
};

/** The local midnight starting the week that holds `date`, on the format locale's first day (weekStartsOn). */
export const startOfLocalWeek = (date: Date): Date => addLocalDays(date, -((date.getDay() - weekStartsOn() + 7) % 7));

/** A date value's local midnight, or undefined for "" or a malformed value. */
export const parseDateValue = (value: string | null | undefined): Date | undefined =>
  isCalendarDate(value) ? new Date(`${value}T00:00:00`) : undefined;

/** A local Date as a date-time value, "YYYY-MM-DDTHH:mm". */
export const toDateTimeValue = (date: Date): string => `${toDateValue(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

/** A date-time value as a local Date, or undefined for "" or a malformed value. */
export const parseDateTimeValue = (value: string | null | undefined): Date | undefined => {
  const match = value ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value) : null;
  return match ? new Date(`${match[1]}T${match[2]}:${match[3]}:00`) : undefined;
};

/** The date value ("YYYY-MM-DD") a stored date or timestamp starts with, or "" when it has none. */
export const dateValueOf = (stored: string | null | undefined): string => stored?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "";

/** A stored local date-time (seconds or not) as a date-time value; a day alone, as an agent may save one, is its midnight, as lists show it; "" for none. */
export const dateTimeValueOf = (stored: string | null | undefined): string => {
  const date = parseDateTimeValue(stored && isCalendarDate(stored) ? `${stored}T00:00` : stored);
  return date ? toDateTimeValue(date) : "";
};

/** Today in the business time zone as a local-midnight Date, for date pickers and calendar arithmetic. */
export const businessTodayDate = (timeZone: string): Date => new Date(`${businessToday(timeZone)}T00:00:00`);

/** A date picker's `disabledDates` for a date that cannot be in the future: any day after the business's today. */
export const afterBusinessToday = (timeZone: string) => (day: Date) => day > businessTodayDate(timeZone);

/**
 * An amount in its currency, in the format locale. Every amount on screen takes
 * the business currency (useBusinessCurrency) or its record's own; with
 * none, the amount shows without a currency, never in a made-up one.
 */
export function formatMoney(
  amount: number | null | undefined,
  currencyCode: string | null | undefined,
  options: Pick<Intl.NumberFormatOptions, "signDisplay" | "maximumFractionDigits"> = {},
) {
  const currency = getCurrencyData(currencyCode);
  const digits = currencyDecimals(currencyCode);
  // With a currency, the number formatter hides the amount itself (hiddenFormat).
  if (!currency && isDiscreet()) return hiddenAmount();

  return formatNumber(amount ?? 0, {
    ...(currency ? { style: "currency", currency: currency.code } : {}),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...options,
  });
}

/** An amount with an explicit sign on non-zero values: "+£12.50", "-£3.00", "£0.00". */
export const formatSignedMoney = (
  amount: number | null | undefined,
  currencyCode: string | null | undefined,
): string => formatMoney(amount, currencyCode, { signDisplay: "exceptZero" });

/** What a screen needs for amounts in one currency (useBusinessCurrency): its code, the amount fields' suffix and the formatter. */
export const currencyFormat = (currencyCode: string | null) => ({
  currencyCode,
  currencySuffix: getCurrencyInputSuffix(currencyCode),
  formatAmount: (amount: number | null | undefined) => formatMoney(amount, currencyCode),
});

/** An amount for a CSV cell: a plain number in its currency's decimals, no grouping or symbol, so a spreadsheet reads it as a number. */
export const csvAmount = (amount: number | null | undefined, currencyCode: string | null | undefined): string =>
  (amount ?? 0).toFixed(currencyDecimals(currencyCode));

/**
 * Amounts totalled once per currency and joined, "£120.00 · US$50.25": amounts
 * in different currencies are never added together. With no rows, a zero in
 * `emptyCurrency` (the business currency).
 */
export function formatTotalsByCurrency(
  rows: ReadonlyArray<{ amount: number | null | undefined; currency?: string | null }>,
  emptyCurrency: string | null,
) {
  const totals = sumByCurrency(rows);
  if (totals.length === 0) return formatMoney(0, emptyCurrency);
  return totals.map(({ currency, amount }) => formatMoney(amount, currency)).join(CURRENCY_TOTAL_SEPARATOR);
}
