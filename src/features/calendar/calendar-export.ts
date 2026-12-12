import { strToU8, zipSync } from "fflate";

import { eventStatusVocabulary } from "./calendar-shared";
import { downloadBlob } from "@/lib/download";
import { t } from "@/lib/i18n";
import { resolveLink } from "@/lib/toast-actions";

import {
  type CalendarEventRecord,
  type CalendarSourceId,
  type CalendarSourceRecord,
} from "./calendar-events";
import { DEFAULT_EVENT_MS } from "@/shared/calendar";

type CalendarExportFile = {
  fileName: string;
  content: string;
};

const PROD_ID = "-//kleaf//Operations Calendar//EN";
const DAY_MS = 24 * 60 * 60 * 1000;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatUtcDateTime(date: Date) {
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    "T",
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
    "Z",
  ].join("");
}

function formatDateValue(value: string) {
  const date = new Date(value);
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
  ].join("");
}

function formatEndDateValue(event: CalendarEventRecord) {
  if (event.end) {
    return formatDateValue(event.end);
  }
  const start = new Date(event.start);
  return formatDateValue(new Date(start.getTime() + DAY_MS).toISOString());
}

function escapeIcsText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function foldLine(line: string) {
  const limit = 73;
  if (line.length <= 75) {
    return line;
  }
  const chunks: string[] = [];
  let rest = line;
  while (rest.length > limit) {
    chunks.push(rest.slice(0, limit));
    rest = ` ${rest.slice(limit)}`;
  }
  chunks.push(rest);
  return chunks.join("\r\n");
}

function sanitizeFileSegment(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    // Letters of any script stay, so two Greek calendars don't both become calendar.ics.
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "calendar";
}

function eventLines(event: CalendarEventRecord, now: Date) {
  const lines = [
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(`${event.id}@kleaf`)}`,
    `DTSTAMP:${formatUtcDateTime(now)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
  ];

  if (event.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${formatDateValue(event.start)}`);
    lines.push(`DTEND;VALUE=DATE:${formatEndDateValue(event)}`);
  } else {
    const start = new Date(event.start);
    const end = event.end
      ? new Date(event.end)
      : new Date(start.getTime() + DEFAULT_EVENT_MS);
    lines.push(`DTSTART:${formatUtcDateTime(start)}`);
    lines.push(`DTEND:${formatUtcDateTime(end)}`);
  }

  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }
  const description = [
    event.description,
    event.status ? t("Status: {{status}}", { status: eventStatusVocabulary(event)?.label(event.status) ?? event.status }) : undefined,
    event.recordId ? t("Record: {{id}}", { id: event.recordId }) : undefined,
    event.link ? t("Page in kleaf: {{path}}", { path: resolveLink(event.link).to }) : undefined,
  ]
    .filter(Boolean)
    .join("\n");
  if (description) {
    lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  }
  lines.push("END:VEVENT");
  return lines;
}

export function buildIcsContent(
  calendar: CalendarSourceRecord,
  events: CalendarEventRecord[],
  now = new Date(),
) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${PROD_ID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(`kleaf - ${t(calendar.title)}`)}`,
    `X-KLEAF-CALENDAR-ID:${calendar.id}`,
    ...events.flatMap((event) => eventLines(event, now)),
    "END:VCALENDAR",
  ];

  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

export function buildCalendarExportFiles(args: {
  calendars: CalendarSourceRecord[];
  events: CalendarEventRecord[];
  selectedCalendarIds: Set<CalendarSourceId>;
  now?: Date;
}) {
  const now = args.now ?? new Date();
  return args.calendars
    .filter((calendar) => args.selectedCalendarIds.has(calendar.id))
    .map<CalendarExportFile>((calendar) => {
      const events = args.events.filter((event) => event.calendarId === calendar.id);
      return {
        fileName: `${sanitizeFileSegment(t(calendar.title))}.ics`,
        content: buildIcsContent(calendar, events, now),
      };
    });
}

export function downloadCalendarExport(args: {
  calendars: CalendarSourceRecord[];
  events: CalendarEventRecord[];
  selectedCalendarIds: Set<CalendarSourceId>;
  separateFiles?: boolean;
}) {
  if (args.separateFiles === false) {
    const selectedCalendars = args.calendars.filter((calendar) =>
      args.selectedCalendarIds.has(calendar.id),
    );
    if (selectedCalendars.length === 0) {
      return 0;
    }
    const selectedEvents = args.events.filter((event) =>
      args.selectedCalendarIds.has(event.calendarId),
    );
    const content = buildIcsContent(
      {
        id: selectedCalendars[0].id,
        title: "Operations Calendar",
        color: selectedCalendars[0].color,
        defaultVisible: true,
      },
      selectedEvents,
    );
    downloadBlob(
      `kleaf-${sanitizeFileSegment(t("Operations Calendar"))}.ics`,
      new Blob([content], { type: "text/calendar;charset=utf-8" }),
    );
    return selectedCalendars.length;
  }

  const files = buildCalendarExportFiles(args);
  if (files.length === 0) {
    return 0;
  }

  if (files.length === 1) {
    downloadBlob(
      files[0].fileName,
      new Blob([files[0].content], { type: "text/calendar;charset=utf-8" }),
    );
    return files.length;
  }

  const zipped = zipSync(
    Object.fromEntries(
      files.map((file) => [file.fileName, strToU8(file.content)]),
    ),
  );
  downloadBlob(
    `kleaf-${sanitizeFileSegment(t("Operations Calendars"))}.zip`,
    new Blob([zipped as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
  );
  return files.length;
}
