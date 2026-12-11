/** The colour of the Custom Events calendar, and of any event or calendar saved without one. */
export const DEFAULT_CALENDAR_COLOR = "#64748b";

/**
 * The built-in calendars: one per module whose records the calendar shows, and
 * Custom Events. The service sends only their ids (and whether they start
 * shown); the window words and colours them (src/lib/calendar-events.ts).
 */
export const BUILT_IN_CALENDARS = [
  { id: "accommodation", defaultVisible: true },
  { id: "inventory", defaultVisible: true },
  { id: "products-services", defaultVisible: false },
  { id: "customers", defaultVisible: false },
  { id: "personnel", defaultVisible: true },
  { id: "sales", defaultVisible: true },
  { id: "invoicing", defaultVisible: true },
  { id: "suppliers-orders", defaultVisible: true },
  { id: "register-closure", defaultVisible: true },
  { id: "vehicles", defaultVisible: true },
  { id: "custom", defaultVisible: true },
] as const;

export type BuiltInCalendarId = (typeof BUILT_IN_CALENDARS)[number]["id"];
