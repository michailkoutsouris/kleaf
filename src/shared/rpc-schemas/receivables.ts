import { calendarDate, idArg, noArgs, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

export const receivablesSchemas = {
  "receivables.getAging": noArgs,
  // What a customer owes, for the window to word as a reminder letter in the language it picks.
  "receivables.getReminder": z.object({ customerId: idArg }),
  // A customer's account between two days, both included; without `from`, from its first entry, and without `to`, up to today or a later last entry.
  "receivables.getStatement": z.object({ customerId: idArg, from: calendarDate.optional().nullable(), to: calendarDate.optional().nullable() }),
} satisfies RpcTable<z.ZodTypeAny>;
