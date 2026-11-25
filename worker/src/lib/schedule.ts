// The internal appointment schedule's rules and slot engine (pure). The rules
// live in the business file's settings (settings.data.schedule) and are saved
// by settings.updateScheduleSettings; slot times are wall-clock times in the
// business time zone. Working hours belong to each staff member; the
// business's weekly hours, special hours and closures are their fallback.
import { zonedDateTimeToUtc } from "./zonedDateTime";

export interface DayHours {
  open: boolean;
  from: string; // HH:MM
  to: string; // HH:MM
}

/** Time off for some staff members: a one-off range, or a weekly or monthly repeat inside it; all day or by hours. */
export interface StaffClosureRule {
  id: string;
  staffIds: string[];
  dateFrom: string;
  dateTo: string;
  allDay: boolean;
  start: string;
  end: string;
  recurrence: "none" | "weekly" | "monthly";
  weekdays?: number[];
  label?: string;
}

export interface ScheduleSettings {
  slotMinutes: number;
  bufferMinutes: number;
  backToBack: "off" | "on" | "only";
  durationMode: "exact" | "round";
  anchorMode: "clock" | "open";
  staffClosures: StaffClosureRule[];
  closures: string[];
  recurringClosures: Array<{ monthDay: string; label?: string }>;
  specialHours: Record<string, DayHours>;
  /** ISO weekday 1 (Mon) … 7 (Sun). */
  hours: Record<string, DayHours>;
}

export const DEFAULT_OPENING_HOURS: Record<string, DayHours> = {
  "1": { open: true, from: "09:00", to: "17:00" },
  "2": { open: true, from: "09:00", to: "17:00" },
  "3": { open: true, from: "09:00", to: "17:00" },
  "4": { open: true, from: "09:00", to: "17:00" },
  "5": { open: true, from: "09:00", to: "17:00" },
  "6": { open: false, from: "09:00", to: "14:00" },
  "7": { open: false, from: "09:00", to: "14:00" },
};

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The schedule rules saved in a settings row, with the defaults for anything not saved. */
export function readScheduleSettings(row: { data?: unknown } | null): ScheduleSettings {
  const s = ((row?.data ?? {}) as { schedule?: Partial<ScheduleSettings> }).schedule ?? {};
  return {
    slotMinutes: Number(s.slotMinutes) >= 5 ? Number(s.slotMinutes) : 30,
    bufferMinutes: Number(s.bufferMinutes) >= 0 ? Math.min(120, Math.trunc(Number(s.bufferMinutes))) : 0,
    backToBack: ["off", "on", "only"].includes(String(s.backToBack)) ? (s.backToBack as ScheduleSettings["backToBack"]) : "on",
    durationMode: s.durationMode === "round" ? "round" : "exact",
    anchorMode: s.anchorMode === "open" ? "open" : "clock",
    staffClosures: Array.isArray(s.staffClosures)
      ? s.staffClosures.filter(
          (rule): rule is StaffClosureRule =>
            Boolean(rule) &&
            typeof rule === "object" &&
            typeof rule.id === "string" &&
            Array.isArray(rule.staffIds) &&
            DATE_RE.test(rule.dateFrom) &&
            DATE_RE.test(rule.dateTo),
        )
      : [],
    closures: Array.isArray(s.closures) ? s.closures.filter((date): date is string => typeof date === "string") : [],
    recurringClosures: Array.isArray(s.recurringClosures)
      ? s.recurringClosures.filter(
          (item): item is { monthDay: string; label?: string } =>
            Boolean(item) && typeof item === "object" && /^\d{2}-\d{2}$/.test(String(item.monthDay)),
        )
      : [],
    specialHours: s.specialHours && typeof s.specialHours === "object" ? s.specialHours : {},
    hours: { ...DEFAULT_OPENING_HOURS, ...(s.hours ?? {}) },
  };
}

// ── slot engine ─────────────────────────────────────────────────────────────

export const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const toHHMM = (min: number): string =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export interface ExistingAppointment {
  /** "YYYY-MM-DDTHH:MM…" wall-clock time in the business time zone (how appointments are stored). */
  scheduledStart: string;
  scheduledEnd: string | null;
}

/** ISO weekday (1=Mon … 7=Sun) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Free slot starts (HH:MM) for one day: generated from the day's opening
 *  hours every slotMinutes, minus slots where overlapping appointments reach
 *  capacity, minus anything starting before `notBeforeMs` in `timeZone`. */
export function computeDaySlots(args: {
  date: string;
  day: DayHours;
  slotMinutes: number;
  capacity: number;
  appointments: ExistingAppointment[];
  /** epoch-ms floor: slots starting before this are gone. */
  notBeforeMs: number;
  /** The business time zone the wall-clock slots are in. */
  timeZone: string;
  durationMinutes?: number;
  bufferMinutes?: number;
  anchorMode?: "clock" | "open";
  backToBack?: "off" | "on" | "only";
}): string[] {
  if (!args.day.open) return [];
  const openMin = toMin(args.day.from);
  const closeMin = toMin(args.day.to);
  if (!(closeMin > openMin)) return [];

  // Existing appointments on this date as [startMin, endMin) intervals.
  const durationMinutes = Math.max(5, args.durationMinutes ?? args.slotMinutes);
  const bufferMinutes = Math.max(0, args.bufferMinutes ?? 0);
  const busy: Array<[number, number]> = [];
  for (const appt of args.appointments) {
    if (!appt.scheduledStart.startsWith(args.date)) continue;
    const startHHMM = appt.scheduledStart.slice(11, 16);
    if (!/^\d{2}:\d{2}$/.test(startHHMM)) continue;
    const start = toMin(startHHMM);
    let end = start + args.slotMinutes;
    if (appt.scheduledEnd && appt.scheduledEnd.startsWith(args.date)) {
      const endHHMM = appt.scheduledEnd.slice(11, 16);
      if (/^\d{2}:\d{2}$/.test(endHHMM) && toMin(endHHMM) > start) end = toMin(endHHMM);
    }
    busy.push([start - bufferMinutes, end + bufferMinutes]);
  }

  const slots: string[] = [];
  const firstStart =
    args.anchorMode === "clock" ? Math.ceil(openMin / args.slotMinutes) * args.slotMinutes : openMin;
  const starts: number[] = [];
  for (let start = firstStart; start + durationMinutes <= closeMin; start += args.slotMinutes) starts.push(start);
  // Back-to-back on (or only): a booking may also start the moment another one (and its buffer) ends, off the grid.
  if (args.backToBack !== "off") {
    for (const [, bEnd] of busy) if (bEnd >= openMin && bEnd + durationMinutes <= closeMin) starts.push(bEnd);
  }
  for (const start of [...new Set(starts)].sort((a, b) => a - b)) {
    const end = start + durationMinutes;
    const slotStartMs = zonedDateTimeToUtc(`${args.date}T${toHHMM(start)}`, args.timeZone)?.getTime() ?? Number.NaN;
    if (!(slotStartMs >= args.notBeforeMs)) continue;
    const overlapping = busy.filter(([bStart, bEnd]) => bStart < end && bEnd > start).length;
    if (overlapping >= args.capacity) continue;
    if (
      args.backToBack === "only" &&
      busy.length > 0 &&
      !busy.some(([bStart, bEnd]) => bStart === end || bEnd === start)
    ) {
      continue;
    }
    slots.push(toHHMM(start));
  }
  return slots;
}

/** A staff member's hours for one day (their weekly hours or a dated override), on the business's hours as fallback. */
export function staffDayHours(raw: unknown, fallback: DayHours): DayHours {
  const day = (raw ?? {}) as Record<string, unknown>;
  return {
    open: day.enabled === undefined ? fallback.open : day.enabled === true,
    from: typeof day.start === "string" && TIME_RE.test(day.start) ? day.start : fallback.from,
    to: typeof day.end === "string" && TIME_RE.test(day.end) ? day.end : fallback.to,
  };
}

/** A service's duration, rounded up to the slot interval when the schedule says so. */
export function roundedServiceDuration(duration: number, schedule: ScheduleSettings): number {
  const safe = Math.max(5, Math.trunc(duration || schedule.slotMinutes));
  return schedule.durationMode === "round" ? Math.ceil(safe / schedule.slotMinutes) * schedule.slotMinutes : safe;
}

export function serviceForStaff<
  T extends { id: string; durationMinutes: number; price: number },
  S extends {
    serviceOverrides?: Record<string, { durationMinutes?: number | null; price?: number | null }>;
  },
>(service: T, staff: S): T {
  const override = staff.serviceOverrides?.[service.id];
  return {
    ...service,
    durationMinutes:
      Number(override?.durationMinutes) >= 5
        ? Math.min(1440, Math.trunc(Number(override?.durationMinutes)))
        : service.durationMinutes,
    price: Number(override?.price) >= 0 && override?.price != null ? Number(override.price) : service.price,
  };
}

export function staffClosureApplies(rule: StaffClosureRule, date: string, staffId: string): boolean {
  if (!rule.staffIds.includes(staffId)) return false;
  if (date < rule.dateFrom || date > rule.dateTo) return false;
  if (rule.recurrence === "weekly") return (rule.weekdays ?? []).includes(isoWeekday(date));
  if (rule.recurrence === "monthly") return date.slice(8) === rule.dateFrom.slice(8);
  return true;
}

/** The staff closure rule that keeps `staffId` off between two minutes of `date`, if any. */
export function blockingStaffClosure(
  rules: StaffClosureRule[],
  staffId: string,
  date: string,
  startMin: number,
  endMin: number,
): StaffClosureRule | undefined {
  return rules.find(
    (rule) =>
      staffClosureApplies(rule, date, staffId) &&
      (rule.allDay || (TIME_RE.test(rule.start) && TIME_RE.test(rule.end) && toMin(rule.start) < endMin && toMin(rule.end) > startMin)),
  );
}
