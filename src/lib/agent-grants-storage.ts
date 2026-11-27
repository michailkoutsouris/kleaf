// Agent grants (Settings > Agent access): server-authoritative writes via
// rpcMutation with a fresh clientMutationId, then invalidateRpc; the list is
// read with useRpcQuery(api.agentGrants.listGrants).
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";

/** A grant that still works. `clientLabel` is what the agent's client last reported: a label only. */
export interface AgentGrant {
  id: string;
  agentName: string;
  clientLabel: string | null;
  createdAt: string;
}

const GRANT_QUERIES = [rpcApi.agentGrants.listGrants];

/** Creates a grant; its token comes back this once and is never shown again. */
export async function createAgentGrant(agentName: string): Promise<AgentGrant & { token: string }> {
  const grant = await rpcMutation<AgentGrant & { token: string }>(rpcApi.agentGrants.createGrant, {
    agentName,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(GRANT_QUERIES);
  return grant;
}

/** Revokes a grant: its agent's next call is refused. */
export async function revokeAgentGrant(id: string): Promise<void> {
  await rpcMutation(rpcApi.agentGrants.revokeGrant, { id, clientMutationId: createClientMutationId() });
  invalidateRpc(GRANT_QUERIES);
}
