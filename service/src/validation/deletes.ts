// Argument schemas for service/src/routes/deletes.ts — the dependent-aware
// delete dry-run. entityType is a guard-registry key, not a publicId.
import { idArg, z } from "./common";

export const deletesSchemas: Record<string, z.ZodTypeAny> = {
  "entities.deleteAnalyze": z
    .object({
      entityType: z.string().min(1).max(64),
      id: idArg,
    })
    .passthrough(),
};
