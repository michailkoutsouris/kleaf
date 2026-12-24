// A customer's account between two days: what they bought, brought back, paid and got back, each on
// its own day, with the balance after each. The service gathers the entries
// (receivables.getStatement); the window words and prints them (statement-document.ts).
import { roundMoney } from "./rounding";
import type { PaymentMethod } from "./vocabularies";

/** What an entry is. A sale and money paid back raise what is owed; a payment and a return lower it. */
type StatementEntryKind = "sale" | "return" | "payment" | "refund";
const ORDER: readonly StatementEntryKind[] = ["sale", "return", "payment", "refund"];

export interface StatementEntry {
  kind: StatementEntryKind;
  /** YYYY-MM-DD. */
  date: string;
  /** What it adds to what is owed; below zero what it takes off. */
  amount: number;
  currency: string | null;
  /** The sale it belongs to. */
  saleId: string;
  /** The number of the document issued for it: a sale's invoice or receipt, a return's credit note. */
  documentNumber: string | null;
  /** When a sale's invoice is due. */
  dueDate: string | null;
  /** How it was paid, or paid back. */
  paymentMethod: PaymentMethod | null;
  reference: string | null;
}

/** One currency's account: amounts in two currencies are never added. */
export interface CurrencyStatement {
  currency: string | null;
  /** Owed as the first day began. */
  opening: number;
  entries: Array<StatementEntry & { balance: number }>;
  /** What the entries added, and what they took off (as a positive amount). */
  charged: number;
  credited: number;
  /** Owed as the last day ended. */
  closing: number;
}

/** The accounts of `entries` from one day to another, a currency each; one with nothing owed before and nothing entered since is left out. */
export function customerStatement(entries: readonly StatementEntry[], from: string, to: string): CurrencyStatement[] {
  const currencies = [...new Set(entries.map((entry) => entry.currency))].sort((a, b) => String(a).localeCompare(String(b)));
  return currencies.flatMap((currency) => {
    const money = (value: number) => roundMoney(value, currency);
    const mine = entries.filter((entry) => entry.currency === currency && entry.date <= to);
    const opening = money(mine.reduce((sum, entry) => (entry.date < from ? sum + entry.amount : sum), 0));
    let balance = opening;
    const listed = mine
      .filter((entry) => entry.date >= from)
      .sort((a, b) => a.date.localeCompare(b.date) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
      .map((entry) => ({ ...entry, balance: (balance = money(balance + entry.amount)) }));
    if (opening === 0 && listed.length === 0) return [];
    const total = (sign: 1 | -1) => money(listed.reduce((sum, { amount }) => (amount * sign > 0 ? sum + amount * sign : sum), 0));
    return [{ currency, opening, entries: listed, charged: total(1), credited: total(-1), closing: balance }];
  });
}
