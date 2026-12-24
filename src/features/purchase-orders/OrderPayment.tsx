import { VocabularyBadge } from "@/components/ui/badge";
import type { PaidRecord } from "@/features/payments/payments-storage";
import { PAYMENT_STATUS } from "@/lib/payment-vocabularies";
import type { Bill, PurchaseOrder } from "./purchase-orders-storage";

export const BillStatusBadge = ({ status }: { status: Bill["status"] }) => (
  <VocabularyBadge vocabulary={PAYMENT_STATUS} value={status} />
);

/** What the bill form edits: a bill as the Expenses tab lists it, or a purchase order seen as one. */
export type BillTarget = Pick<Bill, "id" | "name" | "status" | "paidAmount" | "payments" | "amount" | "version" | "supplierId" | "date" | "dueDate" | "kind" | "orderStatus"> & { currency?: string | null };

/** A purchase order seen as a bill: an expense's title is its notes, an order has none. */
export function billFromOrder(order: PurchaseOrder): BillTarget {
  return {
    id: order.id,
    name: order.kind === "expense" ? order.notes || null : null,
    amount: order.total,
    currency: order.currency,
    status: order.paymentStatus,
    paidAmount: order.paidAmount,
    payments: order.payments,
    supplierId: order.supplierId,
    date: order.orderDate,
    dueDate: order.dueDate,
    kind: order.kind,
    orderStatus: order.status,
    version: order.version,
  };
}

/** A bill as its payments are shown and changed. */
export const paidBill = (bill: BillTarget): PaidRecord => ({
  kind: "purchase_order",
  id: bill.id,
  name: bill.name,
  version: bill.version,
  total: bill.amount,
  currency: bill.currency,
  paidAmount: bill.paidAmount,
  paymentStatus: bill.status,
  payments: bill.payments,
  paymentMethod: bill.payments.at(-1)?.paymentMethod ?? null,
  closed: bill.orderStatus === "cancelled",
});
