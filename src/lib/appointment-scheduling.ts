import {
  APPOINTMENT_MINUTES,
  DEFAULT_OPENING_HOURS,
  TIME_RE,
  normalizeSlotMinutes,
  blockingStaffClosure,
  roundedServiceDuration,
  toMin,
  type ScheduleSettings as SharedScheduleSettings,
  type StaffClosureRule,
} from "@/shared/schedule";

// The window's side of the schedule: staff working hours and the schedule
// view's helpers. The rules themselves (closures, durations, slots) are
// src/shared/schedule.ts, the same code the local service runs.
export { normalizeSlotMinutes };

export type StaffWorkingDay = {
  enabled: boolean;
  start: string;
  end: string;
  breakStart?: string | null;
  breakEnd?: string | null;
};

export type StaffWorkingHours = Record<string, StaffWorkingDay>;

export type BackToBackPolicy = SharedScheduleSettings["backToBack"];
export type BookingDurationMode = SharedScheduleSettings["durationMode"];
export type BookingAnchorMode = SharedScheduleSettings["anchorMode"];
export type ScheduleInteractionMode = "locked" | "appointment" | "closure";

export type StaffClosureRecurrence = StaffClosureRule["recurrence"];
export type { StaffClosureRule };

export type AppointmentTopicOverride = {
  durationMinutes?: number | null;
  price?: number | null;
};

export function resolveAppointmentTopicForStaff<
  T extends { id: string; durationMinutes: number; price: number },
>(
  topic: T,
  overrides?: Record<string, AppointmentTopicOverride> | null,
): T {
  const override = overrides?.[topic.id];
  return {
    ...topic,
    durationMinutes:
      override?.durationMinutes != null
        ? Math.max(APPOINTMENT_MINUTES.min, Math.min(APPOINTMENT_MINUTES.max, Math.trunc(override.durationMinutes)))
        : topic.durationMinutes,
    price:
      override?.price != null ? Math.max(0, Number(override.price)) : topic.price,
  };
}

/** Whether one of the staff member's closure rules keeps them off between two minutes of a date. */
export function staffClosureBlocks(
  rules: StaffClosureRule[] | undefined,
  staffId: string,
  date: string,
  startMinute: number,
  endMinute: number,
): boolean {
  return blockingStaffClosure(rules ?? [], staffId, date, startMinute, endMinute) !== undefined;
}

export function isScheduleClosure(source?: string | null): boolean {
  return source === "closure";
}

export function canMoveScheduleItem(
  source: string | null | undefined,
  mode: ScheduleInteractionMode,
): boolean {
  if (mode === "locked") return false;
  return isScheduleClosure(source)
    ? mode === "closure"
    : mode === "appointment";
}

/** The internal schedule's rules (settings.getSettings → schedule). */
export type ScheduleSettings = Pick<
  SharedScheduleSettings,
  "slotMinutes" | "backToBack" | "bufferMinutes" | "durationMode" | "anchorMode" | "staffClosures"
>;

/** A new staff member's week: the business's default opening hours. */
export const DEFAULT_STAFF_WORKING_HOURS: StaffWorkingHours = Object.fromEntries(
  Object.entries(DEFAULT_OPENING_HOURS).map(([day, hours]) => [day, { enabled: hours.open, start: hours.from, end: hours.to }]),
);


/** Minutes since midnight of an HH:MM time; 0 for a time that isn't one. */
export function timeToMinutes(value: string): number {
  return TIME_RE.test(value) ? toMin(value) : 0;
}

export function normalizeStaffWorkingHours(
  value?: Partial<StaffWorkingHours> | null,
): StaffWorkingHours {
  const weekly = Object.fromEntries(
    Object.entries(DEFAULT_STAFF_WORKING_HOURS).map(([day, fallback]) => {
      const candidate = value?.[day];
      const start = TIME_RE.test(candidate?.start ?? "")
        ? candidate!.start
        : fallback.start;
      const end = TIME_RE.test(candidate?.end ?? "")
        ? candidate!.end
        : fallback.end;
      const breakStart = TIME_RE.test(candidate?.breakStart ?? "")
        ? candidate!.breakStart
        : null;
      const breakEnd = TIME_RE.test(candidate?.breakEnd ?? "")
        ? candidate!.breakEnd
        : null;

      return [
        day,
        {
          enabled: candidate?.enabled ?? fallback.enabled,
          start,
          end,
          breakStart,
          breakEnd,
        },
      ];
    }),
  );
  const overrides = Object.fromEntries(
    Object.entries(value ?? {}).filter(
      ([key, day]) =>
        /^date:\d{4}-\d{2}-\d{2}$/.test(key) &&
        Boolean(day) &&
        TIME_RE.test(day?.start ?? "") &&
        TIME_RE.test(day?.end ?? ""),
    ),
  );
  return { ...weekly, ...overrides };
}

export function weeklyWorkingMinutes(hours: StaffWorkingHours): number {
  return Object.entries(normalizeStaffWorkingHours(hours)).reduce(
    (total, [key, day]) => {
      if (!/^\d$/.test(key)) return total;
      if (!day.enabled) return total;
      const work = Math.max(0, timeToMinutes(day.end) - timeToMinutes(day.start));
      const breakMinutes =
        day.breakStart && day.breakEnd
          ? Math.max(
              0,
              timeToMinutes(day.breakEnd) - timeToMinutes(day.breakStart),
            )
          : 0;
      return total + Math.max(0, work - breakMinutes);
    },
    0,
  );
}

export function roundedDurationMinutes(
  duration: number,
  slotMinutes: number,
  mode: BookingDurationMode,
): number {
  return roundedServiceDuration(duration, { slotMinutes: normalizeSlotMinutes(slotMinutes), durationMode: mode });
}
