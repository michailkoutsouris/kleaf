import { describe, expect, it } from "vitest";

import {
  buildCalendarExportFiles,
  buildIcsContent,
} from "@/lib/calendar-export";
import type {
  CalendarEventRecord,
  CalendarSourceId,
  CalendarSourceRecord,
} from "@/lib/calendar-events";

const calendar: CalendarSourceRecord = {
  id: "custom",
  title: "Custom Events",
  color: "#64748b",
  defaultVisible: true,
};

const events: CalendarEventRecord[] = [
  {
    id: "custom:CAL-001",
    calendarId: "custom",
    title: "Board, check; line",
    start: "2026-05-01",
    allDay: true,
    editable: true,
    source: "custom",
    recordId: "CAL-001",
    recordTable: "calendarEvents",
    description: "Confirm scope",
  },
  {
    id: "custom:CAL-002",
    calendarId: "custom",
    title: "Timed event",
    start: "2026-05-02T09:00:00.000Z",
    end: "2026-05-02T10:30:00.000Z",
    allDay: false,
    editable: true,
    source: "custom",
    recordId: "CAL-002",
    recordTable: "calendarEvents",
    location: "Office",
  },
];

describe("calendar export", () => {
  it("builds RFC 5545 calendar content with escaped text and all-day end dates", () => {
    const content = buildIcsContent(
      calendar,
      events,
      new Date("2026-05-01T12:00:00.000Z"),
    );

    expect(content).toContain("BEGIN:VCALENDAR\r\n");
    expect(content).toContain("VERSION:2.0\r\n");
    expect(content).toContain("X-WR-CALNAME:LM Korvin - Custom Events");
    expect(content).toContain("SUMMARY:Board\\, check\\; line");
    expect(content).toContain("DTSTART;VALUE=DATE:20260501");
    expect(content).toContain("DTEND;VALUE=DATE:20260502");
    expect(content).toContain("LOCATION:Office");
    expect(content).toContain("DTSTART:20260502T090000Z");
    expect(content).toContain("DTEND:20260502T103000Z");
    expect(content).toContain("END:VCALENDAR\r\n");
  });

  it("creates one export file for each selected calendar", () => {
    const files = buildCalendarExportFiles({
      calendars: [
        calendar,
        {
          id: "sales",
          title: "Sales & Ops",
          color: "#f43f5e",
          defaultVisible: true,
        },
      ],
      events,
      selectedCalendarIds: new Set<CalendarSourceId>(["sales"]),
      now: new Date("2026-05-01T12:00:00.000Z"),
    });

    expect(files).toHaveLength(1);
    expect(files[0].fileName).toBe("sales-and-ops.ics");
    expect(files[0].content).toContain("X-KORVIN-CALENDAR-ID:sales");
    expect(files[0].content).not.toContain("BEGIN:VEVENT");
  });
});
