import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { PAYMENT_STATUSES, PaymentMethod, PURCHASE_ORDER_STATUSES, PurchaseOrderKind, RecurringExpenseCadence } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";

/** A supplier bill as the Expenses tab lists it: a purchase order seen as an expense (service listExpenses). */
export interface Bill {
  id: string;
  supplierId: string;
  /** An expense's own title (the PO notes); none for an order. */
  name?: string | null;
  amount: number;
  /** The bill's own currency (ISO 4217); null means the business currency. */
  currency?: string | null;
  status: PurchaseOrderPaymentStatus;
  paidAmount: number;
  date: string;
  createdAt?: number;
  updatedAt?: number;
  version?: number;
  kind: PurchaseOrderKind;
  orderStatus?: string;
}

export type PurchaseOrderStatus = EnumValue<typeof PURCHASE_ORDER_STATUSES>;
export type PurchaseOrderPaymentStatus = EnumValue<typeof PAYMENT_STATUSES>;

export interface PurchaseOrderItem {
  id?: string;
  itemId: string;
  sku?: string;
  itemName?: string;
  /** The item's serial or lot tracking, as the order reads it. */
  trackingMode?: "serial" | "lot" | null;
  description?: string;
  quantityOrdered: number;
  quantityReceived?: number;
  unitPrice: number;
  discountPercent?: number;
  /** The line's own tax group; none takes the business default. */
  taxGroupId?: string | null;
  /** The gross, through the tax engine. */
  lineTotal?: number;
  netAmount?: number;
  taxAmount?: number;
  notes?: string;
}

interface PurchaseOrderReceipt {
  id: string;
  receivedDate: string;
  notes?: string;
  createdAt?: string;
  items?: {
    id?: string;
    itemId: string;
    orderItemId?: string;
    quantityReceived: number;
    notes?: string;
  }[];
}

export interface PurchaseOrder {
  id: string;
  kind: PurchaseOrderKind;
  supplierId: string;
  supplierName?: string;
  supplierEmail?: string;
  supplierPhone?: string;
  status: PurchaseOrderStatus;
  orderDate: string;
  expectedDate?: string;
  receivedDate?: string;
  subtotal: number;
  taxAmount: number;
  shippingCost?: number;
  discountAmount?: number;
  total: number;
   paidAmount?: number;
  currency: string;
  paymentStatus: PurchaseOrderPaymentStatus;
  paymentMethod?: PaymentMethod;
  paymentReference?: string;
  shippingAddress?: string;
  notes?: string;
  internalNotes?: string;
  /** "auto_replenishment" for a draft the low-stock run made; recordNote words it. */
  sourceType?: string;
  createdBy?: number;
  approvedBy?: number;
  approvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  itemCount?: number;
  locationId?: string | null;
  items?: PurchaseOrderItem[];
  receipts?: PurchaseOrderReceipt[];
  version?: number;
}

/** What the bill form edits: the header. Payment is saved on its own (savePayment). */
export type BillHeader = Pick<Bill, "supplierId" | "amount" | "date"> &
  Partial<Pick<Bill, "id" | "name" | "kind" | "orderStatus" | "version">>;

/** A bill is a purchase order; a new one is an expense, whose amount is its subtotal. */
export const saveBill = async (bill: BillHeader): Promise<void> => {
  // An order's amount is the sum of its lines and its notes are its own: only an expense saves either.
  const isExpense = bill.kind !== "order";
  // No payment fields: the server keeps the payment it has (a new bill is unpaid).
  await rpcMutation(api.purchaseOrders.upsertPurchaseOrder, {
    ...(bill.id ? { id: bill.id } : { kind: "expense" }),
    // An edit names the version it was made on: a bill changed elsewhere meanwhile is refused, not overwritten.
    ...(bill.id && bill.version != null ? { expectedVersion: bill.version } : {}),
    supplierId: bill.supplierId,
    orderDate: bill.date,
    status: (bill.orderStatus as PurchaseOrderStatus | undefined) ?? "draft",
    shippingCost: 0,
    discountAmount: 0,
    ...(isExpense ? { subtotal: Number(bill.amount) || 0, notes: bill.name?.trim() || undefined } : {}),
  });
};

export const deleteBill = async (id: string): Promise<void> => {
  await rpcMutation(api.purchaseOrders.deletePurchaseOrder, {
    id,
  });
};

// Payment-only update for a purchase order / bill. Sends ONLY the payment
// fields, so the order's status, line items, subtotal, shipping and discount are
// left untouched server-side (the sparse-update path). Safe for both expenses
// and orders — used by "Manage payment" on both tabs. The
// server clamps a partial amount and derives paid/unpaid.
export const savePayment = async (
  id: string,
  status: Bill["status"],
  paidAmount: number,
): Promise<void> => {
  await rpcMutation(api.purchaseOrders.upsertPurchaseOrder, {
    id,
    paymentStatus: status,
    paidAmount,
  });
};

export interface ReplenishmentResult {
  ordersCreated: number;
  createdOrders: Array<{ purchaseOrderId: string; supplierId: string; lineCount: number }>;
  skipped: Array<{ itemId: string; itemName: string }>;
}

/** Approves an over-threshold purchase order. */
export const approvePurchaseOrder = async (id: string, version: number | undefined): Promise<PurchaseOrder> => {
  const saved = await rpcMutation<PurchaseOrder>(
    api.purchaseOrders.approvePurchaseOrder,
    { id, expectedVersion: version },
  );
  return saved;
};

export const savePurchaseOrder = async (
  order: Partial<PurchaseOrder> & { items: PurchaseOrderItem[] },
): Promise<PurchaseOrder> => {
  const isUpdate = Boolean(order.id);
  const orderId = isUpdate ? String(order.id) : publicIdWith("POR");
  const hasItems = Boolean(order.items && order.items.length > 0);

  // Status-only patch keeps its dedicated server path (no item replacement).
  if (isUpdate && !hasItems && typeof order.status === "string") {
    const saved = await rpcMutation<PurchaseOrder>(
      api.purchaseOrders.updatePurchaseOrderStatus,
      { id: orderId, status: order.status, ...(order.version != null ? { expectedVersion: order.version } : {}) },
    );
    return saved;
  }

  const normalizedItems = (order.items ?? []).map((item) => ({
    ...item,
    id: item.id ? String(item.id) : publicIdWith("POI"),
  }));
  const saved = await rpcMutation<PurchaseOrder>(
    api.purchaseOrders.upsertPurchaseOrder,
    {
      id: orderId,
      // An edit names the version it was made on (a new order has none).
      ...(isUpdate && order.version != null ? { expectedVersion: order.version } : {}),
      supplierId: order.supplierId,
      status: order.status,
      orderDate: order.orderDate,
      expectedDate: order.expectedDate,
      shippingCost: order.shippingCost,
      discountAmount: order.discountAmount,
      currency: order.currency,
      paymentStatus: order.paymentStatus,
      // Server clamps this to [0, total] for "partial"; ignored for paid/unpaid.
      paidAmount: order.paidAmount,
      paymentMethod: order.paymentMethod,
      paymentReference: order.paymentReference,
      shippingAddress: order.shippingAddress,
      notes: order.notes,
      internalNotes: order.internalNotes,
      locationId: order.locationId ?? undefined,
      // Sparse update (no items array) leaves existing line items untouched
      // server-side; sending items replaces them.
      items: hasItems
        ? normalizedItems.map((item) => ({
            id: item.id,
            itemId: item.itemId,
            description: item.description,
            quantityOrdered: item.quantityOrdered,
            unitPrice: item.unitPrice,
            discountPercent: item.discountPercent,
            taxGroupId: item.taxGroupId ?? undefined,
            notes: item.notes,
          }))
        : isUpdate
          ? undefined
          : [],
    },
  );
  return saved;
};

/** Create draft POs from low-stock items, grouped by preferred supplier. */
export const createReplenishmentDraft = async (
  options: { itemIds?: string[] } = {},
): Promise<ReplenishmentResult> => {
  const result = await rpcMutation<ReplenishmentResult>(
    api.purchaseOrders.createReplenishmentDraft,
    { itemIds: options.itemIds },
  );
  return result;
};

export const receivePurchaseOrder = async (
  orderId: string,
  version: number | undefined,
  items: {
    orderItemId: string;
    quantityReceived: number;
    notes?: string;
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
  }[],
  notes?: string,
): Promise<{
  receiptId: string;
  orderStatus: PurchaseOrderStatus;
}> => {
  // The service refuses a quantity that is not above zero.
  const receiptId = publicIdWith("RCT");
  const receiptItemIds = items.map(() => publicIdWith("RCI"));
  return rpcMutation<{
    receiptId: string;
    orderStatus: PurchaseOrderStatus;
  }>(api.purchaseOrders.receivePurchaseOrder, {
    id: orderId,
    expectedVersion: version,
    receiptId,
    items: items.map((item, index) => ({
      ...item,
      receiptItemId: receiptItemIds[index],
    })),
    notes,
  });
};

export const deletePurchaseOrder = async (id: string): Promise<void> => {
  await rpcMutation(api.purchaseOrders.deletePurchaseOrder, {
    id,
  });
};

export interface RecurringExpenseRecord {
  id: string;
  name: string;
  supplierId: string | null;
  amount: number;
  cadence: RecurringExpenseCadence;
  nextDueDate: string;
  isActive: boolean;
  notes?: string;
  version: number;
}

export const saveRecurringExpense = async (payload: {
  id?: string;
  /** The version an edit was made on (a new expense has none). */
  expectedVersion?: number;
  name: string;
  supplierId?: string | null;
  amount: number;
  cadence: RecurringExpenseCadence;
  nextDueDate: string;
  isActive?: boolean;
  notes?: string;
}): Promise<RecurringExpenseRecord> => {
  const id = payload.id ?? publicIdWith("REX");
  const saved = await rpcMutation<RecurringExpenseRecord>(
    api.recurringExpenses.upsertRecurringExpense,
    { ...payload, id },
  );
  return saved;
};

export const deleteRecurringExpense = async (id: string): Promise<void> => {
  await rpcMutation(api.recurringExpenses.deleteRecurringExpense, {
    id,
  });
};

export const generateRecurringExpenseBill = async (
  id: string,
  version: number,
): Promise<{ billId: string; generatedForDate: string }> => {
  const result = await rpcMutation<{ billId: string; generatedForDate: string }>(
    api.recurringExpenses.generateRecurringExpenseBill,
    { id, expectedVersion: version, billId: publicIdWith("POR") },
  );
  return result ?? { billId: "", generatedForDate: "" };
};
