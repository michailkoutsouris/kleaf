// The internal appointment schedule's rules and slot engine, for the window
// and the local service alike. The rules live in the business file's settings
// (settings.data.schedule) and are saved by settings.updateScheduleSettings;
// slot times are wall-clock times in the business time zone. Working hours
// belong to each staff member; the business's weekly hours, special hours and
// closures are their fallback. A staff member's time off and one-day hours are
// the availability entries for them (staffAvailability.*: theirs, shared or
// everyone's), read through staffDay below, here and in the window.
import { calendarWeek } from "./business-dates";
import { isoWeekday, recurrenceOccursOn, type RecurrenceRule } from "./recurrence";
import { defineEnum, isEnumValue, type EnumValue } from "./vocabulary";
import { FREEING_APPOINTMENT_STATUSES, UPCOMING_APPOINTMENT_STATUSES, type AppointmentStatus, type STAFF_AVAILABILITY_KINDS } from "./vocabularies";

export { isoWeekday };

/** How many days ahead the staff page looks for contracts that end (its tile and its hint). */
export const CONTRACT_ENDING_DAYS = 30;

/**
 * THE hours of one day, for the business's opening hours and a staff
 * member's working hours alike: open or not, from and to (HH:MM), and a break
 * when both ends are set.
 */
export interface DayHours {
  open: boolean;
  from: string;
  to: string;
  breakFrom?: string | null;
  breakTo?: string | null;
}

/** The keys of a week of hours: ISO weekdays, "1" (Monday) to "7" (Sunday). */
export const WEEKDAY_KEYS = ["1", "2", "3", "4", "5", "6", "7"] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];
/** A week of hours by ISO weekday; a missing day follows the business's hours. */
export type WeekHours = Partial<Record<WeekdayKey, DayHours>>;

/** Whether a booking may start right as another ends (and nowhere else, for "only"). */
export const BACK_TO_BACK_MODES = defineEnum({
  off: { label: "Avoid" },
  on: { label: "Allow" },
  only: { label: "Only back-to-back" },
});
/** A service's length as it is, or rounded up to the slot interval. */
export const DURATION_MODES = defineEnum({
  exact: { label: "Exact duration" },
  round: { label: "Round up to slot" },
});
/** Where the slot grid starts: on the clock, or at the staff member's shift start. */
export const ANCHOR_MODES = defineEnum({
  clock: { label: "Clock" },
  open: { label: "Staff shift start" },
});
/** The slot interval and the buffer between bookings, in minutes. */
export const SCHEDULE_LIMITS = {
  slotMinutes: { min: 5, max: 240, step: 5 },
  bufferMinutes: { min: 0, max: 120, step: 5 },
} as const;
/** A yearly closure's day, MM-DD. */
export const MONTH_DAY_RE = /^\d{2}-\d{2}$/;

export interface ScheduleSettings {
  slotMinutes: number;
  bufferMinutes: number;
  backToBack: EnumValue<typeof BACK_TO_BACK_MODES>;
  durationMode: EnumValue<typeof DURATION_MODES>;
  anchorMode: EnumValue<typeof ANCHOR_MODES>;
  closures: string[];
  recurringClosures: Array<{ monthDay: string; label?: string }>;
  specialHours: Record<string, DayHours>;
  hours: Record<WeekdayKey, DayHours>;
}

export const DEFAULT_OPENING_HOURS: Record<WeekdayKey, DayHours> = {
  "1": { open: true, from: "09:00", to: "17:00" },
  "2": { open: true, from: "09:00", to: "17:00" },
  "3": { open: true, from: "09:00", to: "17:00" },
  "4": { open: true, from: "09:00", to: "17:00" },
  "5": { open: true, from: "09:00", to: "17:00" },
  "6": { open: false, from: "09:00", to: "14:00" },
  "7": { open: false, from: "09:00", to: "14:00" },
};

/** A new business's slot interval, and an appointment's length when nothing else gives one. */
export const DEFAULT_SLOT_MINUTES = 30;
export const DEFAULT_APPOINTMENT_MINUTES = 30;
/** A shift's break: 30 minutes unless changed, at most 12 hours. */
export const SHIFT_BREAK_MINUTES = { default: 30, max: 720 } as const;
/** An appointment lasts 5 minutes to a day. */
export const APPOINTMENT_MINUTES = { min: 5, max: 1440 } as const;

/** A duration in whole minutes within APPOINTMENT_MINUTES; undefined for anything under the minimum or not a number. */
export const appointmentMinutes = (value: unknown): number | undefined =>
  Number(value) >= APPOINTMENT_MINUTES.min ? Math.min(APPOINTMENT_MINUTES.max, Math.trunc(Number(value))) : undefined;

/** The slot interval: a multiple of its step within SCHEDULE_LIMITS. */
export function normalizeSlotMinutes(value: number): number {
  const { min, max, step } = SCHEDULE_LIMITS.slotMinutes;
  const finite = Number.isFinite(value) ? value : DEFAULT_SLOT_MINUTES;
  return Math.min(max, Math.max(min, Math.ceil(finite / step) * step));
}

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The schedule rules saved in a settings row, with the defaults for anything not saved. */
export function readScheduleSettings(row: { data?: unknown } | null): ScheduleSettings {
  const s = ((row?.data ?? {}) as { schedule?: Partial<ScheduleSettings> }).schedule ?? {};
  return {
    slotMinutes: Number(s.slotMinutes) >= SCHEDULE_LIMITS.slotMinutes.min ? normalizeSlotMinutes(Number(s.slotMinutes)) : DEFAULT_SLOT_MINUTES,
    bufferMinutes:
      Number(s.bufferMinutes) >= SCHEDULE_LIMITS.bufferMinutes.min
        ? Math.min(SCHEDULE_LIMITS.bufferMinutes.max, Math.trunc(Number(s.bufferMinutes)))
        : SCHEDULE_LIMITS.bufferMinutes.min,
    backToBack: isEnumValue(BACK_TO_BACK_MODES, s.backToBack) ? s.backToBack : "on",
    durationMode: isEnumValue(DURATION_MODES, s.durationMode) ? s.durationMode : "exact",
    anchorMode: isEnumValue(ANCHOR_MODES, s.anchorMode) ? s.anchorMode : "clock",
    closures: Array.isArray(s.closures) ? s.closures.filter((date): date is string => typeof date === "string") : [],
    recurringClosures: Array.isArray(s.recurringClosures)
      ? s.recurringClosures.filter(
          (item): item is { monthDay: string; label?: string } =>
            Boolean(item) && typeof item === "object" && MONTH_DAY_RE.test(item.monthDay),
        )
      : [],
    specialHours: s.specialHours && typeof s.specialHours === "object" ? s.specialHours : {},
    hours: readWeek(s.hours, DEFAULT_OPENING_HOURS),
  };
}

/**
 * THE parser of one day's hours: each field as saved when it is valid, else
 * the fallback's (a break only when both its ends are times).
 */
function readDayHours(raw: unknown, fallback: DayHours): DayHours {
  const day = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof DayHours, unknown>>;
  const time = (value: unknown): value is string => typeof value === "string" && TIME_RE.test(value);
  const hasBreak = raw ? time(day.breakFrom) && time(day.breakTo) : time(fallback.breakFrom) && time(fallback.breakTo);
  return {
    open: typeof day.open === "boolean" ? day.open : fallback.open,
    from: time(day.from) ? day.from : fallback.from,
    to: time(day.to) ? day.to : fallback.to,
    breakFrom: hasBreak ? ((raw ? day.breakFrom : fallback.breakFrom) as string) : null,
    breakTo: hasBreak ? ((raw ? day.breakTo : fallback.breakTo) as string) : null,
  };
}

/** A week of hours, every day read by readDayHours over `fallback`'s same day. */
export const readWeek = (raw: unknown, fallback: Record<WeekdayKey, DayHours>): Record<WeekdayKey, DayHours> => {
  const week = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(WEEKDAY_KEYS.map((key) => [key, readDayHours(week[key], fallback[key])])) as Record<WeekdayKey, DayHours>;
};

/** The first day of a week when nothing says otherwise: Monday (ISO). */
export const DEFAULT_WEEK_STARTS_ON = 1;

/**
 * THE 'This week' appointments of the Appointments and Vehicles tiles: an
 * upcoming status, on a day of the calendar week holding `today` (business
 * dates: `scheduledStart` is a wall-clock time in the business time zone).
 */
export function dueThisWeek<T extends { scheduledStart?: string | null; status?: string | null }>(
  appointments: readonly T[],
  today: string,
  weekStartsOn: number,
): T[] {
  const { start, end } = calendarWeek(today, weekStartsOn);
  return appointments.filter((appointment) => {
    const day = appointment.scheduledStart?.slice(0, 10) ?? "";
    return day >= start && day < end && UPCOMING_APPOINTMENT_STATUSES.includes((appointment.status ?? "scheduled") as AppointmentStatus);
  });
}

/** The minutes in a day: an hour-of-day range ends here. */
export const DAY_MINUTES = 24 * 60;

export const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const toHHMM = (min: number): string =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * Whether a booking from `start` to `end` runs into `other`, kept `buffer`
 * apart (any one unit: minutes or epoch ms). One may start as the other ends.
 * A cancelled or no-show appointment frees its time. The slot finder, the
 * grid and the service's double-booking check all pass the business's buffer.
 */
export function clashes(start: number, end: number, other: { start: number; end: number; status?: string | null }, buffer = 0): boolean {
  if (other.status && FREEING_APPOINTMENT_STATUSES.includes(other.status)) return false;
  return start < other.end + buffer && end > other.start - buffer;
}

/** A booking on a staff member's day, in minutes of the day; a freeing status (cancelled, no-show) frees it. */
export interface Booking {
  start: number;
  end: number;
  status?: string | null;
}

/**
 * THE booking start times on one staff member's day, for the agent slot
 * finder (serviceAppointments.getAvailableSlots) and the schedule grid's drag
 * and quick-create alike: every slot interval from the anchor (the clock, or
 * the start of their hours), plus, back-to-back on or only, the moment another
 * booking and the buffer end; inside their hours and clear of their break and
 * time off (`blocked`, kept no buffer apart: they are not bookings). With
 * "only", once the day has a booking a start must touch one, the buffer apart.
 * Whether a start clashes with a booking is left to `clashes`, so the grid can
 * say why a drop fails.
 */
export function slotStarts(args: {
  hours: { open: boolean; from: number; to: number };
  durationMinutes: number;
  schedule: Pick<ScheduleSettings, "slotMinutes" | "bufferMinutes" | "anchorMode" | "backToBack">;
  bookings: readonly Booking[];
  blocked: readonly { from: number; to: number }[];
}): number[] {
  const { hours, durationMinutes, schedule } = args;
  if (!hours.open || !(hours.to > hours.from)) return [];
  const slot = normalizeSlotMinutes(schedule.slotMinutes);
  const buffer = Math.max(0, schedule.bufferMinutes);
  const live = args.bookings.filter((booking) => !booking.status || !FREEING_APPOINTMENT_STATUSES.includes(booking.status));
  const starts: number[] = [];
  for (let start = schedule.anchorMode === "open" ? hours.from : Math.ceil(hours.from / slot) * slot; start < hours.to; start += slot) {
    starts.push(start);
  }
  if (schedule.backToBack !== "off") for (const booking of live) starts.push(booking.end + buffer);
  return [...new Set(starts)]
    .filter((start) => {
      const end = start + durationMinutes;
      if (start < hours.from || end > hours.to) return false;
      if (args.blocked.some((time) => time.from < end && time.to > start)) return false;
      return (
        schedule.backToBack !== "only" ||
        live.length === 0 ||
        live.some((booking) => booking.end + buffer === start || booking.start - buffer === end)
      );
    })
    .sort((a, b) => a - b);
}

/** Whether a booking from `start` to `end` is clear of every other booking, the buffer apart. */
export const slotIsFree = (start: number, end: number, bookings: readonly Booking[], bufferMinutes: number): boolean =>
  !bookings.some((booking) => clashes(start, end, booking, Math.max(0, bufferMinutes)));

/** A service's duration, rounded up to the slot interval when the schedule says so. */
export function roundedServiceDuration(
  duration: number,
  schedule: Pick<ScheduleSettings, "slotMinutes" | "durationMode">,
): number {
  const safe = Math.max(5, Math.trunc(duration || schedule.slotMinutes));
  return schedule.durationMode === "round" ? Math.ceil(safe / schedule.slotMinutes) * schedule.slotMinutes : safe;
}

/** A service's duration for one staff member: their own override (5 minutes to a day) when they have one. */
function staffServiceDuration(
  serviceId: string,
  durationMinutes: number,
  overrides: Record<string, { durationMinutes?: number | null }> | undefined,
): number {
  return appointmentMinutes(overrides?.[serviceId]?.durationMinutes) ?? durationMinutes;
}

/** Whether a catalog item can be booked as an appointment topic: active and a topic (both unless turned off). */
export const isBookableTopic = (item: { isActive?: boolean | null; isAppointmentTopic?: boolean | null }): boolean =>
  item.isActive !== false && item.isAppointmentTopic !== false;

/** Whether a staff member performs a topic: every topic while their list is empty. */
export const staffOffersTopic = (person: { bookableServiceIds?: readonly string[] | null }, topicId: string): boolean =>
  !person.bookableServiceIds?.length || person.bookableServiceIds.includes(topicId);

type TopicOverrides = Record<string, { durationMinutes?: number | null; price?: number | null }>;

/** A topic as one staff member performs it: their own duration and price when they set them, else the topic's. */
export function topicForStaff(
  topic: { id: string; appointmentDurationMinutes?: number | null; defaultPrice?: number | null },
  person: { bookableServiceOverrides?: TopicOverrides | null } | undefined,
): { durationMinutes: number; price: number } {
  const overrides = person?.bookableServiceOverrides ?? undefined;
  const price = overrides?.[topic.id]?.price;
  return {
    durationMinutes: staffServiceDuration(topic.id, appointmentMinutes(topic.appointmentDurationMinutes) ?? DEFAULT_APPOINTMENT_MINUTES, overrides),
    price: price != null && Number.isFinite(price) ? Math.max(0, price) : Number(topic.defaultPrice) || 0,
  };
}

/**
 * Time off ("off") or working hours that replace the usual ones ("hours") for
 * some staff members or everyone, as the service returns it. Once, it runs
 * from the start date and time to the end date and time (an "hours" entry:
 * those hours on each of its dates); repeating, each repeat is one day from
 * the start date, by its `recurrence`.
 */
export interface StaffAvailability {
  id?: string;
  /** The staff members it is for; empty when it is for everyone. */
  personnelIds: string[];
  /** For every staff member (a business-wide closure, say), now and later. */
  everyone: boolean;
  kind: EnumValue<typeof STAFF_AVAILABILITY_KINDS>;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime?: string | null;
  endTime?: string | null;
  recurrence?: RecurrenceRule | null;
  notes?: string | null;
}


/** Whether an entry is for a staff member: everyone's, or theirs among others. */
export const availabilityFor = (entry: Pick<StaffAvailability, "personnelIds" | "everyone">, personnelId: string): boolean =>
  entry.everyone || entry.personnelIds.includes(personnelId);

/** The minutes [from, to) of `date` an entry covers, or null when it does not touch that date. */
export function availabilityOn(entry: StaffAvailability, date: string): { from: number; to: number } | null {
  const repeats = Boolean(entry.recurrence);
  if (repeats ? !recurrenceOccursOn(entry.recurrence!, entry.startDate, date) : date < entry.startDate || date > entry.endDate) return null;
  if (entry.allDay) return { from: 0, to: DAY_MINUTES };
  const start = TIME_RE.test(entry.startTime ?? "") ? toMin(entry.startTime!) : 0;
  const end = TIME_RE.test(entry.endTime ?? "") ? toMin(entry.endTime!) : DAY_MINUTES;
  // Time off once runs on from its start to its end across the days between; anything else is those hours each day.
  const span = !repeats && entry.kind === "off";
  const from = span && date !== entry.startDate ? 0 : start;
  const to = span && date !== entry.endDate ? DAY_MINUTES : end;
  return to > from ? { from, to } : null;
}

/** A closed stretch of a staff member's day, and the entry that closes it. */
export interface ClosedTime<E extends StaffAvailability = StaffAvailability> {
  from: number;
  to: number;
  entry: E;
}

/** The business's rules a staff member's day falls back on. */
export type BusinessHours = Pick<ScheduleSettings, "hours" | "specialHours" | "closures" | "recurringClosures">;

/** The business's own hours on a date: its special hours for the day, else its weekly hours. */
export function businessDayHours(schedule: BusinessHours, date: string): DayHours {
  const dayKey = String(isoWeekday(date)) as WeekdayKey;
  return schedule.specialHours[date] ?? schedule.hours[dayKey];
}

/**
 * THE staff member's day on `date`, for the slot engine, the double-booking
 * check and the schedule view alike: their hours (weekly, on the business's as
 * fallback, or an "hours" entry's; none on a business closure), their break,
 * and the stretches their time off closes.
 */
export function staffDay<E extends StaffAvailability>(args: {
  date: string;
  schedule: BusinessHours;
  /** The staff member's weekly hours (personnel.workingHours, a WeekHours). */
  weekly: unknown;
  /** The availability entries for the staff member (availabilityFor). */
  entries: readonly E[];
}): { hours: DayHours; breakTime: { from: number; to: number } | null; closed: ClosedTime<E>[] } {
  const raw = ((args.weekly ?? {}) as Record<string, unknown>)[String(isoWeekday(args.date))];
  let hours = readDayHours(raw, businessDayHours(args.schedule, args.date));
  let breakTime = hours.breakFrom && hours.breakTo ? { from: toMin(hours.breakFrom), to: toMin(hours.breakTo) } : null;
  const closed: ClosedTime<E>[] = [];
  for (const entry of args.entries) {
    const covered = availabilityOn(entry, args.date);
    if (!covered) continue;
    if (entry.kind === "off") closed.push({ ...covered, entry });
    else {
      hours = { open: true, from: toHHMM(covered.from), to: toHHMM(covered.to) };
      breakTime = null;
    }
  }
  const businessClosed =
    args.schedule.closures.includes(args.date) || args.schedule.recurringClosures.some((closure) => closure.monthDay === args.date.slice(5));
  return { hours: businessClosed ? { ...hours, open: false } : hours, breakTime, closed };
}

/** The time off that keeps a staff member away between two minutes of their day, if any. */
export const closedBetween = (closed: readonly ClosedTime[], startMin: number, endMin: number): ClosedTime | undefined =>
  closed.find((time) => time.from < endMin && time.to > startMin);
