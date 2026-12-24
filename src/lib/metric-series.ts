// Pure derivations behind the metric tiles (ui/metric-tile.tsx): per-day
// series built from rows a page already loaded, and the figure for each of the
// tile's periods. Days are business days (the business time zone decides
// where midnight falls, formats.ts), so a sale at 00:30 counts for the day the
// business is in, not the computer's.

import { DATE_PERIODS } from "@/lib/date-periods";
import { businessDate, businessToday, weekStartsOn } from "@/lib/formats";
import { addDays, calendarWeek, daysBetween } from "@/shared/business-dates";
import { dueThisWeek } from "@/shared/schedule";
import type { AppointmentStatus } from "@/shared/vocabularies";

/** The periods a tile's switch cycles through, in order. "all" is for a figure that has always been all-time. */
export type MetricPeriod = "all" | "today" | "7d" | "30d";

/** A period that ends today and counts whole days. */
export type DayPeriod = Exclude<MetricPeriod, "all">;

export const METRIC_PERIODS: readonly MetricPeriod[] = ["all", "today", "7d", "30d"];

export const DAY_PERIODS: readonly DayPeriod[] = ["today", "7d", "30d"];


/** How many days a series holds: the longest period and the one before it. */
const SERIES_DAYS = 60;

/** How many days a running level (cumulativeSeries) covers by default; a tile's hint names the same number. */
export const METRIC_SERIES_DAYS = 30;

/** The last `days` business dates ("YYYY-MM-DD"), oldest first, ending on `today`. */
export function lastDayKeys(days: number, today: string): string[] {
  return Array.from({ length: days }, (_, index) => addDays(today, index - (days - 1)));
}

type DateLike = string | number | Date | null | undefined;

/**
 * Which days a series covers: `days` business days in `timeZone` ending on
 * `end` (today by default), each row adding `value(row)` (1, a count, by default).
 */
export type SeriesWindow<T> = { timeZone: string; value?: (row: T) => number; days?: number; end?: string };

/**
 * One total per business day over the last `days` days, oldest first: each
 * row adds `value(row)` (1 by default, a count) to the day `dateOf(row)`
 * falls on. Rows without a date, outside the window or with a value that is
 * not a number add nothing.
 */
export function dailySeries<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  { timeZone, value: valueOf = () => 1, days = SERIES_DAYS, end = businessToday(timeZone) }: SeriesWindow<T>,
): number[] {
  const keys = lastDayKeys(days, end);
  const position = new Map(keys.map((key, index) => [key, index]));
  const series = new Array<number>(days).fill(0);
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const index = position.get(businessDate(date, timeZone));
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
  const days = DATE_PERIODS[period].days;
  return {
    current: sum(series.slice(-days)),
    previous: sum(series.slice(-2 * days, -days)),
    window: series.slice(-Math.max(days, 7)),
  };
}

/**
 * A running level per business day over the last `days` days, oldest first:
 * how many rows (or how much of `value`) had started by the end of each day.
 * Rows dated before the window count from its first day; undated rows never.
 */
export function cumulativeSeries<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  { timeZone, value: valueOf = () => 1, days = METRIC_SERIES_DAYS, end = businessToday(timeZone) }: SeriesWindow<T>,
): number[] {
  const first = lastDayKeys(days, end)[0];
  let level = 0;
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const key = businessDate(date, timeZone);
    const value = valueOf(row);
    if (key !== "" && key < first && Number.isFinite(value)) level += value;
  }
  return dailySeries(rows, dateOf, { timeZone, value: valueOf, days, end }).map((value) => (level += value));
}

/** The days of the current month so far, as a slice of a daily series ending today. */
export function monthToDate(series: readonly number[], today: string): number[] {
  return series.slice(-Number(today.slice(8, 10)));
}

/** One total per month, oldest first, from the month of the first dated row to this one. */
export function monthlySeries<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  { timeZone, value: valueOf = () => 1, end = businessToday(timeZone) }: Omit<SeriesWindow<T>, "days">,
): number[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const month = businessDate(date, timeZone).slice(0, 7);
    const value = valueOf(row);
    if (month && Number.isFinite(value)) totals.set(month, (totals.get(month) ?? 0) + value);
  }
  const first = [...totals.keys()].sort()[0];
  if (!first) return [];
  const series: number[] = [];
  let [year, month] = first.split("-").map(Number);
  const last = end.slice(0, 7);
  for (let key = first; key <= last; ) {
    series.push(totals.get(key) ?? 0);
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
    key = `${year}-${String(month).padStart(2, "0")}`;
  }
  return series;
}

/**
 * One total per business day that has rows, oldest first: a chart's points
 * over a record's whole history, where empty days are left out.
 */
export function dayTotals<T>(
  rows: readonly T[],
  dateOf: (row: T) => DateLike,
  { timeZone, value: valueOf = () => 1 }: Pick<SeriesWindow<T>, "timeZone" | "value">,
): { day: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const date = dateOf(row);
    if (date === null || date === undefined || date === "") continue;
    const day = businessDate(date, timeZone);
    const value = valueOf(row);
    if (day && Number.isFinite(value)) totals.set(day, (totals.get(day) ?? 0) + value);
  }
  return [...totals].sort(([left], [right]) => left.localeCompare(right)).map(([day, total]) => ({ day, total }));
}

/**
 * The bars of a 'This week' tile: one per day of the calendar week holding
 * today (from the window's first weekday), counting the appointments the
 * service counts for the tile (dueThisWeek), and today's index.
 */
export function thisWeekBars(
  appointments: readonly { scheduledStart?: string | null; status: AppointmentStatus }[],
  timeZone: string,
): { values: number[]; current: number } {
  const today = businessToday(timeZone);
  const { start } = calendarWeek(today, weekStartsOn());
  const due = dueThisWeek(appointments, today, weekStartsOn());
  return {
    values: dailySeries(due, (appointment) => appointment.scheduledStart?.slice(0, 10), { timeZone, days: 7, end: addDays(start, 6) }),
    current: daysBetween(start, today),
  };
}
