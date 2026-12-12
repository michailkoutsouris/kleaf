// Argument schemas for service/src/routes/deletes.ts, the dependent-aware
// delete dry run: the record's public id, which also says its type.
import { idArg, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

export const deletesSchemas = {
  "entities.deleteAnalyze": z.object({ id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
