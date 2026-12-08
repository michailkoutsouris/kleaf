// Argument schemas for service/src/routes/activity.ts — the activity log list
// (any member) and reversal (owner/admin, gated in the handler).
import { idArg, listLimit, mutationBase, z } from "./common";

export const activitySchemas: Record<string, z.ZodTypeAny> = {
  // Handler clamps to 1..300 itself; listLimit just bounds the type.
  "activity.list": z.object({ limit: listLimit }).passthrough(),
  "activity.reverseAnalyze": z.object({ id: idArg }).passthrough(),
  "activity.reverse": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
};
