// What the calendar page and its dialogs share: the views (the remembered one
// is the calendarView preference), the default colours, and the date strings the form fields work in.
import { APPOINTMENT_STATUS } from "@/features/appointments/appointment-ui";
import { BOOKING_STATUS } from "@/features/accommodation/booking-ui";
import { CUSTOMER_SEGMENT } from "@/features/customers/customer-ui";
import { LISTING_STATUS, RENTAL_STATUS } from "@/features/vehicles/vehicle-ui";
import type { CalendarEventRecord, CalendarSourceId, CalendarSourceRecord } from "./calendar-events";
import { toDateValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Vocabulary } from "@/lib/vocabulary";
import type { CalendarRecordTable } from "@/shared/calendar";
import type { CalendarView } from "@/shared/preferences";

export type { CalendarView } from "@/shared/preferences";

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

export const CALENDAR_VIEW_VALUES = new Set<CalendarView>(
  VIEW_OPTIONS.map((view) => view.value),
);

export function toDateInputValue(value: Date | string | undefined) {
  if (!value) {
    return "";
  }
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "" : toDateValue(date);
}

// An operation event's status is its record's own status (a customer's is its
// segment), so the record's vocabulary words it.
const STATUS_BY_RECORD_TABLE = {
  customers: CUSTOMER_SEGMENT,
  bookings: BOOKING_STATUS,
  serviceAppointments: APPOINTMENT_STATUS,
  rentalAgreements: RENTAL_STATUS,
  vehicleSalesListings: LISTING_STATUS,
  calendarEvents: undefined,
  customerSales: undefined,
  registerClosures: undefined,
} satisfies Record<CalendarRecordTable, Vocabulary<string> | undefined>;

export const eventStatusVocabulary = (event: CalendarEventRecord): Vocabulary<string> | undefined =>
  event.recordTable ? STATUS_BY_RECORD_TABLE[event.recordTable] : undefined;

export function sourceTitle(source: CalendarSourceRecord | undefined) {
  return source ? t(source.title) : t("Calendar");
}
