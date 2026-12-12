import { LIST_MAX } from "../../../src/shared/field-limits";
import { idArg, mutationBase, pageSize, z } from "./common";
import type { RpcTable } from "../routes/types";

export const activitySchemas = {
  "activity.list": z.object({ limit: pageSize(LIST_MAX.activity), entityPublicId: idArg.optional() }).passthrough(),
  "activity.reverseAnalyze": z.object({ id: idArg }).passthrough(),
  "activity.reverse": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
