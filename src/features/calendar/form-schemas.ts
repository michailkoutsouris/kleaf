// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf, requiredDate } from "@/lib/validation";

/** A local calendar's name. */
export const calendarSourceSchema = argsOf("calendar.upsertCalendar").pick({ title: true });

/** One of the owner's own calendar events; the repeat is checked by RecurrenceFields. */
const calendarEventArgs = argsOf("calendar.upsertCalendarEvent");
export const calendarEventSchema = calendarEventArgs.pick({ title: true, description: true }).extend({
  startAt: requiredDate(calendarEventArgs.shape.startAt, "Start date is required."),
});
