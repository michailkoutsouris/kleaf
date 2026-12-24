// How a record repeats, for calendar events and staff availability alike: one
// rule shape, one set of frequencies and one set of limits, checked the same
// way by the window's forms and the local service.
import { addDays, addMonths, daysBetween, isCalendarDate } from "./business-dates";
import { RECURRENCE_FREQUENCIES } from "./vocabularies";
import { isEnumValue, type EnumValue } from "./vocabulary";

export type RecurrenceFrequency = EnumValue<typeof RECURRENCE_FREQUENCIES>;

/** Every `interval` days/weeks/months/years from the first date, until a date or for `count` times (or for ever). */
export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  /** The last date ("YYYY-MM-DD") a repeat may start on. */
  until?: string;
  count?: number;
  /** ISO weekdays (1 Mon … 7 Sun) a weekly rule repeats on; the first date's weekday when left out. */
  weekdays?: number[];
}

export const RECURRENCE_LIMITS = {
  interval: { min: 1, max: 365 },
  count: { min: 1, max: 500, initial: 10 },
} as const;

const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  Math.min(max, Math.max(min, Math.floor(Number(value) || fallback)));

/** A rule within the limits, or undefined for anything that is not one. */
export function normalizeRecurrence(value: unknown): RecurrenceRule | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  if (!isEnumValue(RECURRENCE_FREQUENCIES, raw.frequency)) return undefined;
  const rule: RecurrenceRule = { frequency: raw.frequency, interval: clamp(raw.interval, RECURRENCE_LIMITS.interval, 1) };
  if (typeof raw.until === "string" && isCalendarDate(raw.until.slice(0, 10))) rule.until = raw.until.slice(0, 10);
  if (raw.count != null && raw.count !== "") rule.count = clamp(raw.count, RECURRENCE_LIMITS.count, 1);
  if (rule.frequency === "weekly" && Array.isArray(raw.weekdays)) {
    const weekdays = [...new Set(raw.weekdays.map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))].sort();
    if (weekdays.length > 0) rule.weekdays = weekdays;
  }
  return rule;
}

/** ISO weekday (1 Mon … 7 Sun) of a "YYYY-MM-DD" date. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

const lastDayOfMonth = (date: string) =>
  new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();

/** Whether the rule's pattern lands on `date`, counting from `first` (limits aside). */
function patternHits(rule: RecurrenceRule, first: string, date: string): boolean {
  const days = daysBetween(first, date);
  if (rule.frequency === "daily") return days % rule.interval === 0;
  if (rule.frequency === "weekly") {
    const weekdays = rule.weekdays?.length ? rule.weekdays : [isoWeekday(first)];
    // Whole weeks between the Mondays of the two dates.
    const weeks = (days - isoWeekday(date) + isoWeekday(first)) / 7;
    return weekdays.includes(isoWeekday(date)) && weeks % rule.interval === 0;
  }
  const months = (Number(date.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(first.slice(5, 7));
  // The 31st repeats on a shorter month's last day.
  const day = Math.min(Number(first.slice(8, 10)), lastDayOfMonth(date));
  if (Number(date.slice(8, 10)) !== day) return false;
  if (rule.frequency === "monthly") return months % rule.interval === 0;
  return months % 12 === 0 && (months / 12) % rule.interval === 0;
}

/** Whether a repeat of `rule`, first on `first`, starts on `date`. */
export function recurrenceOccursOn(rule: RecurrenceRule, first: string, date: string): boolean {
  if (date < first || (rule.until && date > rule.until) || !patternHits(rule, first, date)) return false;
  if (!rule.count) return true;
  return expandRecurrence(rule, first, { through: date, max: rule.count }).includes(date);
}

/**
 * The occurrence dates ("YYYY-MM-DD") of `rule` starting from `first`,
 * honouring `weekdays`, `until`, `count` and an optional inclusive `through`
 * cap; the first 500 of a rule that has none of them. Produces the exact dates `recurrenceOccursOn` accepts.
 */
export function expandRecurrence(
  rule: RecurrenceRule,
  first: string,
  { through, max }: { through?: string; max?: number } = {},
): string[] {
  const stopAt = rule.until && through ? (rule.until < through ? rule.until : through) : (rule.until ?? through);
  // An endless rule runs up to `stopAt`; only one with nothing to stop it takes the general limit.
  const limit = Math.min(rule.count ?? Infinity, max ?? (stopAt ? Infinity : RECURRENCE_LIMITS.count.max));
  const dates: string[] = [];
  if (rule.frequency === "weekly" && rule.weekdays?.length) {
    const weekdays = [...new Set(rule.weekdays)].sort((a, b) => a - b);
    const week0Monday = addDays(first, -(isoWeekday(first) - 1));
    for (let week = 0; dates.length < limit; week += 1) {
      const monday = addDays(week0Monday, week * rule.interval * 7);
      if (stopAt && monday > stopAt) break;
      for (const weekday of weekdays) {
        const day = addDays(monday, weekday - 1);
        if (day < first) continue;
        if (stopAt && day > stopAt) return dates;
        dates.push(day);
        if (dates.length >= limit) return dates;
      }
    }
    return dates;
  }
  for (let i = 0; i < limit; i += 1) {
    const day = nthRecurrenceDate(rule, first, i);
    if (stopAt && day > stopAt) break;
    dates.push(day);
  }
  return dates;
}

/**
 * The date of the `n`th repeat (0 is `first`) of a rule without weekdays,
 * stepped from `first` each time so a month-end start stays at month end:
 * the dates `recurrenceOccursOn` accepts, limits aside.
 */
export function nthRecurrenceDate(rule: RecurrenceRule, first: string, n: number): string {
  const steps = n * rule.interval;
  if (rule.frequency === "daily") return addDays(first, steps);
  if (rule.frequency === "weekly") return addDays(first, steps * 7);
  return addMonths(first, rule.frequency === "monthly" ? steps : steps * 12);
}

/** What a new recurring expense repeats by when no rule is given: once a month. */
export const DEFAULT_RECURRING_EXPENSE_RECURRENCE: RecurrenceRule = { frequency: "monthly", interval: 1 };

/** How many days ahead a recurring expense counts as due (Needs attention and the Expenses panel). */
const RECURRING_DUE_HORIZON_DAYS = 7;

/** Whether an active recurring expense is due now or within the horizon. Inactive ones are never due. */
export const isRecurringExpenseDue = (
  expense: { isActive?: boolean | null; nextDueDate: string },
  today: string,
): boolean => expense.isActive !== false && expense.nextDueDate <= addDays(today, RECURRING_DUE_HORIZON_DAYS);
