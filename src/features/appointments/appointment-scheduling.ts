import {
  DEFAULT_OPENING_HOURS,
  TIME_RE,
  normalizeSlotMinutes,
  roundedServiceDuration,
  type ScheduleSettings as SharedScheduleSettings,
} from "@/shared/schedule";

// The window's side of the schedule: staff working hours and the schedule
// view's helpers. The rules themselves (a staff member's day, durations,
// slots) are src/shared/schedule.ts, the same code the local service runs.
export { normalizeSlotMinutes };

type StaffWorkingDay = {
  enabled: boolean;
  start: string;
  end: string;
  breakStart?: string | null;
  breakEnd?: string | null;
};

export type StaffWorkingHours = Record<string, StaffWorkingDay>;

export type BookingDurationMode = SharedScheduleSettings["durationMode"];
export type ScheduleInteractionMode = "locked" | "appointment" | "closure";



/** The internal schedule's rules (settings.getSettings → schedule). */
export type ScheduleSettings = Pick<
  SharedScheduleSettings,
  "slotMinutes" | "backToBack" | "bufferMinutes" | "durationMode" | "anchorMode"
>;

/** A new staff member's week: the business's default opening hours. */
const DEFAULT_STAFF_WORKING_HOURS: StaffWorkingHours = Object.fromEntries(
  Object.entries(DEFAULT_OPENING_HOURS).map(([day, hours]) => [day, { enabled: hours.open, start: hours.from, end: hours.to }]),
);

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
  return weekly;
}

export function roundedDurationMinutes(
  duration: number,
  slotMinutes: number,
  mode: BookingDurationMode,
): number {
  return roundedServiceDuration(duration, { slotMinutes: normalizeSlotMinutes(slotMinutes), durationMode: mode });
}
