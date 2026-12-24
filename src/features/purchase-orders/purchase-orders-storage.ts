import { rpcMutation } from "@/lib/rpc-client";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";
import type { PurchaseOrderStatus } from "@/shared/vocabularies";

/** A supplier bill as the Expenses tab lists it: a purchase order seen as an expense (service listExpenses). */
export type Bill = RpcResult<"pageData.getExpensesPageData">["bills"][number];


/** An order line as purchaseOrders.getPurchaseOrder returns it. */
export type PurchaseOrderItem = NonNullable<NonNullable<RpcResult<"purchaseOrders.getPurchaseOrder">>["items"]>[number];

/** An order line as the order form saves it. */
export type PurchaseOrderLineDraft = Pick<PurchaseOrderItem, "itemId" | "quantityOrdered" | "unitPrice"> &
  Partial<Pick<PurchaseOrderItem, "id" | "description" | "discountPercent" | "taxGroupId" | "notes">>;

/** A purchase order as purchaseOrders.listPurchaseOrders returns it (getPurchaseOrder adds its items and receipts). */
export type PurchaseOrder = RpcResult<"purchaseOrders.listPurchaseOrders">[number];

/** What the bill form edits: the header. Payment is saved on its own (savePayment). */
export type BillHeader = Pick<Bill, "supplierId" | "amount" | "date"> &
  Partial<Pick<Bill, "id" | "name" | "kind" | "version">>;

/** A bill is a purchase order; a new one is an expense, whose amount is its subtotal. */
export const saveBill = async (bill: BillHeader): Promise<void> => {
  // An order's amount is its lines, shipping and discount, and its notes are its own: only an expense saves these.
  const isExpense = bill.kind !== "order";
  // No payment fields: the server keeps the payment it has (a new bill is unpaid).
  await rpcMutation(api.purchaseOrders.upsertPurchaseOrder, {
    ...(bill.id ? { id: bill.id } : { kind: "expense" }),
    // An edit names the version it was made on: a bill changed elsewhere meanwhile is refused, not overwritten.
    ...(bill.id && bill.version != null ? { expectedVersion: bill.version } : {}),
    supplierId: bill.supplierId,
    orderDate: bill.date,
    ...(isExpense ? { subtotal: Number(bill.amount) || 0, shippingCost: 0, discountAmount: 0, notes: bill.name?.trim() || null } : {}),
  });
};

export const deleteBill = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.purchaseOrders.deletePurchaseOrder, { id, ...options });
};

// Payment-only update for a purchase order / bill. Sends ONLY the payment
// fields, so the order's status, line items, subtotal, shipping and discount are
// left untouched server-side (the sparse-update path). Safe for both expenses
// and orders — used by "Manage payment" on both tabs. The
// server clamps a partial amount and derives paid/unpaid.
export const savePayment = (
  bill: Pick<Bill, "id" | "version">,
  status: Bill["status"],
  paidAmount: number,
): Promise<PurchaseOrder> =>
  rpcMutation(api.purchaseOrders.upsertPurchaseOrder, {
    id: bill.id,
    expectedVersion: bill.version,
    paymentStatus: status,
    paidAmount,
  });

export interface ReplenishmentResult {
  ordersCreated: number;
  createdOrders: Array<{ purchaseOrderId: string; supplierId: string; lineCount: number }>;
  skipped: Array<{ itemId: string; itemName: string }>;
}

/** Approves an over-threshold purchase order. */
export const approvePurchaseOrder = async (id: string, version: number | undefined): Promise<PurchaseOrder> => {
  const saved = await rpcMutation(
    api.purchaseOrders.approvePurchaseOrder,
    { id, expectedVersion: version },
  );
  return saved;
};

/** What the order form edits. Its status and payment have their own menus, so a save never sends either. */
type PurchaseOrderDraft = Pick<PurchaseOrder, "supplierId"> &
  Partial<Pick<PurchaseOrder, "id" | "version" | "orderDate" | "expectedDate" | "shippingCost" | "discountAmount" | "currency" | "notes" | "internalNotes" | "locationId">> & {
    items: PurchaseOrderLineDraft[];
  };

export const savePurchaseOrder = (order: PurchaseOrderDraft): Promise<PurchaseOrder> =>
  rpcMutation(
    api.purchaseOrders.upsertPurchaseOrder,
    {
      // An edit names the version it was made on (a new order has none).
      ...(order.id ? { id: order.id, expectedVersion: order.version } : {}),
      supplierId: order.supplierId,
      orderDate: order.orderDate,
      // Null empties a field the form shows; one it does not show is left out, and keeps what it holds.
      expectedDate: order.expectedDate ?? null,
      shippingCost: order.shippingCost,
      discountAmount: order.discountAmount,
      currency: order.currency,
      notes: order.notes ?? null,
      internalNotes: order.internalNotes ?? null,
      locationId: order.locationId ?? undefined,
      // The form's lines replace the order's.
      items: order.items.map((item) => ({
        id: item.id ? String(item.id) : undefined,
        itemId: item.itemId,
        description: item.description,
        quantityOrdered: item.quantityOrdered,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        taxGroupId: item.taxGroupId ?? undefined,
        notes: item.notes,
      })),
    },
  );

/** Moves an order to `status` through the service's status path (no line replacement). */
export const updatePurchaseOrderStatus = (order: Pick<PurchaseOrder, "id" | "version">, status: PurchaseOrderStatus): Promise<PurchaseOrder> =>
  rpcMutation(api.purchaseOrders.updatePurchaseOrderStatus, { id: order.id, status, expectedVersion: order.version });

/** Create draft POs from low-stock items, grouped by preferred supplier. */
export const createReplenishmentDraft = async (
  options: { itemIds?: string[] } = {},
): Promise<ReplenishmentResult> => {
  const result = await rpcMutation(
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
  return rpcMutation(api.purchaseOrders.receivePurchaseOrder, { id: orderId, expectedVersion: version, items, notes });
};

export const deletePurchaseOrder = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.purchaseOrders.deletePurchaseOrder, { id, ...options });
};

export type RecurringExpenseRecord = RpcResult<"recurringExpenses.listRecurringExpenses">[number];

export const saveRecurringExpense = async (
  payload: RpcArgs<"recurringExpenses.upsertRecurringExpense">,
): Promise<RecurringExpenseRecord> => {
  return rpcMutation(api.recurringExpenses.upsertRecurringExpense, payload);
};

export const deleteRecurringExpense = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.recurringExpenses.deleteRecurringExpense, { id, ...options });
};

export const generateRecurringExpenseBill = async (
  id: string,
  version: number,
): Promise<{ billId: string; generatedForDate: string }> => {
  const result = await rpcMutation(
    api.recurringExpenses.generateRecurringExpenseBill,
    { id, expectedVersion: version },
  );
  return result ?? { billId: "", generatedForDate: "" };
};
