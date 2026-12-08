// Argument schemas for service/src/routes/receivables.ts.
import { DOCUMENT_LANGUAGES } from "../../../src/shared/document-wording";
import { idArg, noArgs, z } from "./common";

export const receivablesSchemas: Record<string, z.ZodTypeAny> = {
  "receivables.getAging": noArgs,
  // The document language the reminder is written in.
  "receivables.getReminder": z.object({ customerId: idArg, language: z.enum(DOCUMENT_LANGUAGES) }).passthrough(),
};
