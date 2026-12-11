// Argument schemas for service/src/routes/staffAvailability.ts.
import { STAFF_AVAILABILITY_KINDS } from "../../../src/shared/vocabularies";
import { calendarDate, clockTime, idArg, mediumText, mutationBase, optionalIdArg, recurrenceArg, z } from "./common";
import type { RpcTable } from "../routes/types";

// An entry as a save sends it; the overlap read checks a draft of one.
const entry = {
  // The staff it is for, or everyone (then the list is ignored).
  personnelIds: z.array(idArg).max(500).optional(),
  everyone: z.boolean().optional(),
  kind: z.enum(STAFF_AVAILABILITY_KINDS.values),
  startDate: calendarDate,
  endDate: calendarDate.optional().nullable(),
  allDay: z.boolean().optional(),
  startTime: clockTime.optional().nullable(),
  endTime: clockTime.optional().nullable(),
  recurrence: recurrenceArg.optional().nullable(),
  notes: mediumText.optional().nullable(),
};

export const staffAvailabilitySchemas = {
  "staffAvailability.listStaffAvailability": z.object({ personnelId: optionalIdArg }).passthrough(),
  "staffAvailability.upsertStaffAvailability": z.object({ ...mutationBase, id: optionalIdArg, ...entry }).passthrough(),
  "staffAvailability.deleteStaffAvailability": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "staffAvailability.listOverlappingAppointments": z.object(entry).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
