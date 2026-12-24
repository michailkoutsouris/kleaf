// What a customer brought back of a sale: the money each returned part is worth, what is paid back,
// and how returns count in totals. A return is its own record on its own day: the sale keeps what
// was sold, so past days and periods stay as they were. The service's saves
// (service/src/local/sale-returns.ts) and the window's return form work it out the same.
import { roundMoney, roundQuantity, type MoneyPrecision } from "./rounding";
import type { LineTax } from "./tax-engine";

/** The figures of a sale line, or of a part of it that came back. */
export interface LineFigures {
  quantity: number;
  netAmount: number;
  taxAmount: number;
  lineTotal: number;
  taxes: LineTax[];
}

/**
 * What `quantity` more of a sold line is worth, after what came back of it `earlier`: its share of
 * the figures the line was sold at (never of today's price or tax). The last part takes what the
 * rounding of the others left, so a line that came back whole adds up to exactly what it sold for.
 */
export function returnedFigures(sold: LineFigures, earlier: readonly LineFigures[], quantity: number, currency: MoneyPrecision): LineFigures {
  const sum = (of: (part: LineFigures) => number) => earlier.reduce((total, part) => total + of(part), 0);
  const back = sum((part) => part.quantity) + quantity;
  const part = (whole: number, before: number) => roundMoney(roundMoney((whole * back) / sold.quantity, currency) - before, currency);
  const taxOf = (taxes: LineTax[], { code }: LineTax) => taxes.reduce((total, tax) => (tax.code === code ? total + tax.amount : total), 0);
  const taxes = sold.taxes.map((tax) => ({ ...tax, amount: part(tax.amount, sum((one) => taxOf(one.taxes, tax))) }));
  const lineTotal = part(sold.lineTotal, sum((one) => one.lineTotal));
  const taxAmount = taxes.length > 0 ? roundMoney(taxes.reduce((total, tax) => total + tax.amount, 0), currency) : part(sold.taxAmount, sum((one) => one.taxAmount));
  return { quantity, lineTotal, taxAmount, netAmount: roundMoney(lineTotal - taxAmount, currency), taxes };
}

/**
 * How much of a stock item comes back with a sale line of which `back` is back in all: its share of
 * what the line `took`, less what `returned` before, so that the last part takes what the rounding
 * of the others left. A repair order's `part` is the line itself: one for one, and no more than the order took.
 */
export function stockComingBack({ quantity: took, returned, part }: { quantity: number; returned: number; part: boolean }, sold: number, back: number): number {
  return Math.max(0, roundQuantity((part ? Math.min(back, took) : (took * back) / sold) - returned));
}

/** A sale's sums: what was sold, what came back of it, and the payments less what was paid back. */
export interface SaleSums {
  amount: number | null;
  returnedAmount: number | null;
  paidAmount: number | null;
}

/** What a sale comes to by now: what was sold less what came back. */
export const saleTotal = ({ amount, returnedAmount }: Pick<SaleSums, "amount" | "returnedAmount">, currency?: MoneyPrecision) =>
  roundMoney((amount ?? 0) - (returnedAmount ?? 0), currency);

/** What is paid back when goods worth `returned` come back: it lowers what is still owed first, and only the rest is paid back. */
export const refundFor = (sale: SaleSums, returned: number, currency?: MoneyPrecision) =>
  roundMoney(Math.max(0, (sale.paidAmount ?? 0) - (saleTotal(sale, currency) - returned)), currency);

type Taking = { date: string; amount: number; currency: string | null };

/** Sales and their returns as totals count them: each on its own day, a return as a negative amount. */
export const salesByDay = (sales: readonly (Taking & { returns: readonly Pick<Taking, "date" | "amount">[] })[]): Taking[] =>
  sales.flatMap(({ date, amount, currency, returns }) => [{ date, amount, currency }, ...returns.map((back) => ({ date: back.date, amount: -back.amount, currency }))]);
