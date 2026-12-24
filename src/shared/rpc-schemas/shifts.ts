import { calendarDate, clockTime, deleteArgs, idArg, inOrder, mutationBase, notesText, optionalIdArg, z } from "./common";
import { SHIFT_BREAK_MINUTES } from "../schedule";
import type { RpcTable } from "../rpc-catalogue";

const hhmm = clockTime;

export const shiftsSchemas = {
  "shifts.listShifts": z
    .object({ from: calendarDate, to: calendarDate, personnelId: optionalIdArg })
    .refine(...inOrder("from", "to", "End date must be on or after the start date")),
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
    }),
  "shifts.deleteShift": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
