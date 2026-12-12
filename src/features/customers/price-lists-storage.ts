// Customer price lists (tiered pricing). A committed write refreshes every
// read (query-client.ts).
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";

export type PriceListRecord = RpcResult<"priceLists.listPriceLists">[number];

export type PriceListSavePayload = RpcArgs<"priceLists.upsertPriceList">;

export const savePriceList = (payload: PriceListSavePayload): Promise<PriceListRecord> => rpcMutation(api.priceLists.upsertPriceList, payload);

export async function deletePriceList(id: string, options: { cascade?: boolean } = {}): Promise<void> {
  await rpcMutation(api.priceLists.deletePriceList, { id, ...options });
}

/** One-shot price resolution for dialog lines (imperative — called on
 *  customer/item/quantity changes, not cached). */
export async function getResolvedPrices(
  customerId: string | undefined,
  lines: Array<{ catalogItemId: string; quantity: number }>,
) {
  return rpcQuery(api.priceLists.getResolvedPrices, {
    customerId: customerId || undefined,
    lines,
  });
}

