// Argument schemas for service/src/routes/activity.ts — the activity log list
// (any member) and reversal (owner/admin, gated in the handler).
import { idArg, listLimit, mutationBase, z } from "./common";
import type { RpcTable } from "../routes/types";

export const activitySchemas = {
  // Handler clamps to 1..300 itself; listLimit just bounds the type.
  "activity.list": z.object({ limit: listLimit }).passthrough(),
  "activity.reverseAnalyze": z.object({ id: idArg }).passthrough(),
  "activity.reverse": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
