// Argument schemas for worker/src/routes/receivables.ts.
import { idArg, mutationBase, noArgs, z } from "./common";

export const receivablesSchemas: Record<string, z.ZodTypeAny> = {
  "receivables.getAging": noArgs,
  "receivables.sendReminder": z
    .object({
      ...mutationBase,
      customerId: idArg,
      to: z.string().max(320).optional().nullable(),
      subject: z.string().max(300).optional().nullable(),
      message: z.string().max(5000).optional().nullable(),
      language: z.string().max(16).optional().nullable(),
    })
    .passthrough(),
};
