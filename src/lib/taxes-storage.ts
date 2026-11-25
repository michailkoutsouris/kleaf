// Tax codes and tax groups: business-file settings the country preset seeded.
// Read them with useTaxSettings() (src/hooks/use-tax-settings.ts); a save adds
// or replaces one code or group by its id, and saved sales keep their snapshot.
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import type { TaxCode, TaxGroup } from "@/shared/tax-engine";

const TAX_RPC_QUERIES = ["settings.getSettings"] as const;

export const saveTaxCode = async (code: TaxCode) => {
  await rpcMutation(rpcApi.settings.saveTaxCode, { ...code, clientMutationId: createClientMutationId() });
  invalidateRpc(TAX_RPC_QUERIES);
};

export const saveTaxGroup = async (group: TaxGroup, { isDefault = false } = {}) => {
  await rpcMutation(rpcApi.settings.saveTaxGroup, { ...group, isDefault, clientMutationId: createClientMutationId() });
  invalidateRpc(TAX_RPC_QUERIES);
};
