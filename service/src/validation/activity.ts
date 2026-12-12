import { idArg, mutationBase, pageSize, z } from "./common";
import type { RpcTable } from "../routes/types";

export const activitySchemas = {
  "activity.list": z.object({ limit: pageSize(300), entityPublicId: z.string().max(64).optional() }).passthrough(),
  "activity.reverseAnalyze": z.object({ id: idArg }).passthrough(),
  "activity.reverse": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
