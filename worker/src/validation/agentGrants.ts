// Argument schemas for worker/src/routes/agentGrants.ts.
import { AGENT_AREAS } from "../local/schema";
import { idArg, mutationBase, noArgs, z } from "./common";

/** A grant's switches and limits. Create fills in what is left out; update changes only what is sent. */
const permissions = {
  enabled: z.boolean().optional(),
  canRead: z.boolean().optional(),
  canChange: z.boolean().optional(),
  canSeePrices: z.boolean().optional(),
  areas: z.array(z.enum(AGENT_AREAS)).max(AGENT_AREAS.length).optional(),
  /** When access ends, in epoch milliseconds; null: it does not end. */
  expiresAt: z.number().int().positive().nullable().optional(),
  dailyChangeCap: z.number().int().min(1).max(1000).optional(),
};

export const agentGrantsSchemas: Record<string, z.ZodTypeAny> = {
  "agentGrants.listGrants": noArgs,
  "agentGrants.createGrant": z.object({ ...mutationBase, ...permissions, agentName: z.string().trim().min(1).max(100) }).passthrough(),
  "agentGrants.updateGrant": z.object({ ...mutationBase, ...permissions, id: idArg }).passthrough(),
  "agentGrants.revokeGrant": z.object({ ...mutationBase, id: idArg }).passthrough(),
};
