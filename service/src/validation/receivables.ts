// Argument schemas for service/src/routes/receivables.ts.
import { DOCUMENT_LANGUAGES } from "../../../src/shared/document-wording";
import { idArg, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";

export const receivablesSchemas = {
  "receivables.getAging": noArgs,
  // The document language the reminder is written in.
  "receivables.getReminder": z.object({ customerId: idArg, language: z.enum(DOCUMENT_LANGUAGES) }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
