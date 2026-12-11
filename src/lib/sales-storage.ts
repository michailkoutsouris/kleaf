import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import type { LineTax } from "@/shared/tax-engine";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";
import type { PurchaseOrderPaymentStatus } from "@/lib/purchase-orders-storage";
import { type ApiRow, toOptionalString } from "@/lib/catalog-storage";

/** A day's takings on the dashboard: a register closure, as registerClosures.list returns it. */
export interface DailySale {
  id: string;
  date: string;
  totalSales: number;
}

export interface CustomerSaleRecord {
  id: string;
  customerId: string | null;
  customerName: string;
  companyName?: string;
  date: string;
  /** The gross: what the customer pays. */
  amount: number;
  /** Sums of the lines' rounded net and tax. */
  netAmount?: number;
  taxAmount?: number;
  paymentMethod: string;
  paymentStatus?: PurchaseOrderPaymentStatus;
  paidAmount?: number;
  notes?: string;
  items: CustomerSaleItemRecord[];
}

export interface CustomerSaleItemRecord {
  id?: string;
  catalogItemId: string;
  templateId?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  /** Lines saved before tax groups; a line's taxes are in `taxes` now. */
  vatRate?: number;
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
  });
};

export const deleteRegisterClosure = async (id: string): Promise<void> => {
  await rpcMutation(api.registerClosures.deleteRegisterClosure, {
    id,
  });
};

export const getCustomerSales = async (): Promise<CustomerSaleRecord[]> =>
  rpcQuery<CustomerSaleRecord[]>(api.customerSales.listCustomerSales);
export const mapSaleItemResponse = (row: ApiRow): CustomerSaleItemRecord => ({
  id: toOptionalString(row.id ?? row.itemId),
  catalogItemId: String(row.catalogItemId ?? row.store_product_service_id ?? ""),
  templateId: toOptionalString(row.templateId ?? row.template_id),
  quantity: Number(row.quantity ?? 0),
  unitPrice: Number(row.unitPrice ?? row.unit_price ?? 0),
  discountAmount: Number(row.discountAmount ?? row.discount_amount ?? 0),
  vatRate: Number(row.vatRate ?? row.vat_rate ?? 0),
  lineTotal: Number(row.lineTotal ?? row.line_total ?? 0),
  notes: (row.notes ?? null) as string | null,
  name: (row.name ?? row.customName ?? row.custom_name ?? null) as
    | string
    | null,
  unitLabel: (row.unitLabel ?? row.unit_label ?? null) as string | null,
  categoryCode: (row.categoryCode ?? row.category_code ?? null) as
    | string
    | null,
  categoryLabel: (row.categoryLabel ?? row.category_label ?? null) as
    | string
    | null,
});

type CustomerSaleMutationPayload = {
  customerId: string | null;
  date: string;
  paymentMethod: string;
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
const upsertCustomerSale = async (id: string, payload: CustomerSaleMutationPayload): Promise<void> => {
  await rpcMutation(api.customerSales.upsertCustomerSale, {
    id,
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

export const updateCustomerSale = (id: string, payload: CustomerSaleMutationPayload) => upsertCustomerSale(id, payload);

export const deleteCustomerSale = async (id: string): Promise<void> => {
  await rpcMutation(api.customerSales.deleteCustomerSale, {
    id,
  });
};
