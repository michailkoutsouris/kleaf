/** How long an event saved with no end lasts. */
export const DEFAULT_EVENT_MINUTES = 60;
export const DEFAULT_EVENT_MS = DEFAULT_EVENT_MINUTES * 60_000;
/** The time of day an all-day event starts at when it is made a timed one. */
export const DEFAULT_EVENT_START = "09:00";
/** The time of day a rental is picked up and returned at until one is set. */
export const RENTAL_DEFAULT_TIME = "10:00";

/** The colour of the Custom Events calendar, and of any event or calendar saved without one. */
export const DEFAULT_CALENDAR_COLOR = "#64748b";

/**
 * The built-in calendars: one per module whose records the calendar shows, and
 * Custom Events. The service sends only their ids (and whether they start
 * shown); the window words and colours them (src/features/calendar/calendar-events.ts).
 */
export const BUILT_IN_CALENDARS = [
  { id: "accommodation", defaultVisible: true },
  { id: "customers", defaultVisible: false },
  { id: "sales", defaultVisible: true },
  { id: "register-closure", defaultVisible: true },
  { id: "appointments", defaultVisible: true },
  { id: "vehicles", defaultVisible: true },
  { id: "custom", defaultVisible: true },
] as const;

export type BuiltInCalendarId = (typeof BUILT_IN_CALENDARS)[number]["id"];
