// Argument schemas for worker/src/routes/receivables.ts.
import { idArg, noArgs, z } from "./common";

export const receivablesSchemas: Record<string, z.ZodTypeAny> = {
  "receivables.getAging": noArgs,
  // The document language the reminder is written in.
  "receivables.getReminder": z.object({ customerId: idArg, language: z.enum(["el", "en"]) }).passthrough(),
};
