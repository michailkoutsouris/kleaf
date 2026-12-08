// Agent grants (Settings > Agent access): server-authoritative writes via
// rpcMutation with a fresh clientMutationId, then invalidateRpc; the list is
// read with useRpcQuery(api.agentGrants.listGrants).
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";

/** The parts of the business file a grant switches on or off (service/src/local/schema.ts AGENT_AREAS). */
export const AGENT_AREAS = ["sales", "stock", "purchasing", "schedule", "workshop", "stays", "business"] as const;
export type AgentArea = (typeof AGENT_AREAS)[number];

/** What a grant lets its agent do: the switches the person sets. */
export interface AgentGrantSwitches {
  enabled: boolean;
  canRead: boolean;
  canChange: boolean;
  canSeePrices: boolean;
  areas: AgentArea[];
}

/** A grant that still works. `clientLabel` is what the agent's client last reported: a label only. */
export interface AgentGrant extends AgentGrantSwitches {
  id: string;
  agentName: string;
  /** The logo picked for the agent (src/components/agents/agent-icons.tsx); null on a grant made before logos. */
  icon: string | null;
  clientLabel: string | null;
  /** When the agent last called, since the app started. */
  lastUsedAt: number | null;
  /** The agent's client is attached to the app this moment. */
  connected: boolean;
  createdAt: string;
  changesToday: number;
  changesTotal: number;
}

const GRANT_QUERIES = [rpcApi.agentGrants.listGrants];

/** Creates a grant; its token comes back this once and is never shown again. */
export async function createAgentGrant(agentName: string, icon?: string): Promise<AgentGrant & { token: string }> {
  const grant = await rpcMutation<AgentGrant & { token: string }>(rpcApi.agentGrants.createGrant, {
    agentName,
    icon,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(GRANT_QUERIES);
  return grant;
}

/** Changes a grant's switches: its agent's next call follows them. */
export async function updateAgentGrant(id: string, switches: Partial<AgentGrantSwitches>): Promise<void> {
  await rpcMutation(rpcApi.agentGrants.updateGrant, { id, ...switches, clientMutationId: createClientMutationId() });
  invalidateRpc(GRANT_QUERIES);
}

/** Revokes a grant: its agent's next call is refused. */
export async function revokeAgentGrant(id: string): Promise<void> {
  await rpcMutation(rpcApi.agentGrants.revokeGrant, { id, clientMutationId: createClientMutationId() });
  invalidateRpc(GRANT_QUERIES);
}
