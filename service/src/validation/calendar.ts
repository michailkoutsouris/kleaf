// Argument schemas for service/src/routes/calendar.ts — derived from every
// `args.*` read in the handlers. Types and bounds only; the handler keeps its
// own required/format errors (title, start date, color hex, calendar lookup,
// recurrence normalization).
import {
  dateString,
  idArg,
  longText,
  mediumText,
  mutationBase,
  optionalIdArg,
  shortText,
  z,
} from "./common";
import type { RpcTable } from "../routes/types";

const upsertCalendarEvent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    calendarId: shortText.optional().nullable(),
    title: z.string().min(1).max(500),
    description: mediumText.optional().nullable(),
    location: shortText.optional().nullable(),
    startAt: dateString,
    endAt: dateString.optional().nullable(),
    allDay: z.boolean().optional(),
    color: z.string().max(32).optional().nullable(),
    notes: longText.optional().nullable(),
    // jsonb recurrence rule ({ frequency, interval, until?, count? }) — the
    // handler normalizes/bounds it itself; don't over-specify here.
    recurrence: z.record(z.unknown()).optional().nullable(),
    newCalendarTitle: shortText.optional().nullable(),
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
      title: shortText,
      color: z.string().max(32).optional().nullable(),
      defaultVisible: z.boolean().optional(),
    })
    .passthrough(),
  "calendar.deleteCalendar": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
