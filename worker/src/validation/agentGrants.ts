// Argument schemas for worker/src/routes/agentGrants.ts.
import { idArg, mutationBase, noArgs, z } from "./common";

export const agentGrantsSchemas: Record<string, z.ZodTypeAny> = {
  "agentGrants.listGrants": noArgs,
  "agentGrants.createGrant": z.object({ ...mutationBase, agentName: z.string().trim().min(1).max(100) }).passthrough(),
  "agentGrants.revokeGrant": z.object({ ...mutationBase, id: idArg }).passthrough(),
};
