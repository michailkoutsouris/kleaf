import { afterEach, describe, expect, it } from "vitest";

import {
  buildCalendarExportFiles,
  buildIcsContent,
} from "@/lib/calendar-export";
import type {
  CalendarEventRecord,
  CalendarSourceId,
  CalendarSourceRecord,
} from "@/lib/calendar-events";
import { setLanguage } from "@/lib/i18n";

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
    expect(content).toContain("X-WR-CALNAME:kleaf - Custom Events");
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
    expect(files[0].content).toContain("X-KLEAF-CALENDAR-ID:sales");
    expect(files[0].content).not.toContain("BEGIN:VEVENT");
  });
});

describe("calendar export file names", () => {
  it("keep the letters of any script, so two Greek calendars get two files", () => {
    const greek = (id: string, title: string): CalendarSourceRecord => ({ id, title, color: "#64748b", defaultVisible: true });
    const files = buildCalendarExportFiles({
      calendars: [greek("CLS-AAAA1111", "Συνεργείο"), greek("CLS-BBBB2222", "Πλυντήριο & Στέγνωμα")],
      events: [],
      selectedCalendarIds: new Set(["CLS-AAAA1111", "CLS-BBBB2222"]),
    });
    expect(files.map((file) => file.fileName)).toEqual(["συνεργείο.ics", "πλυντήριο-and-στέγνωμα.ics"]);
  });
});

describe("calendar export wording", () => {
  afterEach(() => setLanguage("en"));

  it("words the calendar name, status and record in the interface language", () => {
    setLanguage("de");
    const appointment: CalendarEventRecord = {
      id: "appointment:APT-001",
      calendarId: "customers",
      title: "Oil change",
      start: "2026-05-01",
      allDay: true,
      editable: false,
      source: "operation",
      recordId: "APT-001",
      recordTable: "serviceAppointments",
      status: "scheduled",
    };
    const content = buildIcsContent({ ...calendar, id: "customers", title: "Customers" }, [appointment]).replace(/\r\n /g, "");
    expect(content).toContain("X-WR-CALNAME:kleaf - Kunden");
    expect(content).toContain("Status: Geplant\\nDatensatz: APT-001");
  });
});
