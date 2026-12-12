import { LANGUAGE_CODES } from "../i18n-core";
import { idArg, noArgs, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

export const receivablesSchemas = {
  "receivables.getAging": noArgs,
  // The document language the reminder is written in.
  "receivables.getReminder": z.object({ customerId: idArg, language: z.enum(LANGUAGE_CODES) }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
