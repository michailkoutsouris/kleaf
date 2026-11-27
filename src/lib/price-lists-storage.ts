// Client data layer for customer price lists (tiered pricing). Reads go
// through useRpcQuery(api.priceLists.listPriceLists / getResolvedPrices);
// writes are awaited RPC mutations (fresh clientMutationId + invalidate).
import { createClientMutationId, rpcApi, rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export interface PriceListTier {
  id?: string; // PLI-
  catalogItemId: string; // PSV-
  minQuantity: number;
  unitPrice: number;
}

export interface PriceListRecord {
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  id: string; // PLS-
  name: string;
  adjustmentPercent: number;
  /** Whether the list's prices include tax. */
  pricesIncludeTax: boolean;
  notes: string | null;
  items: PriceListTier[];
  createdAt: number;
  updatedAt: number | null;
}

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

export type ResolvedPriceSource = "tier" | "adjustment" | "default";

export interface ResolvedPrice {
  catalogItemId: string;
  quantity: number;
  unitPrice: number | null;
  source: ResolvedPriceSource;
  minQuantity?: number;
  /** A list's price as the list says; a catalog price as the business default says. */
  pricesIncludeTax: boolean;
}

export interface ResolvedPricesResult {
  priceListId: string | null;
  priceListName: string | null;
  prices: ResolvedPrice[];
}

export interface CreditStatus {
  creditLimit: number | null;
  outstanding: number;
  available: number | null;
}

// A list's tax setting decides what its resolved prices include.
const PRICE_LIST_QUERIES = [rpcApi.priceLists.listPriceLists, rpcApi.priceLists.getResolvedPrices];

export async function savePriceList({ version, ...input }: PriceListSavePayload): Promise<PriceListRecord> {
  const saved = await rpcMutation<PriceListRecord>(rpcApi.priceLists.upsertPriceList, {
    ...input,
    ...(version != null ? { expectedVersion: version } : {}),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(PRICE_LIST_QUERIES);
  return saved;
}

export async function deletePriceList(id: string): Promise<void> {
  await rpcMutation(rpcApi.priceLists.deletePriceList, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(PRICE_LIST_QUERIES);
}

/** One-shot price resolution for dialog lines (imperative — called on
 *  customer/item/quantity changes, not cached). */
export async function getResolvedPrices(
  customerId: string | undefined,
  lines: Array<{ catalogItemId: string; quantity: number }>,
): Promise<ResolvedPricesResult> {
  return rpcQuery<ResolvedPricesResult>(rpcApi.priceLists.getResolvedPrices, {
    customerId: customerId || undefined,
    lines,
  });
}

/** Soft credit check for the sale dialog (warn-only). */
export async function getCreditStatus(customerId: string): Promise<CreditStatus> {
  return rpcQuery<CreditStatus>(rpcApi.customers.getCreditStatus, { customerId });
}
