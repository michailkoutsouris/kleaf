import type { EventInput } from "@fullcalendar/core";
import { t } from "@/lib/i18n";
import { resolveLink } from "@/lib/toast-actions";
import { BUILT_IN_CALENDARS, DEFAULT_CALENDAR_COLOR, type BuiltInCalendarId } from "@/shared/calendar";
import type { Link } from "@/shared/links";

export const CALENDAR_SOURCE_IDS = BUILT_IN_CALENDARS.map((calendar) => calendar.id);

export type BuiltInCalendarSourceId = BuiltInCalendarId;
export type CalendarSourceId = BuiltInCalendarSourceId | (string & {});

export type CalendarSourceRecord = {
  id: CalendarSourceId;
  title: string;
  color: string;
  defaultVisible: boolean;
  /** Set on local calendars (CLS- ids), which the owner edits. */
  version?: number;
};

export type CalendarRecurrenceFrequency =
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly";

export type CalendarRecurrenceRule = {
  frequency: CalendarRecurrenceFrequency;
  interval: number;
  until?: string;
  count?: number;
};

export type CalendarEventRecord = {
  id: string;
  calendarId: CalendarSourceId;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  editable: boolean;
  source: "operation" | "custom";
  recordId?: string;
  recordTable?: string;
  /** An operation event's kind (an English key), worded before `title`, the record's name. */
  label?: string;
  /** Where an operation event's record opens. */
  link?: Link;
  status?: string;
  description?: string;
  location?: string;
  color?: string;
  amount?: number;
  recurrence?: CalendarRecurrenceRule;
  recurrenceMasterStart?: string;
  recurrenceMasterEnd?: string;
};

/** A calendar as the service sends it: a built-in one is its id alone (see withCalendarLook). */
export type CalendarSourceData = Omit<CalendarSourceRecord, "title" | "color"> & { title?: string; color?: string };

export type CalendarPageData = {
  calendars: CalendarSourceData[];
  events: CalendarEventRecord[];
  metrics: {
    totalEvents: number;
    customEvents: number;
    operationEvents: number;
    upcomingEvents: number;
  };
};

export type CalendarEventFormValues = {
  id?: string;
  calendarId?: CalendarSourceId;
  title: string;
  description?: string;
  location?: string;
  startAt: string;
  endAt?: string;
  allDay: boolean;
  color?: string;
  notes?: string;
  recurrence?: CalendarRecurrenceRule;
  repeatFrequency?: CalendarRecurrenceFrequency | "none";
  repeatInterval?: number;
  repeatEndMode?: "never" | "on" | "after";
  repeatUntil?: string;
  repeatCount?: number;
};

// A hex value, not a token: it is stored on the calendar or event and fills a colour input.
export const CUSTOM_CALENDAR_COLOR = DEFAULT_CALENDAR_COLOR;

/** Each built-in calendar's title (an English key) and colour (hex: FullCalendar and the colour input take it). */
const BUILT_IN_LOOK: Record<BuiltInCalendarId, { title: string; color: string }> = {
  accommodation: { title: "Accommodation", color: "#10b981" },
  inventory: { title: "Inventory", color: "#f59e0b" },
  "products-services": { title: "Products & Services", color: "#8b5cf6" },
  customers: { title: "Customers", color: "#06b6d4" },
  personnel: { title: "Working Personnel", color: "#14b8a6" },
  sales: { title: "Sales", color: "#f43f5e" },
  invoicing: { title: "Invoicing", color: "#0ea5e9" },
  "suppliers-orders": { title: "Suppliers & Orders", color: "#f97316" },
  "register-closure": { title: "Register Closure", color: "#22c55e" },
  vehicles: { title: "Vehicles", color: "#6366f1" },
  custom: { title: "Custom Events", color: DEFAULT_CALENDAR_COLOR },
};

const builtInLook = (id: string) => (Object.hasOwn(BUILT_IN_LOOK, id) ? BUILT_IN_LOOK[id as BuiltInCalendarId] : undefined);

/** A calendar as the window shows it: a built-in one gets its title and colour here. */
export const withCalendarLook = (calendar: CalendarSourceData): CalendarSourceRecord => ({
  ...calendar,
  title: calendar.title ?? builtInLook(calendar.id)?.title ?? calendar.id,
  color: calendar.color ?? builtInLook(calendar.id)?.color ?? DEFAULT_CALENDAR_COLOR,
});

export function getDefaultVisibleCalendarIds(calendars: CalendarSourceRecord[]) {
  return new Set(
    calendars
      .filter((calendar) => calendar.defaultVisible)
      .map((calendar) => calendar.id),
  );
}

export function eventMatchesCalendarSelection(
  event: CalendarEventRecord,
  selectedCalendarIds: Set<CalendarSourceId>,
) {
  return selectedCalendarIds.has(event.calendarId);
}

export function filterCalendarEvents(
  events: CalendarEventRecord[],
  selectedCalendarIds: Set<CalendarSourceId>,
  query: string,
) {
  const normalizedQuery = query.trim().toLowerCase();
  return events.filter((event) => {
    if (!eventMatchesCalendarSelection(event, selectedCalendarIds)) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return [
      event.title,
      event.description,
      event.location,
      event.status,
      event.recordId,
      event.recordTable,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery);
  });
}

/** The event as the window shows it: an operation event's kind in the window's language, then its record's name; its colour. */
export const withEventTitle = (event: CalendarEventRecord): CalendarEventRecord => ({
  ...event,
  ...(event.label ? { title: [t(event.label), event.title].filter(Boolean).join(" · ") } : {}),
  // An event in a built-in calendar takes the calendar's colour unless it has its own.
  color: event.color ?? builtInLook(event.calendarId)?.color,
});

/** The in-app route of the event's record, if it has one. */
export const eventRoute = (event: CalendarEventRecord) => (event.link ? resolveLink(event.link).to : undefined);

export function toFullCalendarEvent(event: CalendarEventRecord): EventInput {
  const color = event.color ?? CUSTOM_CALENDAR_COLOR;
  return {
    id: event.id,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    editable: event.editable,
    resourceId: event.calendarId,
    backgroundColor: color,
    borderColor: color,
    extendedProps: {
      calendarId: event.calendarId,
      rawEvent: event,
      source: event.source,
      recordId: event.recordId,
    },
  };
}

export function getCalendarRangeForDate(date = new Date()) {
  const from = new Date(date);
  from.setDate(1);
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - 7);

  const to = new Date(date);
  to.setMonth(to.getMonth() + 2, 0);
  to.setHours(23, 59, 59, 999);
  to.setDate(to.getDate() + 7);

  return {
    from: from.toISOString(),
    to: to.toISOString(),
  };
}

export function getEventPublicId(event: CalendarEventRecord) {
  return event.recordId ?? event.id.replace(/^custom:/, "");
}
