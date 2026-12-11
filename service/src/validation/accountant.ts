// Argument schemas for service/src/routes/accountant.ts.
import { calendarDate, z } from "./common";
import type { RpcTable } from "../routes/types";

export const accountantSchemas = {
  "accountant.getExport": z
    .object({ from: calendarDate, to: calendarDate })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
