// Receivables on the business file: aging over unpaid and partly paid customer
// sales, by customer and age bucket, and the payment reminder. The reminder is
// only prepared here (a read: it writes nothing); the owner opens it as an
// email draft in their own mail app or prints it as a letter. Nothing is sent.
import { and, eq } from "drizzle-orm";

import { formatDocumentMoney } from "../../../src/shared/currency";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { documentWording } from "../../../src/shared/document-wording";
import type { Language } from "../../../src/shared/i18n-core";

import { customers, customerSales, roundTo } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { agingBucketOf } from "../../../src/shared/vocabularies";
import { daysOpen, saleBalance } from "../local/balances";
import { readSettings } from "../local/business-settings";
import { findLive } from "../local/entity-store";

const round = (v: number) => roundTo(v, 2);

type SaleRow = {
  customerId: string | null;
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
 * Aging of the sales' open balances on `today`, one row per customer (walk-in
 * sales together), largest first.
 */
export function agingOf(sales: SaleRow[], customerRows: CustomerRow[], today: string) {
  const byPublicId = new Map(customerRows.filter((c) => c.deletedAt == null).map((c) => [c.publicId, c] as const));
  type Row = {
    customerPublicId: string | null;
    customerName: string;
    customerEmail: string | null;
    outstanding: number;
    current: number;
    d30: number;
    d60: number;
    d90: number;
    oldestDays: number;
    openCount: number;
  };
  const byCustomer = new Map<string, Row>();
  const totals = { outstanding: 0, current: 0, d30: 0, d60: 0, d90: 0 };

  for (const sale of sales) {
    const outstanding = saleBalance(sale);
    if (outstanding <= 0) continue;
    const age = daysOpen(sale.saleDate, today);
    const bucket = agingBucketOf(age);
    const key = sale.customerId ?? "__walkin__";
    const customer = sale.customerId ? byPublicId.get(sale.customerId) : undefined;
    const row: Row = byCustomer.get(key) ?? {
      customerPublicId: sale.customerId ?? null,
      // Empty for walk-in sales (no customer) and a customer with no name: the window words both.
      customerName: customer ? customerDisplayName(customer) : "",
      customerEmail: customer?.email ?? null,
      outstanding: 0,
      current: 0,
      d30: 0,
      d60: 0,
      d90: 0,
      oldestDays: 0,
      openCount: 0,
    };
    row.outstanding = round(row.outstanding + outstanding);
    row[bucket] = round(row[bucket] + outstanding);
    row.oldestDays = Math.max(row.oldestDays, age);
    row.openCount += 1;
    byCustomer.set(key, row);
    totals.outstanding = round(totals.outstanding + outstanding);
    totals[bucket] = round(totals[bucket] + outstanding);
  }
  return { rows: [...byCustomer.values()].sort((a, b) => b.outstanding - a.outstanding), totals };
}

const getAging = defineHandler(async ({ db, session }) => {
  const [sales, customerRows] = await Promise.all([
    db.select().from(customerSales),
    db.select().from(customers),
  ]);
  return agingOf(sales, customerRows, session.today);
});

/**
 * Prepares one customer's payment reminder in the document language: the
 * address on file (or none, for a letter), a subject and a body naming the
 * customer and what they owe now. A read: it writes nothing and sends nothing.
 */
const getReminder = defineHandler(async ({ db, session, args }) => {
  const customer = await findLive(db, customers, args.customerId);
  if (!customer) throw new HttpError(404, "Customer not found");

  const sales = await db
    .select()
    .from(customerSales)
    .where(and(eq(customerSales.customerId, customer.publicId)));
  const outstanding = round(sales.reduce((sum, sale) => sum + saleBalance(sale), 0));
  if (outstanding <= 0) throw new HttpError(409, "This customer has no outstanding balance");

  const language = args.language as Language;
  const wording = documentWording(language).reminder;
  const currency = (await readSettings(db)).currency;
  const amount = formatDocumentMoney(outstanding, currency, language);
  const name = customerDisplayName(customer);
  return {
    customerId: customer.publicId,
    customerName: name,
    to: customer.email ?? "",
    outstanding,
    currency,
    language,
    subject: wording.subject(amount),
    body: wording.body(name, amount),
  };
});

export const receivablesHandlers = {
  "receivables.getAging": getAging,
  "receivables.getReminder": getReminder,
} satisfies RpcTable<RpcHandler>;
