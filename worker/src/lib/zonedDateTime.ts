const LOCAL_DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;
const OFFSET_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

function partsAt(epochMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(epochMs));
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
 * Convert a browser-style local date/time into the corresponding UTC instant.
 * Explicit-offset values are respected as-is. The iterative conversion also
 * handles daylight-saving offsets without relying on the Worker's own zone.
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
    : new Date(start.getTime() + args.durationMinutes * 60_000);
  if (!end || end.getTime() <= start.getTime()) return null;
  return { start, end };
}
