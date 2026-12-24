// What customers owe the business and what it owes its suppliers: what a
// payment status leaves paid, the open balance of a sale or bill, when a sale
// is overdue, and per-currency totals. The service's saves, receivables,
// reminders, credit check and dashboard, and the window's tables, use these.
import { daysBetween, isCalendarDate } from "./business-dates";
import { roundMoney, type MoneyPrecision } from "./rounding";
import { agingBucketOf, OVERDUE_AGING_BUCKETS, type PaymentStatus } from "./vocabularies";

const amountOf = (value: unknown, fallback = 0, currency?: MoneyPrecision) => {
  const number = Number(value);
  return roundMoney(Number.isFinite(number) ? number : fallback, currency);
};

/**
 * What a document of `total` has been paid under its payment status: all of
 * it once paid, nothing while unpaid, and while partly paid the `requested`
 * amount (`fallback` when it is no number) held between 0 and the total.
 */
export function paidAmountFor(paymentStatus: string, total: number, requested: unknown, fallback = 0, currency?: MoneyPrecision): number {
  if (paymentStatus === "paid") return amountOf(total, 0, currency);
  if (paymentStatus === "unpaid") return 0;
  return Math.max(0, Math.min(amountOf(total, 0, currency), amountOf(requested, fallback, currency)));
}

/** The payment status of a document of `total` that only says what was `paid` of it. */
export const paymentStatusFor = (paid: number, total: number): PaymentStatus => (paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partial");

/**
 * What a document of `total` still has open under its payment status: nothing
 * once paid, all of it while unpaid, the rest while partly paid.
 */
export function owed(total: number | null, paidAmount: number | null, paymentStatus: string, currency?: MoneyPrecision): number {
  if (paymentStatus === "paid") return 0;
  const paid = paymentStatus === "partial" ? paidAmount ?? 0 : 0;
  return roundMoney(Math.max(0, (total ?? 0) - paid), currency);
}

type SaleBalance = { amount: number | null; paidAmount: number | null; paymentStatus: PaymentStatus; deletedAt: number | null; currency?: string | null };

/** What a live customer sale still has open. */
export const saleBalance = (sale: SaleBalance, currency?: MoneyPrecision) =>
  sale.deletedAt != null ? 0 : owed(sale.amount, sale.paidAmount, sale.paymentStatus, sale.currency ?? currency);

type BillBalance = { totalAmount: number | null; paidAmount: number | null; paymentStatus: PaymentStatus; status?: string | null; deletedAt: number | null; currency?: string | null };

/** What a live, not-cancelled purchase order or expense still owes its supplier. */
export const billBalance = (order: BillBalance, currency?: MoneyPrecision) =>
  order.deletedAt != null || order.status === "cancelled" ? 0 : owed(order.totalAmount, order.paidAmount, order.paymentStatus, order.currency ?? currency);

/** Days from a YYYY-MM-DD date to `today` (0 for a future, blank or unreadable date). */
export function daysOpen(date: string | null, today: string): number {
  const day = date?.slice(0, 10);
  return isCalendarDate(day) ? Math.max(0, daysBetween(day, today)) : 0;
}

/**
 * How old an open sale is for aging buckets: when an issued invoice sets a
 * due date, the sale stays current (0) through that date and ages past it
 * starting at 31 days (1–30 days past due → d30, 31–60 → d60, 61+ → d90);
 * without a due date, it ages from the sale date (overdue after 30 days).
 */
export function overdueAge(saleDate: string | null, today: string, dueDate?: string | null): number {
  const due = dueDate?.slice(0, 10);
  if (isCalendarDate(due)) {
    const pastDue = daysBetween(due, today);
    return pastDue > 0 ? 30 + pastDue : 0;
  }
  return daysOpen(saleDate, today);
}

/** An open sale is overdue once its issued invoice's due date has passed, or after 30 days when unset. */
export const isOverdue = (saleDate: string | null, today: string, dueDate?: string | null) =>
  OVERDUE_AGING_BUCKETS.includes(agingBucketOf(overdueAge(saleDate, today, dueDate)));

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
    .map(([currency, amount]) => ({ currency, amount: roundMoney(amount, currency) }))
    .filter(({ amount }) => amount > 0)
    .sort((a, b) => String(a.currency).localeCompare(String(b.currency)));
}
