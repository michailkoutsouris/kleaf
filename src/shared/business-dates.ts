/** A calendar date as stored and sent: "YYYY-MM-DD", nothing after it. */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isCalendarDate = (value: unknown): value is string => typeof value === "string" && DATE_RE.test(value);

export const MINUTE_MS = 60_000;
/** A clock day; day differences between calendar dates go through daysBetween, which no DST change can skew. */
export const DAY_MS = 24 * 60 * MINUTE_MS;

const LOCAL_DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;
const OFFSET_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

// One formatter per zone: building one costs far more than using it, and a report buckets every row.
const formatters = new Map<string, Intl.DateTimeFormat>();

function partsAt(epochMs: number, timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(new Date(epochMs));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? Number.NaN);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

/**
 * A local date/time ("YYYY-MM-DDTHH:mm") on the clock in `timeZone` as its UTC
 * instant; a value with an explicit offset is taken as it is. The iterative
 * conversion handles daylight-saving changes without relying on the
 * computer's own zone.
 */
export function zonedDateTimeToUtc(
  value: string,
  timeZone: string,
): Date | null {
  const trimmed = value.trim();
  if (OFFSET_RE.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  const match = LOCAL_DATE_TIME_RE.exec(trimmed);
  if (!match) return null;
  const desired = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6] ?? 0),
  };
  const desiredAsUtc = Date.UTC(
    desired.year,
    desired.month - 1,
    desired.day,
    desired.hour,
    desired.minute,
    desired.second,
  );

  let guess = desiredAsUtc;
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const actual = partsAt(guess, timeZone);
      const actualAsUtc = Date.UTC(
        actual.year,
        actual.month - 1,
        actual.day,
        actual.hour,
        actual.minute,
        actual.second,
      );
      const correction = desiredAsUtc - actualAsUtc;
      if (correction === 0) break;
      guess += correction;
    }
    const verified = partsAt(guess, timeZone);
    if (
      verified.year !== desired.year ||
      verified.month !== desired.month ||
      verified.day !== desired.day ||
      verified.hour !== desired.hour ||
      verified.minute !== desired.minute
    ) {
      return null;
    }
    return new Date(guess);
  } catch {
    return null;
  }
}

export function appointmentUtcRange(args: {
  scheduledStart: string;
  scheduledEnd?: string | null;
  durationMinutes: number;
  timeZone: string;
}) {
  const start = zonedDateTimeToUtc(args.scheduledStart, args.timeZone);
  if (!start) return null;
  const end = args.scheduledEnd
    ? zonedDateTimeToUtc(args.scheduledEnd, args.timeZone)
    : new Date(start.getTime() + args.durationMinutes * MINUTE_MS);
  if (!end || end.getTime() <= start.getTime()) return null;
  return { start, end };
}

// A business file's settings hold one IANA zone that decides what "today",
// this month and a business document's date are (Settings > Business time
// zone). These helpers work out dates in it; nothing else in the handlers
// reads the clock as a UTC calendar day.

/** The computer's IANA time zone: what a new business file starts with. */
export const computerTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** True for a time zone this platform knows (an IANA name or an alias of one). */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The calendar date ("YYYY-MM-DD") of a moment in `timeZone`; now by default. */
export function dateInTimeZone(timeZone: string, at: Date | number = Date.now()): string {
  const { year, month, day } = partsAt(typeof at === "number" ? at : at.getTime(), timeZone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** A moment as a record holds one, the date and time on the clock in `timeZone` with no zone in it ("YYYY-MM-DDTHH:MM"). */
export function dateTimeInTimeZone(timeZone: string, at: Date): string {
  const { hour, minute } = partsAt(at.getTime(), timeZone);
  return `${dateInTimeZone(timeZone, at)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** A moment on the clock in `timeZone` (year, month 1-12, day, hour, minute, second); now by default. */
export const wallClockInTimeZone = (timeZone: string, at: number = Date.now()) => partsAt(at, timeZone);

/** The hour (0-23) of a moment on the clock in `timeZone`; now by default. */
export const hourInTimeZone = (timeZone: string, at: number = Date.now()): number => partsAt(at, timeZone).hour;

/**
 * The moment (epoch ms) a calendar date's day starts in `timeZone`: its
 * midnight, or its first hour where a DST change skips midnight. NaN for a
 * malformed date. Reporting periods run from one of these to the next.
 */
export function startOfDayInTimeZone(date: string, timeZone: string): number {
  const start = zonedDateTimeToUtc(`${date}T00:00`, timeZone) ?? zonedDateTimeToUtc(`${date}T01:00`, timeZone);
  return start?.getTime() ?? Number.NaN;
}

/** A calendar date ("YYYY-MM-DD") moved by whole days: calendar arithmetic, with no clock or time zone in it. */
export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return dateInTimeZone("UTC", at);
}

/** Whole days from one calendar date to another ("YYYY-MM-DD"), negative when `to` is earlier; no clock, so a DST change never adds a day. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** A stay's nights, check-in to check-out: at least one, so a same-day stay counts as a night. */
export const stayNights = (checkIn: string, checkOut: string): number => Math.max(1, daysBetween(checkIn, checkOut));

/** A wall-clock date or date-time as if it were UTC, so a day is always 24 hours (no daylight-saving change in between). */
const wallClockMs = (value: string) =>
  zonedDateTimeToUtc(isCalendarDate(value) ? `${value}T00:00` : value, "UTC")?.getTime() ?? Number.NaN;

/** The days a rental is charged for, pickup to return, rounded up: at least one. */
export function rentalDays(pickup: string, returned: string): number {
  const length = wallClockMs(returned) - wallClockMs(pickup);
  return length > 0 ? Math.ceil(length / DAY_MS) : 1;
}

/**
 * The calendar week holding a date: its first day (the weekday `weekStartsOn`,
 * 0 Sunday to 6 Saturday, as Date.getDay counts) and the first day of the next.
 */
export function calendarWeek(date: string, weekStartsOn: number): { start: string; end: string } {
  const start = addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() - weekStartsOn + 7) % 7));
  return { start, end: addDays(start, 7) };
}

/**
 * A calendar date moved by whole months, kept in the target month: 31 January
 * + 1 month is 28 (or 29) February, never a day in March.
 */
export function addMonths(date: string, months: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  const day = at.getUTCDate();
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  at.setUTCDate(Math.min(day, lastDay));
  return dateInTimeZone("UTC", at);
}
