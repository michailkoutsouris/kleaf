// Argument schemas for worker/src/routes/accountant.ts.
import { dateString, mutationBase, z } from "./common";

export const accountantSchemas: Record<string, z.ZodTypeAny> = {
  "accountant.getExport": z
    .object({ from: dateString, to: dateString })
    .passthrough(),
  "accountant.emailExport": z
    .object({
      ...mutationBase,
      from: dateString,
      to: dateString,
      recipient: z.string().max(320),
    })
    .passthrough(),
};
