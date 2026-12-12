import { MINUTE_MS } from "./business-dates";
/** How long an event saved with no end lasts. */
const DEFAULT_EVENT_MINUTES = 60;
export const DEFAULT_EVENT_MS = DEFAULT_EVENT_MINUTES * MINUTE_MS;
/** The time of day an all-day event starts at when it is made a timed one. */
export const DEFAULT_EVENT_START = "09:00";
/** The time of day a rental is picked up and returned at until one is set. */
export const RENTAL_DEFAULT_TIME = "10:00";

// The data colours (hex: stored on calendars, events and staff, and filling a
// colour input), in one palette.

/** The colour of the Custom Events calendar, and of any event or calendar saved without one. */
export const DEFAULT_CALENDAR_COLOR = "#64748b";
/** A staff member's calendar colour until one is picked. */
export const DEFAULT_STAFF_COLOR = "#3b82f6";

/**
 * The built-in calendars: one per module whose records the calendar shows
 * (titled by that module's label in the window, src/features/calendar/calendar-events.ts),
 * and Custom Events. The service sends only their ids and whether they start shown.
 */
export const BUILT_IN_CALENDARS = [
  { id: "accommodation", defaultVisible: true, color: "#10b981" },
  { id: "customers", defaultVisible: false, color: "#06b6d4" },
  { id: "sales", defaultVisible: true, color: "#f43f5e" },
  { id: "register-closure", defaultVisible: true, color: "#22c55e" },
  { id: "appointments", defaultVisible: true, color: "#f59e0b" },
  { id: "vehicles", defaultVisible: true, color: "#6366f1" },
  { id: "custom", defaultVisible: true, color: DEFAULT_CALENDAR_COLOR },
] as const;

export type BuiltInCalendarId = (typeof BUILT_IN_CALENDARS)[number]["id"];
/** A calendar: a built-in one, or a local one by its public id. */
export type CalendarId = BuiltInCalendarId | `CLS-${string}`;

/** The table an event's record lives in: an operation's, or calendarEvents for a custom event. */
export const CALENDAR_RECORD_TABLES = [
  "calendarEvents",
  "customers",
  "customerSales",
  "registerClosures",
  "bookings",
  "serviceAppointments",
  "rentalAgreements",
  "vehicleSalesListings",
] as const;
export type CalendarRecordTable = (typeof CALENDAR_RECORD_TABLES)[number];
