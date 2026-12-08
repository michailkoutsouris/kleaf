import type { EventInput } from "@fullcalendar/core";
import { DEFAULT_CALENDAR_COLOR } from "@/shared/calendar";

export const CALENDAR_SOURCE_IDS = [
  "accommodation",
  "inventory",
  "products-services",
  "customers",
  "personnel",
  "sales",
  "invoicing",
  "suppliers-orders",
  "register-closure",
  "vehicles",
  "custom",
] as const;

export type BuiltInCalendarSourceId = (typeof CALENDAR_SOURCE_IDS)[number];
export type CalendarSourceId = BuiltInCalendarSourceId | (string & {});

export type CalendarSourceRecord = {
  id: CalendarSourceId;
  title: string;
  color: string;
  defaultVisible: boolean;
  route?: string;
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
  sourceRoute?: string;
  status?: string;
  description?: string;
  location?: string;
  color?: string;
  amount?: number;
  recurrence?: CalendarRecurrenceRule;
  recurrenceMasterStart?: string;
  recurrenceMasterEnd?: string;
};

export type CalendarPageData = {
  calendars: CalendarSourceRecord[];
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
      sourceRoute: event.sourceRoute,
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
