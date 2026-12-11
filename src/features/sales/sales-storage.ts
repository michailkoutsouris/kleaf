import { rpcMutation } from "@/lib/rpc-client";
import type { LineTax } from "@/shared/tax-engine";
import type { PaymentMethod } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";
import type { PurchaseOrderPaymentStatus } from "@/features/suppliers-orders/purchase-orders-storage";

/** A day's takings on the dashboard: a register closure, as registerClosures.list returns it. */
export interface DailySale {
  id: string;
  date: string;
  totalSales: number;
}

export interface CustomerSaleRecord {
  id: string;
  /** The version this row was loaded at: an edit sends it back so a stale save is refused. */
  version?: number;
  customerId: string | null;
  customerName: string;
  companyName?: string;
  date: string;
  /** The gross: what the customer pays. */
  amount: number;
  /** Sums of the lines' rounded net and tax. */
  netAmount?: number;
  taxAmount?: number;
  paymentMethod: PaymentMethod;
  paymentStatus?: PurchaseOrderPaymentStatus;
  paidAmount?: number;
  notes?: string;
  /** The record that made the sale by itself (quote, repair_order, rental_agreement, vehicle_sales_listing) and its id; recordNote words it. */
  sourceType?: string;
  sourceId?: string;
  items: CustomerSaleItemRecord[];
}

export interface CustomerSaleItemRecord {
  id?: string;
  catalogItemId: string;
  templateId?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  lineTotal: number;
  /** The tax group the line used, its net and tax, and the codes as they were when saved. */
  taxGroupId?: string | null;
  netAmount?: number;
  taxAmount?: number;
  taxes?: LineTax[];
  notes?: string | null;
  name?: string | null;
  unitLabel?: string | null;
  categoryCode?: string | null;
  categoryLabel?: string | null;
  /** The serials or lots the line took of a tracked item. */
  serials?: string[];
  lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
}

interface CustomerSaleItemStockImpact {
  id: string;
  customerSaleId: string;
  customerSaleItemId: string;
  inventoryItemId: string;
  quantityConsumed: number;
  impactSource: "made_in_house_component" | "bundle_child";
  sourceProductServiceId?: string;
  stockMovementId?: string;
  reversalMovementId?: string;
  notes?: string;
}

type RegisterClosureMutationPayload = {
  id?: string;
  date: string;
  openingCash?: number;
  cashSales: number;
  cardSales: number;
  totalSales: number;
  closingCash: number;
  notes?: string;
  locationId?: string | null;
  /** The version an edited closure was opened at: a newer save from another window refuses this one. */
  version?: number;
};

export const saveRegisterClosure = async (
  payload: RegisterClosureMutationPayload,
): Promise<void> => {
  const closureId = payload.id ?? publicIdWith("RCL");
  await rpcMutation(api.registerClosures.upsertRegisterClosure, {
    id: closureId,
    date: payload.date,
    openingCash: payload.openingCash,
    cashSales: payload.cashSales,
    cardSales: payload.cardSales,
    totalSales: payload.totalSales,
    closingCash: payload.closingCash,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
    expectedVersion: payload.id ? payload.version : undefined,
  });
};

export const deleteRegisterClosure = async (id: string): Promise<void> => {
  await rpcMutation(api.registerClosures.deleteRegisterClosure, {
    id,
  });
};

type CustomerSaleMutationPayload = {
  customerId: string | null;
  date: string;
  paymentMethod: PaymentMethod;
  paymentStatus?: "paid" | "partial" | "unpaid";
  paidAmount?: number;
  notes?: string;
  items: Array<{
    id?: string;
    catalogItemId: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    /** Only when the line overrides the customer's and the item's group. */
    taxGroupId?: string;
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
const upsertCustomerSale = async (id: string, payload: CustomerSaleMutationPayload, expectedVersion?: number): Promise<void> => {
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
      id: item.id ?? publicIdWith("SLI"),
      catalogItemId: item.catalogItemId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      ...(item.taxGroupId ? { taxGroupId: item.taxGroupId } : {}),
      ...(item.serials?.length ? { serials: item.serials } : {}),
      ...(item.lots?.length ? { lots: item.lots } : {}),
      notes: item.notes || undefined,
    })),
  });
};

export const saveCustomerSale = (payload: CustomerSaleMutationPayload) => upsertCustomerSale(publicIdWith("SAL"), payload);

/** Saves an edit of `sale` (the row the window holds) on the version it was opened at. */
export const updateCustomerSale = (sale: Pick<CustomerSaleRecord, "id" | "version">, payload: CustomerSaleMutationPayload) =>
  upsertCustomerSale(sale.id, payload, sale.version);

export const deleteCustomerSale = async (id: string): Promise<void> => {
  await rpcMutation(api.customerSales.deleteCustomerSale, {
    id,
  });
};
