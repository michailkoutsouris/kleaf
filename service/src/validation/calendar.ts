// Argument schemas for service/src/routes/calendar.ts. Titles are required and
// bounded here; the handler keeps its own format checks (start date, color
// hex, calendar lookup, recurrence normalization).
import {
  dateString,
  idArg,
  longText,
  mutationBase,
  optionalIdArg,
  recurrenceArg,
  shortText,
  z,
} from "./common";
import type { RpcTable } from "../routes/types";
import { CALENDAR_MAX } from "../../../src/shared/field-limits";

const upsertCalendarEvent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    calendarId: shortText.optional().nullable(),
    title: z.string().trim().min(1, "Title is required.").max(CALENDAR_MAX.eventTitle),
    description: z.string().max(CALENDAR_MAX.eventDescription).optional().nullable(),
    location: shortText.optional().nullable(),
    startAt: dateString,
    endAt: dateString.optional().nullable(),
    allDay: z.boolean().optional(),
    color: z.string().max(32).optional().nullable(),
    notes: longText.optional().nullable(),
    recurrence: recurrenceArg.optional().nullable(),
    newCalendarTitle: z.string().trim().max(CALENDAR_MAX.title).optional().nullable(),
    newCalendarColor: z.string().max(32).optional().nullable(),
  })
  .passthrough();

export const calendarSchemas = {
  "calendar.listCalendarPageData": z
    .object({
      from: dateString.optional().nullable(),
      to: dateString.optional().nullable(),
    })
    .passthrough(),
  "calendar.upsertCalendarEvent": upsertCalendarEvent,
  "calendar.deleteCalendarEvent": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "calendar.upsertCalendar": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      title: z.string().trim().min(1, "Calendar name is required.").max(CALENDAR_MAX.title),
      color: z.string().max(32).optional().nullable(),
      defaultVisible: z.boolean().optional(),
    })
    .passthrough(),
  "calendar.deleteCalendar": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
