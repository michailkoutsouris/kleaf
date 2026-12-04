// What the calendar page and its dialogs share: the views and the remembered
// one, the default colours, and the date strings the form fields work in.
import type { CalendarSourceId, CalendarSourceRecord } from "@/lib/calendar-events";
import { t } from "@/lib/i18n";

export type CalendarView =
  | "dayGridMonth"
  | "timeGridWeek"
  | "timeGridDay"
  | "listWeek";

export type EventDialogPreset = {
  start?: Date;
  end?: Date;
  allDay?: boolean;
  calendarId?: CalendarSourceId;
};
export const VIEW_OPTIONS: Array<{ value: CalendarView; label: string }> = [
  { value: "dayGridMonth", label: "Month" },
  { value: "timeGridWeek", label: "Week" },
  { value: "timeGridDay", label: "Day" },
  { value: "listWeek", label: "Agenda" },
];

const DEFAULT_CALENDAR_VIEW: CalendarView = "timeGridWeek";
export const CALENDAR_VIEW_STORAGE_KEY = "korvin_operations_calendar_view";
export const CALENDAR_VIEW_VALUES = new Set<CalendarView>(
  VIEW_OPTIONS.map((view) => view.value),
);

function isCalendarView(value: string | null): value is CalendarView {
  return value !== null && CALENDAR_VIEW_VALUES.has(value as CalendarView);
}

export function readStoredCalendarView(storageKey = CALENDAR_VIEW_STORAGE_KEY) {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const storedView = window.localStorage.getItem(storageKey);
    return isCalendarView(storedView) ? storedView : null;
  } catch {
    return null;
  }
}

export function getInitialCalendarView(): CalendarView {
  const storedView = readStoredCalendarView();
  return storedView ?? DEFAULT_CALENDAR_VIEW;
}

export function persistCalendarView(
  view: CalendarView,
  storageKey = CALENDAR_VIEW_STORAGE_KEY,
) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(storageKey, view);
  } catch {
    // Storage can be unavailable in private browsing or locked-down embeds.
  }
}
export const DEFAULT_EVENT_COLOR = "#64748b";
export const DEFAULT_CALENDAR_COLOR = "#64748b";
/** A staff member's colour until one is chosen (their dot, their schedule column). */
export const DEFAULT_STAFF_COLOR = "#3b82f6";

export function toDateInputValue(value: Date | string | undefined) {
  if (!value) {
    return "";
  }
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toDateTimeInputValue(value: Date | string | undefined) {
  if (!value) {
    return "";
  }
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function toIsoFromDateTimeInput(value: string) {
  return value ? new Date(value).toISOString() : "";
}

export function sourceTitle(source: CalendarSourceRecord | undefined) {
  return source ? t(source.title) : t("Calendar");
}
