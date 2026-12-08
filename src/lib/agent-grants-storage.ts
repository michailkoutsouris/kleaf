// Agent grants (Settings > Agent access): server-authoritative writes via
// rpcMutation with a fresh clientMutationId; the list is read with
// useRpcQuery(api.agentGrants.listGrants).
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import type { AgentArea } from "@/shared/agent-access";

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


/** Creates a grant; its token comes back this once and is never shown again. */
export async function createAgentGrant(agentName: string, icon?: string): Promise<AgentGrant & { token: string }> {
  const grant = await rpcMutation<AgentGrant & { token: string }>(api.agentGrants.createGrant, {
    agentName,
    icon,
    clientMutationId: createClientMutationId(),
  });
  return grant;
}

/** Changes a grant's switches: its agent's next call follows them. */
export async function updateAgentGrant(id: string, switches: Partial<AgentGrantSwitches>): Promise<void> {
  await rpcMutation(api.agentGrants.updateGrant, { id, ...switches, clientMutationId: createClientMutationId() });
}

/** Revokes a grant: its agent's next call is refused. */
export async function revokeAgentGrant(id: string): Promise<void> {
  await rpcMutation(api.agentGrants.revokeGrant, { id, clientMutationId: createClientMutationId() });
}
