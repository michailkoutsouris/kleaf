import { rpcMutation } from "@/lib/rpc-client";
import type { PaymentMethod } from "@/shared/vocabularies";
import { api, type RpcResult } from "@/lib/rpc-api";
import { type PaymentStatus } from "@/shared/vocabularies";
import { saleSums, type PaidRecord } from "@/features/payments/payments-storage";

/** A sale with its lines and payments, as customerSales.listCustomerSales returns it. */
export type CustomerSaleRecord = RpcResult<"customerSales.listCustomerSales">[number];

/** A sale as its payments are shown and changed. */
export const paidSale = (sale: CustomerSaleRecord): PaidRecord => ({
  kind: "customer_sale",
  id: sale.id,
  currency: sale.currency,
  ...saleSums(sale),
});

type CustomerSaleMutationPayload = {
  customerId: string | null;
  date: string;
  paymentMethod: PaymentMethod;
  paymentStatus?: PaymentStatus;
  paidAmount?: number;
  notes?: string;
  items: Array<{
    id?: string;
    /** None only on a line another record's sale came with (a rental's). */
    catalogItemId?: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    /** The line's own group; null for Automatic, the customer's or the item's. */
    taxGroupId?: string | null;
    notes?: string;
    /** The serials or lots the line takes of the tracked item it sells (else the oldest go first). */
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number }>;
      }>;
};

/**
 * Saves a customer sale, new or edited, in one call. The service derives the
 * stock it moves from the lines (resolveCustomerSaleStockImpacts); a line
 * keeps its id, a new one gets one here.
 */
const upsertCustomerSale = async (id: string | undefined, payload: CustomerSaleMutationPayload, expectedVersion?: number): Promise<void> => {
  await rpcMutation(api.customerSales.upsertCustomerSale, {
    id,
    expectedVersion,
    customerId: payload.customerId ?? undefined,
    date: payload.date,
    paymentMethod: payload.paymentMethod,
    paymentStatus: payload.paymentStatus,
    paidAmount: payload.paidAmount,
    notes: payload.notes || undefined,
    items: payload.items.map((item) => ({
      id: item.id,
      catalogItemId: item.catalogItemId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      taxGroupId: item.taxGroupId,
      ...(item.serials?.length ? { serials: item.serials } : {}),
      ...(item.lots?.length ? { lots: item.lots } : {}),
      notes: item.notes || undefined,
    })),
  });
};

export const saveCustomerSale = (payload: CustomerSaleMutationPayload) => upsertCustomerSale(undefined, payload);

/** Saves an edit of `sale` (the row the window holds) on the version it was opened at. */
export const updateCustomerSale = (sale: Pick<CustomerSaleRecord, "id" | "version">, payload: CustomerSaleMutationPayload) =>
  upsertCustomerSale(sale.id, payload, sale.version);

export const deleteCustomerSale = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.customerSales.deleteCustomerSale, { id, ...options });
};
