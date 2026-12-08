// Argument schemas for service/src/routes/accountant.ts.
import { dateString, z } from "./common";

export const accountantSchemas: Record<string, z.ZodTypeAny> = {
  "accountant.getExport": z
    .object({ from: dateString, to: dateString })
    .passthrough(),
};
