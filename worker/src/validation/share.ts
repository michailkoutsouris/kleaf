// Argument schemas for worker/src/routes/share.ts (org-scoped link management;
// the public /api/share endpoints validate inline).
import { idArg, mutationBase, optionalIdArg, z } from "./common";

export const shareSchemas: Record<string, z.ZodTypeAny> = {
  "share.listLinks": z.object({ entityId: optionalIdArg }).passthrough(),
  "share.createLink": z
    .object({
      ...mutationBase,
      entityType: z.enum(["quote", "invoice"]),
      entityId: idArg,
    })
    .passthrough(),
  "share.revokeLink": z.object({ ...mutationBase, id: idArg }).passthrough(),
};
