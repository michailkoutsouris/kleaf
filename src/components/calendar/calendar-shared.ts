// What the calendar page and its dialogs share: the views and the remembered
// one, the default colours, and the date strings the form fields work in.
import { APPOINTMENT_STATUS } from "@/components/appointments/appointment-ui";
import { BOOKING_STATUS } from "@/components/bookings/booking-ui";
import { CUSTOMER_SEGMENT } from "@/components/customers/customer-ui";
import { LISTING_STATUS, RENTAL_STATUS } from "@/components/vehicles/vehicle-ui";
import type { CalendarEventRecord, CalendarSourceId, CalendarSourceRecord } from "@/lib/calendar-events";
import { t } from "@/lib/i18n";
import type { Vocabulary } from "@/lib/vocabulary";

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
export const CALENDAR_VIEW_STORAGE_KEY = "kleaf_operations_calendar_view";
export const CALENDAR_VIEW_VALUES = new Set<CalendarView>(
  VIEW_OPTIONS.map((view) => view.value),
);

function isCalendarView(value: string | null): value is CalendarView {
  return value !== null && CALENDAR_VIEW_VALUES.has(value as CalendarView);
}

export function readStoredCalendarView() {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const storedView = window.localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY);
    return isCalendarView(storedView) ? storedView : null;
  } catch {
    return null;
  }
}

export function getInitialCalendarView(): CalendarView {
  const storedView = readStoredCalendarView();
  return storedView ?? DEFAULT_CALENDAR_VIEW;
}

export function persistCalendarView(view: CalendarView) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, view);
  } catch {
    // Storage can be unavailable in private browsing or locked-down embeds.
  }
}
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

// An operation event's status is its record's own status (a customer's is its
// segment), so the record's vocabulary words it.
const STATUS_BY_RECORD_TABLE: Record<string, Vocabulary<string>> = {
  customers: CUSTOMER_SEGMENT,
  bookings: BOOKING_STATUS,
  serviceAppointments: APPOINTMENT_STATUS,
  rentalAgreements: RENTAL_STATUS,
  vehicleSalesListings: LISTING_STATUS,
};

export const eventStatusVocabulary = (event: CalendarEventRecord): Vocabulary<string> | undefined =>
  event.recordTable ? STATUS_BY_RECORD_TABLE[event.recordTable] : undefined;

export function sourceTitle(source: CalendarSourceRecord | undefined) {
  return source ? t(source.title) : t("Calendar");
}
