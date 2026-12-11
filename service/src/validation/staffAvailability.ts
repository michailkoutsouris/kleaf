// Argument schemas for service/src/routes/staffAvailability.ts.
import { STAFF_AVAILABILITY_KINDS } from "../../../src/shared/vocabularies";
import { calendarDate, clockTime, idArg, mediumText, mutationBase, optionalIdArg, recurrenceArg, z } from "./common";
import type { RpcTable } from "../routes/types";

export const staffAvailabilitySchemas = {
  "staffAvailability.listStaffAvailability": z.object({ personnelId: optionalIdArg }).passthrough(),
  "staffAvailability.upsertStaffAvailability": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      personnelId: idArg,
      kind: z.enum(STAFF_AVAILABILITY_KINDS.values),
      startDate: calendarDate,
      endDate: calendarDate.optional().nullable(),
      allDay: z.boolean().optional(),
      startTime: clockTime.optional().nullable(),
      endTime: clockTime.optional().nullable(),
      recurrence: recurrenceArg.optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "staffAvailability.deleteStaffAvailability": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
