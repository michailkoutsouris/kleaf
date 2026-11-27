// Business-file settings writes. Every settings RPC refreshes the same pages,
// so a setting one page shows never goes stale after another page saves it.
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";

export const SETTINGS_RPC_QUERIES = [
  "settings.getSettings",
  "pageData.getDashboardPageData",
  "pageData.getRegisterClosurePageData",
] as const;

/** One settings write with a fresh client mutation id; then every settings page refreshes, plus `alsoRefresh`. */
export const saveSettingsChange = async <T = unknown>(
  rpc: string,
  args: object,
  alsoRefresh: readonly string[] = [],
): Promise<T> => {
  const result = await rpcMutation<T>(rpc, { ...args, clientMutationId: createClientMutationId() });
  invalidateRpc([...SETTINGS_RPC_QUERIES, ...alsoRefresh]);
  return result;
};

/** Purchase orders at or over the threshold need approving; null turns approvals off. */
export const saveProcurementSettings = (settings: { poApprovalThreshold: number | null }) =>
  saveSettingsChange(rpcApi.settings.updateProcurementSettings, settings);
