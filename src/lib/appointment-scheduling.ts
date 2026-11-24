export type StaffWorkingDay = {
  enabled: boolean;
  start: string;
  end: string;
  breakStart?: string | null;
  breakEnd?: string | null;
};

export type StaffWorkingHours = Record<string, StaffWorkingDay>;

export type BackToBackPolicy = "off" | "on" | "only";
export type BookingDurationMode = "exact" | "round";
export type BookingAnchorMode = "clock" | "open";
export type PublicBookingLayout = "standard" | "compact";
export type PublicBookingTemplate = "classic" | "minimal" | "bold";
export type PublicBookingRadius = "sharp" | "small" | "large" | "round";
export type ScheduleInteractionMode = "locked" | "appointment" | "closure";

export type StaffClosureRecurrence = "none" | "weekly" | "monthly";

export type StaffClosureRule = {
  id: string;
  staffIds: string[];
  dateFrom: string;
  dateTo: string;
  allDay: boolean;
  start: string;
  end: string;
  recurrence: StaffClosureRecurrence;
  weekdays?: number[];
  label?: string;
};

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
        ? Math.max(5, Math.min(1440, Math.trunc(override.durationMinutes)))
        : topic.durationMinutes,
    price:
      override?.price != null ? Math.max(0, Number(override.price)) : topic.price,
  };
}

export function staffClosureMatchesDate(
  rule: StaffClosureRule,
  staffId: string,
  date: string,
): boolean {
  if (!rule.staffIds.includes(staffId)) return false;
  if (date < rule.dateFrom || date > rule.dateTo) return false;
  if (rule.recurrence === "weekly") {
    const weekday = new Date(`${date}T12:00:00`).getDay() || 7;
    return (rule.weekdays ?? []).includes(weekday);
  }
  if (rule.recurrence === "monthly") {
    return date.slice(8) === rule.dateFrom.slice(8);
  }
  return true;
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

export type AppointmentBookingPolicy = {
  enabled: boolean;
  token: string | null;
  slotMinutes: number;
  capacity: number;
  leadHours: number;
  cancelNoticeHours: number;
  horizonDays: number;
  locationId: string | null;
  customerSelfManage: boolean;
  backToBack: BackToBackPolicy;
  bufferMinutes: number;
  durationMode: BookingDurationMode;
  anchorMode: BookingAnchorMode;
  layout: PublicBookingLayout;
  template: PublicBookingTemplate;
  radius: PublicBookingRadius;
  accentColor: string;
  languages: Array<"el" | "en">;
  defaultLanguage: "el" | "en";
  currency: string;
  timezone: string;
  homeUrl: string;
  logoKey: string | null;
  staffClosures: StaffClosureRule[];
  hours: StaffWorkingHours;
};

export const DEFAULT_STAFF_WORKING_HOURS: StaffWorkingHours = {
  "1": { enabled: true, start: "09:00", end: "17:00" },
  "2": { enabled: true, start: "09:00", end: "17:00" },
  "3": { enabled: true, start: "09:00", end: "17:00" },
  "4": { enabled: true, start: "09:00", end: "17:00" },
  "5": { enabled: true, start: "09:00", end: "17:00" },
  "6": { enabled: false, start: "09:00", end: "14:00" },
  "7": { enabled: false, start: "09:00", end: "14:00" },
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function timeToMinutes(value: string): number {
  if (!TIME_PATTERN.test(value)) return 0;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function normalizeStaffWorkingHours(
  value?: Partial<StaffWorkingHours> | null,
): StaffWorkingHours {
  const weekly = Object.fromEntries(
    Object.entries(DEFAULT_STAFF_WORKING_HOURS).map(([day, fallback]) => {
      const candidate = value?.[day];
      const start = TIME_PATTERN.test(candidate?.start ?? "")
        ? candidate!.start
        : fallback.start;
      const end = TIME_PATTERN.test(candidate?.end ?? "")
        ? candidate!.end
        : fallback.end;
      const breakStart = TIME_PATTERN.test(candidate?.breakStart ?? "")
        ? candidate!.breakStart
        : null;
      const breakEnd = TIME_PATTERN.test(candidate?.breakEnd ?? "")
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
        TIME_PATTERN.test(day?.start ?? "") &&
        TIME_PATTERN.test(day?.end ?? ""),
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

export function normalizeSlotMinutes(value: number): number {
  const finite = Number.isFinite(value) ? value : 30;
  return Math.min(240, Math.max(5, Math.ceil(finite / 5) * 5));
}

export function roundedDurationMinutes(
  duration: number,
  slotMinutes: number,
  mode: BookingDurationMode,
): number {
  const safeDuration = Math.max(5, Math.trunc(duration || slotMinutes));
  if (mode === "exact") return safeDuration;
  const interval = normalizeSlotMinutes(slotMinutes);
  return Math.ceil(safeDuration / interval) * interval;
}
