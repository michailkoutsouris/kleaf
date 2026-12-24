// Argument schemas for service/src/routes/calendar.ts. Titles are required and
// bounded here; the handler keeps its own format checks (start date, color
// hex, calendar lookup, recurrence normalization).
import { dateTime, deleteArgs, idArg, inOrder, mutationBase, optionalIdArg, recurrenceArg, shortText, z, keyText } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { CALENDAR_MAX } from "../field-limits";

const upsertCalendarEvent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    calendarId: shortText.optional().nullable(),
    title: z.string().trim().min(1, "Title is required.").max(CALENDAR_MAX.eventTitle),
    description: z.string().max(CALENDAR_MAX.eventDescription).optional().nullable(),
    location: shortText.optional().nullable(),
    startAt: dateTime,
    endAt: dateTime.optional().nullable(),
    allDay: z.boolean().optional(),
    color: keyText.optional().nullable(),
    recurrence: recurrenceArg.optional().nullable(),
    newCalendarTitle: z.string().trim().max(CALENDAR_MAX.title).optional().nullable(),
    newCalendarColor: keyText.optional().nullable(),
  });

export const calendarSchemas = {
  "calendar.listCalendarPageData": z
    .object({
      from: dateTime.optional().nullable(),
      to: dateTime.optional().nullable(),
    })
    .refine(...inOrder("from", "to", "End date must be on or after the start date")),
  "calendar.getCalendarEvent": z.object({ id: idArg }),
  "calendar.upsertCalendarEvent": upsertCalendarEvent,
  "calendar.deleteCalendarEvent": deleteArgs,
  "calendar.upsertCalendar": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      title: z.string().trim().min(1, "Calendar name is required.").max(CALENDAR_MAX.title),
      color: keyText.optional().nullable(),
      defaultVisible: z.boolean().optional(),
    }),
  "calendar.deleteCalendar": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
