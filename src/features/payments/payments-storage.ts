import { useState } from "react";

import { api, type RpcResult } from "@/lib/rpc-api";
import { rpcMutation } from "@/lib/rpc-client";
import { saleTotal } from "@/shared/sale-returns";
import type { PaymentMethod, PaymentStatus } from "@/shared/vocabularies";

/** A payment of a sale, an order or an expense, as each of them lists its own. */
export type Payment = RpcResult<"customerSales.listCustomerSales">[number]["payments"][number];

/** Money paid back to a customer with a return. */
export type Refund = Pick<Payment, "id" | "date" | "amount" | "paymentMethod">;

/** What a record comes to and what is paid of it: what every payment's answer says anew. */
interface PaidSums {
  version: number;
  total: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  payments: Payment[];
  /** What was paid back for goods that came back, which `paidAmount` is without; none on an order or expense. */
  refunds?: Refund[];
  /** How it was paid last, or is expected to be. */
  paymentMethod: PaymentMethod | null;
  /** A cancelled order: nothing more is paid for it. */
  closed: boolean;
}

/** A record money is received or paid for, as its payments are shown and changed. */
export interface PaidRecord extends PaidSums {
  kind: "customer_sale" | "purchase_order";
  id: string;
  /** What the window calls it; its id when it has no name. */
  name?: string | null;
  currency?: string | null;
}

export interface PaymentDraft {
  paymentId?: string;
  date: string;
  amount: number;
  paymentMethod: PaymentMethod;
  reference: string;
}

/** The sums of a sale, and of an order or expense, as the service answers them. */
export const saleSums = (sale: RpcResult<"customerSales.listCustomerSales">[number]): PaidSums => ({
  // What came back is no longer owed.
  version: sale.version, total: saleTotal(sale, sale.currency), paidAmount: sale.paidAmount, paymentStatus: sale.paymentStatus, payments: sale.payments, paymentMethod: sale.paymentMethod, closed: false,
  refunds: sale.returns.flatMap(({ id, date, refundAmount, refundMethod }) => (refundAmount > 0 ? [{ id, date, amount: refundAmount, paymentMethod: refundMethod }] : [])),
});
const orderSums = (order: RpcResult<"purchaseOrders.recordPayment">): PaidSums => ({
  version: order.version, total: order.total, paidAmount: order.paidAmount, paymentStatus: order.paymentStatus, payments: order.payments,
  paymentMethod: order.paymentMethod ?? null, closed: order.status === "cancelled",
});

/** Records a payment of `record`, or changes the one `paymentId` names, and answers what is then paid. */
export const recordPayment = async ({ kind, id }: Pick<PaidRecord, "kind" | "id">, expectedVersion: number, payment: PaymentDraft): Promise<PaidSums> => {
  const args = { id, expectedVersion, ...payment };
  return kind === "customer_sale" ? saleSums(await rpcMutation(api.customerSales.recordPayment, args)) : orderSums(await rpcMutation(api.purchaseOrders.recordPayment, args));
};

export const deletePayment = async ({ kind, id }: Pick<PaidRecord, "kind" | "id">, expectedVersion: number, paymentId: string): Promise<PaidSums> => {
  const args = { id, expectedVersion, paymentId };
  return kind === "customer_sale" ? saleSums(await rpcMutation(api.customerSales.deletePayment, args)) : orderSums(await rpcMutation(api.purchaseOrders.deletePayment, args));
};

/** Hands a dialog what a payment left; `reapplied` when the record had been changed elsewhere before it. */
export type OnPaid = (saved: PaidSums, reapplied: boolean) => void;

/**
 * A record with its payments as they were last saved here: a dialog that keeps the record it opened
 * with then shows a new payment, and saves the rest at the version that payment left. After one
 * reapplied over a change made elsewhere it keeps the version it knows, so that its own save still
 * finds that change instead of writing over it.
 */
export function usePaidRecord<T extends PaidRecord>(opened: T | null): { record: T | null; onPaid: OnPaid } {
  const [saved, setSaved] = useState<{ id: string; sums: PaidSums; knows: number } | null>(null);
  const applies = opened != null && saved?.id === opened.id && saved.sums.version > opened.version;
  const record = applies ? { ...opened, ...saved.sums, version: saved.knows } : opened;
  return {
    record,
    onPaid: (sums, reapplied) => record && setSaved({ id: record.id, sums, knows: reapplied ? record.version : sums.version }),
  };
}
