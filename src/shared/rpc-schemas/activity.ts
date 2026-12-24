import { LIST_MAX } from "../field-limits";
import { idArg, mutationBase, pageSize, shortText, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

export const activitySchemas = {
  "activity.list": z.object({ limit: pageSize(LIST_MAX.activity), entityId: idArg.optional() }),
  "activity.findBulkChanges": z.object({ q: shortText }),
  "activity.listBulkItems": z.object({ id: idArg, q: shortText.optional() }),
  "activity.reverseAnalyze": z.object({ id: idArg }),
  "activity.reverse": z
    .object({ ...mutationBase, id: idArg }),
} satisfies RpcTable<z.ZodTypeAny>;
