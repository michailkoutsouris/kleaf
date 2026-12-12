// What customers owe the business and what it owes its suppliers: the open
// balance of a sale or bill, when a sale is overdue, and per-currency totals.
// Receivables, reminders, the credit check and the dashboard all use these.
import { agingBucketOf } from "../../../src/shared/vocabularies";
import { roundTo } from "./schema";

const DAY = 24 * 60 * 60 * 1000;

/**
 * What a document of `total` still has open under its payment status: nothing
 * once paid, all of it while unpaid, the rest while partly paid.
 */
export function owed(total: number | null, paidAmount: number | null, paymentStatus: string): number {
  if (paymentStatus === "paid") return 0;
  const paid = paymentStatus === "partial" ? Number(paidAmount ?? 0) : 0;
  return roundTo(Math.max(0, Number(total ?? 0) - paid), 2);
}

type SaleBalance = { amount: number | null; paidAmount: number | null; paymentStatus: string | null; deletedAt: number | null };

/** What a live customer sale still has open (a sale with no payment status was paid at the till). */
export const saleBalance = (sale: SaleBalance) =>
  sale.deletedAt != null ? 0 : owed(sale.amount, sale.paidAmount, sale.paymentStatus ?? "paid");

type BillBalance = { totalAmount: number | null; paidAmount: number | null; paymentStatus: string | null; status?: string | null; deletedAt: number | null };

/** What a live, not-cancelled purchase order or expense still owes its supplier. */
export const billBalance = (order: BillBalance) =>
  order.deletedAt != null || order.status === "cancelled" ? 0 : owed(order.totalAmount, order.paidAmount, order.paymentStatus ?? "unpaid");

/** Days from a YYYY-MM-DD date to `today` (0 for a future, blank or unreadable date). */
export function daysOpen(date: string | null, today: string): number {
  const days = Math.round((Date.parse(today) - Date.parse(date ?? "")) / DAY);
  return Number.isFinite(days) ? Math.max(0, days) : 0;
}

/** An open sale is overdue once it leaves the current aging bucket (over 30 days). */
export const isOverdue = (saleDate: string | null, today: string) => agingBucketOf(daysOpen(saleDate, today)) !== "current";

/** Amounts summed per currency (a row with none is in the business currency), never added across currencies. */
export function totalsByCurrency(rows: Array<{ currency: string | null; amount: number }>, businessCurrency: string | null) {
  const totals = new Map<string | null, number>();
  for (const row of rows) {
    const currency = row.currency ?? businessCurrency;
    totals.set(currency, (totals.get(currency) ?? 0) + row.amount);
  }
  return [...totals]
    .map(([currency, amount]) => ({ currency, amount: roundTo(amount, 2) }))
    .filter(({ amount }) => amount > 0)
    .sort((a, b) => String(a.currency).localeCompare(String(b.currency)));
}
