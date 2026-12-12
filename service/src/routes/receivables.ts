// Receivables on the business file: aging over unpaid and partly paid customer
// sales, by customer and age bucket, and the payment reminder. The reminder is
// only prepared here (a read: it writes nothing); the owner opens it as an
// email draft in their own mail app or prints it as a letter. Nothing is sent.
import { and, eq } from "drizzle-orm";

import { formatDocumentMoney } from "../../../src/shared/document-format";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { documentWording } from "../../../src/shared/document-wording";
import type { Language } from "../../../src/shared/i18n-core";

import { customers, customerSales } from "../local/schema";
import { roundMoney } from "../../../src/shared/rounding";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { agingBucketOf } from "../../../src/shared/vocabularies";
import { daysOpen, saleBalance, totalsByCurrency } from "../../../src/shared/balances";
import { readSettings } from "../local/business-settings";
import { findLive, recordNotFound } from "../local/entity-store";


type SaleRow = {
  customerId: string | null;
  currency: string | null;
  saleDate: string | null;
  amount: number | null;
  paymentStatus: string | null;
  paidAmount: number | null;
  deletedAt: number | null;
};
type CustomerRow = {
  publicId: string;
  customerType: string | null;
  fullName: string;
  companyName: string | null;
  email: string | null;
  deletedAt: number | null;
};

/**
 * Aging of the sales' open balances on `today`, one row per customer and
 * currency (walk-in sales together), largest first. Amounts in different
 * currencies are never added: a sale with no currency is in `businessCurrency`,
 * and the totals come one per currency.
 */
export function agingOf(sales: SaleRow[], customerRows: CustomerRow[], today: string, businessCurrency: string | null) {
  const byPublicId = new Map(customerRows.filter((c) => c.deletedAt == null).map((c) => [c.publicId, c] as const));
  type Amounts = { outstanding: number; current: number; d30: number; d60: number; d90: number };
  type Row = Amounts & {
    customerId: string | null;
    customerName: string;
    customerEmail: string | null;
    currency: string | null;
    oldestDays: number;
    openCount: number;
  };
  const byCustomer = new Map<string, Row>();
  const totals = new Map<string | null, Amounts & { currency: string | null }>();

  for (const sale of sales) {
    const outstanding = saleBalance(sale);
    if (outstanding <= 0) continue;
    const age = daysOpen(sale.saleDate, today);
    const bucket = agingBucketOf(age);
    const currency = sale.currency ?? businessCurrency;
    const key = `${sale.customerId ?? ""}\u0000${currency ?? ""}`;
    const customer = sale.customerId ? byPublicId.get(sale.customerId) : undefined;
    const row: Row = byCustomer.get(key) ?? {
      customerId: sale.customerId ?? null,
      // Empty for walk-in sales (no customer) and a customer with no name: the window words both.
      customerName: customer ? customerDisplayName(customer) : "",
      customerEmail: customer?.email ?? null,
      currency,
      outstanding: 0,
      current: 0,
      d30: 0,
      d60: 0,
      d90: 0,
      oldestDays: 0,
      openCount: 0,
    };
    row.outstanding = roundMoney(row.outstanding + outstanding);
    row[bucket] = roundMoney(row[bucket] + outstanding);
    row.oldestDays = Math.max(row.oldestDays, age);
    row.openCount += 1;
    byCustomer.set(key, row);
    const total = totals.get(currency) ?? { currency, outstanding: 0, current: 0, d30: 0, d60: 0, d90: 0 };
    total.outstanding = roundMoney(total.outstanding + outstanding);
    total[bucket] = roundMoney(total[bucket] + outstanding);
    totals.set(currency, total);
  }
  return {
    rows: [...byCustomer.values()].sort((a, b) => b.outstanding - a.outstanding),
    totals: [...totals.values()].sort((a, b) => String(a.currency).localeCompare(String(b.currency))),
  };
}

const getAging = defineHandler("receivables.getAging", async ({ db, session }) => {
  const [sales, customerRows] = await Promise.all([
    db.select().from(customerSales),
    db.select().from(customers),
  ]);
  return agingOf(sales, customerRows, session.today, (await readSettings(db)).currency);
});

/**
 * Prepares one customer's payment reminder in the document language: the
 * address on file (or none, for a letter), a subject and a body naming the
 * customer and what they owe now. A read: it writes nothing and sends nothing.
 */
const getReminder = defineHandler("receivables.getReminder", async ({ db, args }) => {
  const customer = await findLive(db, customers, args.customerId);
  if (!customer) throw recordNotFound("customer");

  const sales = await db
    .select()
    .from(customerSales)
    .where(and(eq(customerSales.customerId, customer.publicId)));
  const settings = await readSettings(db);
  const owed = totalsByCurrency(
    sales.map((sale) => ({ currency: sale.currency, amount: saleBalance(sale) })),
    settings.currency,
  );
  if (owed.length === 0) throw new HttpError(409, "This customer has no outstanding balance");

  const language = args.language as Language;
  const wording = documentWording(language).reminder;
  // One amount per currency: what is owed in two currencies is never added up.
  const amount = owed.map((total) => formatDocumentMoney(total.amount, total.currency, settings.documentLocale)).join(" + ");
  const name = customerDisplayName(customer);
  return {
    customerId: customer.publicId,
    customerName: name,
    to: customer.email ?? "",
    owed,
    language,
    subject: wording.subject(amount),
    body: wording.body(name, amount),
  };
});

export const receivablesHandlers = {
  "receivables.getAging": getAging,
  "receivables.getReminder": getReminder,
} satisfies RpcTable<RpcHandler>;
