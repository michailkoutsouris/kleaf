import { describe, expect, it } from "vitest";

import {
  filterCalendarEvents,
  getDefaultVisibleCalendarIds,
  toFullCalendarEvent,
  type CalendarEventRecord,
  type CalendarSourceId,
  type CalendarSourceRecord,
} from "@/lib/calendar-events";

const calendars: CalendarSourceRecord[] = [
  {
    id: "sales",
    title: "Sales",
    color: "#f43f5e",
    defaultVisible: true,
  },
  {
    id: "customers",
    title: "Customers",
    color: "#06b6d4",
    defaultVisible: false,
  },
  {
    id: "custom",
    title: "Custom Events",
    color: "#64748b",
    defaultVisible: true,
  },
];

const events: CalendarEventRecord[] = [
  {
    id: "sale:SAL-001",
    calendarId: "sales",
    title: "Sale: Anna",
    start: "2026-05-01",
    allDay: true,
    editable: false,
    source: "operation",
    recordId: "SAL-001",
    recordTable: "customerSales",
  },
  {
    id: "customer:CUS-001",
    calendarId: "customers",
    title: "Customer since: Anna",
    start: "2026-05-02",
    allDay: true,
    editable: false,
    source: "operation",
    recordId: "CUS-001",
    recordTable: "customers",
  },
  {
    id: "custom:CAL-001",
    calendarId: "custom",
    title: "Team planning",
    start: "2026-05-03T09:00:00.000Z",
    end: "2026-05-03T10:00:00.000Z",
    allDay: false,
    editable: true,
    source: "custom",
    recordId: "CAL-001",
    recordTable: "calendarEvents",
    location: "Office",
  },
];

describe("calendar event helpers", () => {
  it("defaults to calendars marked visible", () => {
    expect([...getDefaultVisibleCalendarIds(calendars)]).toEqual([
      "sales",
      "custom",
    ]);
  });

  it("filters by selected calendar and search text", () => {
    const selected = new Set<CalendarSourceId>(["sales", "custom"]);

    expect(
      filterCalendarEvents(events, selected, "").map((event) => event.id),
    ).toEqual(["sale:SAL-001", "custom:CAL-001"]);
    expect(
      filterCalendarEvents(events, selected, "office").map((event) => event.id),
    ).toEqual(["custom:CAL-001"]);
    expect(filterCalendarEvents(events, selected, "customer since")).toHaveLength(0);
  });

  it("converts calendar events to FullCalendar resources without losing raw data", () => {
    const converted = toFullCalendarEvent(events[2]);

    expect(converted.resourceId).toBe("custom");
    expect(converted.editable).toBe(true);
    expect(converted.extendedProps).toMatchObject({
      calendarId: "custom",
      rawEvent: events[2],
      source: "custom",
      recordId: "CAL-001",
    });
  });
});
