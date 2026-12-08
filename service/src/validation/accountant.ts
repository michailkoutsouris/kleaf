// Argument schemas for service/src/routes/accountant.ts.
import { dateString, z } from "./common";
import type { RpcTable } from "../routes/types";

export const accountantSchemas = {
  "accountant.getExport": z
    .object({ from: dateString, to: dateString })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
