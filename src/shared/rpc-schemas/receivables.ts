import { idArg, noArgs, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

export const receivablesSchemas = {
  "receivables.getAging": noArgs,
  // What a customer owes, for the window to word as a reminder letter in the language it picks.
  "receivables.getReminder": z.object({ customerId: idArg }),
} satisfies RpcTable<z.ZodTypeAny>;
