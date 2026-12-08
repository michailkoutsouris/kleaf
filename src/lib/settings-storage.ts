// Business-file settings writes.
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { api, type RpcName } from "@/lib/rpc-api";


/** One settings write with a fresh client mutation id. */
export const saveSettingsChange = <T = unknown>(rpc: RpcName, args: object): Promise<T> =>
  rpcMutation<T>(rpc, { ...args, clientMutationId: createClientMutationId() });

/** Purchase orders at or over the threshold need approving; null turns approvals off. */
export const saveProcurementSettings = (settings: { poApprovalThreshold: number | null }) =>
  saveSettingsChange(api.settings.updateProcurementSettings, settings);
