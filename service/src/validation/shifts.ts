// Argument schemas for service/src/routes/shifts.ts (personnel hours capture).
import { clockTime, dateString, idArg, mediumText, mutationBase, optionalIdArg, z } from "./common";
import { SHIFT_BREAK_MINUTES } from "../../../src/shared/schedule";
import type { RpcTable } from "../routes/types";

const hhmm = clockTime;

export const shiftsSchemas = {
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
      breakMinutes: z.number().int().min(0).max(SHIFT_BREAK_MINUTES.max).optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "shifts.deleteShift": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
