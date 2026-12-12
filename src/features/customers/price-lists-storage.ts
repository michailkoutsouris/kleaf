// Customer price lists (tiered pricing). A committed write refreshes every
// read (query-client.ts).
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api, type RpcResult } from "@/lib/rpc-api";

export type PriceListRecord = RpcResult<"priceLists.listPriceLists">[number];

export interface PriceListSavePayload {
  /** An edit: the version the record was opened at. */
  version?: number;
  id?: string;
  name: string;
  adjustmentPercent?: number;
  /** Left out, a new list takes the business default and an edit keeps the list's. */
  pricesIncludeTax?: boolean;
  notes?: string;
  items: Array<{ catalogItemId: string; minQuantity: number; unitPrice: number }>;
}

export async function savePriceList({ version, ...input }: PriceListSavePayload): Promise<PriceListRecord> {
  const saved = await rpcMutation(api.priceLists.upsertPriceList, {
    ...input,
    ...(version != null ? { expectedVersion: version } : {}),
  });
  return saved;
}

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

