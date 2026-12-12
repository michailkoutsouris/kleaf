import { calendarDate, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

export const accountantSchemas = {
  "accountant.getExport": z
    .object({ from: calendarDate, to: calendarDate }),
} satisfies RpcTable<z.ZodTypeAny>;
