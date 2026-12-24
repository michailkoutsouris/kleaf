// What customers owe the business and what it owes its suppliers: the payment
// status of what was paid, the open balance of a sale or bill, when one is
// due or overdue, and per-currency totals. The service's saves, receivables,
// reminders, credit check and dashboard, and the window's tables, use these.
import { addDays, daysBetween, isCalendarDate } from "./business-dates";
import { roundMoney, type MoneyPrecision } from "./rounding";
import { saleTotal } from "./sale-returns";
import { agingBucketOf, OVERDUE_AGING_BUCKETS, SUPPLIER_PAYMENT_TERMS, type PaymentStatus, type SupplierPaymentTerms } from "./vocabularies";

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

type SaleBalance = { amount: number | null; returnedAmount: number | null; paidAmount: number | null; paymentStatus: PaymentStatus; deletedAt: number | null; currency?: string | null };

/** What a live customer sale still has open: what came back of it is no longer owed. */
export const saleBalance = (sale: SaleBalance, currency?: MoneyPrecision) =>
  sale.deletedAt != null ? 0 : owed(saleTotal(sale, sale.currency ?? currency), sale.paidAmount, sale.paymentStatus, sale.currency ?? currency);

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

/** How many days before its due date something counts as due: an invoiced sale, a bill, a recurring expense or sale. */
const DUE_HORIZON_DAYS = 7;

/** Whether what is due on `dueDate` is due within the horizon, today, or late. */
export const isDueSoon = (dueDate: string, today: string) => dueDate <= addDays(today, DUE_HORIZON_DAYS);

/** The day a bill of `billDate` is due by its supplier's payment terms; "" for terms that name no days. */
export function dueDateByTerms(terms: SupplierPaymentTerms | null | undefined, billDate: string): string {
  const days = terms ? SUPPLIER_PAYMENT_TERMS.entries[terms].days : undefined;
  return days === undefined ? "" : addDays(billDate, days);
}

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
    // Below zero on a day or in a currency where more came back than was sold.
    .filter(({ amount }) => amount !== 0)
    .sort((a, b) => String(a.currency).localeCompare(String(b.currency)));
}
