import { calendarDate, clockTime, deleteArgs, idArg, mutationBase, notesText, optionalIdArg, z } from "./common";
import { SHIFT_BREAK_MINUTES } from "../../../src/shared/schedule";
import type { RpcTable } from "../routes/types";

const hhmm = clockTime;

export const shiftsSchemas = {
  "shifts.listShifts": z
    .object({ from: calendarDate, to: calendarDate, personnelId: optionalIdArg })
    .passthrough(),
  "shifts.upsertShift": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      personnelId: idArg,
      date: calendarDate,
      startTime: hhmm,
      endTime: hhmm,
      breakMinutes: z.number().int().min(0).max(SHIFT_BREAK_MINUTES.max).optional().nullable(),
      notes: notesText.optional().nullable(),
    })
    .passthrough(),
  "shifts.deleteShift": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
