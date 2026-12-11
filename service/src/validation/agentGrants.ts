// Argument schemas for service/src/routes/agentGrants.ts.
import { AGENT_AREAS, AGENT_ICONS, AGENT_NAME_MAX } from "../../../src/shared/agent-access";
import { idArg, mutationBase, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";

/** A grant's switches. Create fills in what is left out; update changes only what is sent. */
const permissions = {
  enabled: z.boolean().optional(),
  canRead: z.boolean().optional(),
  canChange: z.boolean().optional(),
  canSeePrices: z.boolean().optional(),
  areas: z.array(z.enum(AGENT_AREAS)).max(AGENT_AREAS.length).optional(),
};

export const agentGrantsSchemas = {
  "agentGrants.listGrants": noArgs,
  "agentGrants.createGrant": z
    .object({ ...mutationBase, ...permissions, agentName: z.string().trim().min(1).max(AGENT_NAME_MAX), icon: z.enum(AGENT_ICONS).nullable().optional() })
    .passthrough(),
  "agentGrants.updateGrant": z.object({ ...mutationBase, ...permissions, id: idArg }).passthrough(),
  "agentGrants.revokeGrant": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
