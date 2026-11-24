// Argument schemas for worker/src/routes/shifts.ts (personnel hours capture).
import { dateString, idArg, mediumText, mutationBase, optionalIdArg, z } from "./common";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const shiftsSchemas: Record<string, z.ZodTypeAny> = {
  "shifts.listShifts": z
    .object({ from: dateString, to: dateString, personnelId: optionalIdArg })
    .passthrough(),
  "shifts.upsertShift": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      personnelId: idArg,
      date: dateString,
      startTime: hhmm,
      endTime: hhmm,
      breakMinutes: z.number().int().min(0).max(720).optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "shifts.deleteShift": z.object({ ...mutationBase, id: idArg }).passthrough(),
};
