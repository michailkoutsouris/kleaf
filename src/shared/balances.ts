// What customers owe the business and what it owes its suppliers: what a
// payment status leaves paid, the open balance of a sale or bill, when a sale
// is overdue, and per-currency totals. The service's saves, receivables,
// reminders, credit check and dashboard, and the window's tables, use these.
import { daysBetween, isCalendarDate } from "./business-dates";
import { roundMoney } from "./rounding";
import { agingBucketOf, DEFAULT_BILL_PAYMENT_STATUS, DEFAULT_SALE_PAYMENT_STATUS, OVERDUE_AGING_BUCKETS } from "./vocabularies";

const amountOf = (value: unknown, fallback = 0) => {
  const number = Number(value);
  return roundMoney(Number.isFinite(number) ? number : fallback);
};

/**
 * What a document of `total` has been paid under its payment status: all of
 * it once paid, nothing while unpaid, and while partly paid the `requested`
 * amount (`fallback` when it is no number) held between 0 and the total.
 */
export function paidAmountFor(paymentStatus: string, total: number, requested: unknown, fallback = 0): number {
  if (paymentStatus === "paid") return amountOf(total);
  if (paymentStatus === "unpaid") return 0;
  return Math.max(0, Math.min(amountOf(total), amountOf(requested, fallback)));
}

/**
 * What a document of `total` still has open under its payment status: nothing
 * once paid, all of it while unpaid, the rest while partly paid.
 */
export function owed(total: number | null, paidAmount: number | null, paymentStatus: string): number {
  if (paymentStatus === "paid") return 0;
  const paid = paymentStatus === "partial" ? Number(paidAmount ?? 0) : 0;
  return roundMoney(Math.max(0, Number(total ?? 0) - paid));
}

type SaleBalance = { amount: number | null; paidAmount: number | null; paymentStatus: string | null; deletedAt: number | null };

/** What a live customer sale still has open (a sale with no payment status was paid at the till). */
export const saleBalance = (sale: SaleBalance) =>
  sale.deletedAt != null ? 0 : owed(sale.amount, sale.paidAmount, sale.paymentStatus ?? DEFAULT_SALE_PAYMENT_STATUS);

type BillBalance = { totalAmount: number | null; paidAmount: number | null; paymentStatus: string | null; status?: string | null; deletedAt: number | null };

/** What a live, not-cancelled purchase order or expense still owes its supplier. */
export const billBalance = (order: BillBalance) =>
  order.deletedAt != null || order.status === "cancelled" ? 0 : owed(order.totalAmount, order.paidAmount, order.paymentStatus ?? DEFAULT_BILL_PAYMENT_STATUS);

/** Days from a YYYY-MM-DD date to `today` (0 for a future, blank or unreadable date). */
export function daysOpen(date: string | null, today: string): number {
  const day = date?.slice(0, 10);
  return isCalendarDate(day) ? Math.max(0, daysBetween(day, today)) : 0;
}

/** An open sale is overdue once it leaves the current aging bucket (over 30 days). */
export const isOverdue = (saleDate: string | null, today: string) => OVERDUE_AGING_BUCKETS.includes(agingBucketOf(daysOpen(saleDate, today)));

/** One currency's total: a money aggregate is a list of these, never one number over mixed currencies. */
export type CurrencyTotal = { currency: string | null; amount: number };

/** A row's currency: its own, or the business currency when it names none. */
export const currencyOf = (row: { currency?: string | null }, businessCurrency: string | null) => row.currency ?? businessCurrency;

/**
 * The rows in one currency. Charts, meters and period comparisons plot one
 * currency (the business currency); their text figures list every currency.
 */
export const inCurrency = <T extends { currency?: string | null }>(rows: readonly T[], currency: string | null, businessCurrency: string | null) =>
  rows.filter((row) => currencyOf(row, businessCurrency) === currency);

/** One currency's amount in a list of totals (0 when it has none). */
export const amountIn = (totals: readonly CurrencyTotal[], currency: string | null) =>
  totals.find((total) => total.currency === currency)?.amount ?? 0;

/** Amounts summed per currency (a row with none is in the business currency), never added across currencies. */
export function totalsByCurrency(rows: Array<{ currency?: string | null; amount: number }>, businessCurrency: string | null): CurrencyTotal[] {
  const totals = new Map<string | null, number>();
  for (const row of rows) {
    const currency = currencyOf(row, businessCurrency);
    totals.set(currency, (totals.get(currency) ?? 0) + row.amount);
  }
  return [...totals]
    .map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }))
    .filter(({ amount }) => amount > 0)
    .sort((a, b) => String(a.currency).localeCompare(String(b.currency)));
}
