// Pure derivations behind the metric tiles (ui/metric-tile.tsx): per-day
// series built from rows a page already loaded, and the figure for each of the
// tile's periods. Days are business days (the business time zone decides
// where midnight falls, formats.ts), so a sale at 00:30 counts for the day the
// business is in, not the computer's.

import { businessDate, businessToday } from "@/lib/formats";

/** The periods a tile's switch cycles through, in order. "all" is for a figure that has always been all-time. */
export type MetricPeriod = "all" | "today" | "7d" | "30d";

/** A period that ends today and counts whole days. */
export type DayPeriod = Exclude<MetricPeriod, "all">;

export const METRIC_PERIODS: readonly MetricPeriod[] = ["all", "today", "7d", "30d"];

export const DAY_PERIODS: readonly DayPeriod[] = ["today", "7d", "30d"];

export const PERIOD_DAYS: Record<DayPeriod, number> = { today: 1, "7d": 7, "30d": 30 };

/** How many days a series holds: the longest period and the one before it. */
export const SERIES_DAYS = 60;

const DAY_MS = 86_400_000;

/** The last `days` business dates ("YYYY-MM-DD"), oldest first, ending on `today`. */
export function lastDayKeys(days: number, today = businessToday()): string[] {
  return Array.from({ length: days }, (_, index) => addDays(today, index - (days - 1)));
}

type DateLike = string | number | Date | null | undefined;

/** The business date `days` after (or before, negative) a "YYYY-MM-DD" key. */
export function addDays(key: string, days: number): string {
  // Arithmetic on the key itself (read as UTC, where no day is 23 or 25 hours), not on a moment.
  const day = new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
}

/**
 * One total per business day over the last `days` days, oldest first: each
 * row adds `valueOf(row)` (1 by default, a count) to the day `dateOf(row)`
 * falls on. Rows without a date, outside the window or with a value that is
 * not a number add nothing.
 */
export function dailySeries<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  valueOf: (row: T) => number = () => 1,
  days = SERIES_DAYS,
  today = businessToday(),
): number[] {
  const keys = lastDayKeys(days, today);
  const position = new Map(keys.map((key, index) => [key, index]));
  const series = new Array<number>(days).fill(0);
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const index = position.get(businessDate(date));
    if (index === undefined) continue;
    const value = valueOf(row);
    if (Number.isFinite(value)) series[index] += value;
  }
  return series;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/**
 * A period's figure from a daily series (at least twice the period long):
 * `current` is the sum of its last days, `previous` the sum of the same number
 * of days before them, and `window` the days a tile draws (a week for today,
 * so today's bar has days to stand against).
 */
export function periodFigures(series: readonly number[], period: DayPeriod) {
  const days = PERIOD_DAYS[period];
  return {
    current: sum(series.slice(-days)),
    previous: sum(series.slice(-2 * days, -days)),
    window: series.slice(-Math.max(days, 7)),
  };
}

/** Whether a business date falls within a period that ends today. */
export function inPeriod(date: DateLike, period: DayPeriod, today = businessToday()): boolean {
  if (date === null || date === undefined || date === "") return false;
  const key = businessDate(date);
  return key !== "" && key <= today && key >= lastDayKeys(PERIOD_DAYS[period], today)[0];
}

/**
 * A running level per business day over the last `days` days, oldest first:
 * how many rows (or how much of `valueOf`) had started by the end of each day.
 * Rows dated before the window count from its first day; undated rows never.
 */
export function cumulativeSeries<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  valueOf: (row: T) => number = () => 1,
  days = 30,
  today = businessToday(),
): number[] {
  const first = lastDayKeys(days, today)[0];
  let level = 0;
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const key = businessDate(date);
    const value = valueOf(row);
    if (key !== "" && key < first && Number.isFinite(value)) level += value;
  }
  return dailySeries(rows, dateOf, valueOf, days, today).map((value) => (level += value));
}

/** The days of the current month so far, as a slice of a daily series ending today. */
export function monthToDate(series: readonly number[], today = businessToday()): number[] {
  return series.slice(-Number(today.slice(8, 10)));
}

/** One total per month, oldest first, from the month of the first dated row to this one. */
export function monthlySeries<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  valueOf: (row: T) => number = () => 1,
  today = businessToday(),
): number[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const month = businessDate(date).slice(0, 7);
    const value = valueOf(row);
    if (month && Number.isFinite(value)) totals.set(month, (totals.get(month) ?? 0) + value);
  }
  const first = [...totals.keys()].sort()[0];
  if (!first) return [];
  const series: number[] = [];
  let [year, month] = first.split("-").map(Number);
  const end = today.slice(0, 7);
  for (let key = first; key <= end; ) {
    series.push(totals.get(key) ?? 0);
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
    key = `${year}-${String(month).padStart(2, "0")}`;
  }
  return series;
}
