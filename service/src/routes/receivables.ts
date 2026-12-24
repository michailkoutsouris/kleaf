// Receivables on the business file: aging over unpaid and partly paid customer
// sales, by customer and age bucket, and the facts of a payment reminder and of
// a customer's statement (reads: they write nothing). The window words both; the
// owner opens them as an email draft in their own mail app or prints them.
// Nothing is sent.
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { documentKindTraits } from "../../../src/shared/business-documents";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { customers, customerSales, invoices, payments, saleReturns } from "../local/schema";
import { roundMoney } from "../../../src/shared/rounding";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { agingBucketOf, type PaymentStatus } from "../../../src/shared/vocabularies";
import { currencyOf, daysOpen, overdueAge, saleBalance, totalsByCurrency } from "../../../src/shared/balances";
import { customerStatement, type StatementEntry } from "../../../src/shared/customer-statement";
import { readSettings } from "../local/business-settings";
import type { LocalDb } from "../local/database";
import { buildCustomerSnapshot } from "../local/documents";
import { asEntered, findByPublicId, recordNotFound } from "../local/entity-store";

type SaleRow = {
  publicId?: string;
  customerId: string | null;
  currency: string | null;
  saleDate: string | null;
  amount: number | null;
  returnedAmount: number | null;
  paymentStatus: PaymentStatus;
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

/** Due dates carried by issued, live invoices/receipts, keyed by their customer sale's public ID. */
export async function dueDatesBySale(db: LocalDb): Promise<Map<string, string>> {
  const rows = await db
    .select({
      sourceSaleId: invoices.sourceSaleId,
      dueDate: invoices.dueDate,
      documentKind: invoices.documentKind,
    })
    .from(invoices)
    .where(
      and(
        isNull(invoices.deletedAt),
        isNull(invoices.cancelledAt),
        isNotNull(invoices.documentNumber),
        isNotNull(invoices.sourceSaleId),
        isNotNull(invoices.dueDate),
      ),
    );
  const map = new Map<string, string>();
  for (const row of rows) {
    if (!row.sourceSaleId || !row.dueDate) continue;
    // Credit notes and delivery notes do not govern a sale's payment due date.
    if (!documentKindTraits(row.documentKind).creditable) continue;
    map.set(row.sourceSaleId, row.dueDate);
  }
  return map;
}

/**
 * Aging of the sales' open balances on `today`, one row per customer and
 * currency (walk-in sales together), largest first. Amounts in different
 * currencies are never added: a sale with no currency is in `businessCurrency`,
 * and the totals come one per currency.
 */
export function agingOf(
  sales: SaleRow[],
  customerRows: CustomerRow[],
  today: string,
  businessCurrency: string | null,
  dueBySale?: ReadonlyMap<string, string>,
) {
  // A deleted customer who still owes keeps their name.
  const byPublicId = new Map(customerRows.map((c) => [c.publicId, c] as const));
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
    const currency = sale.currency ?? businessCurrency;
    const outstanding = saleBalance(sale, currency);
    if (outstanding <= 0) continue;
    const age = daysOpen(sale.saleDate, today);
    const dueDate = sale.publicId ? dueBySale?.get(sale.publicId) : undefined;
    const bucket = agingBucketOf(overdueAge(sale.saleDate, today, dueDate));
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
    row.outstanding = roundMoney(row.outstanding + outstanding, currency);
    row[bucket] = roundMoney(row[bucket] + outstanding, currency);
    row.oldestDays = Math.max(row.oldestDays, age);
    row.openCount += 1;
    byCustomer.set(key, row);
    const total = totals.get(currency) ?? { currency, outstanding: 0, current: 0, d30: 0, d60: 0, d90: 0 };
    total.outstanding = roundMoney(total.outstanding + outstanding, currency);
    total[bucket] = roundMoney(total[bucket] + outstanding, currency);
    totals.set(currency, total);
  }
  return {
    rows: [...byCustomer.values()].sort((a, b) => b.outstanding - a.outstanding),
    totals: [...totals.values()].sort((a, b) => String(a.currency).localeCompare(String(b.currency))),
  };
}

const getAging = defineHandler("receivables.getAging", async ({ db, session }) => {
  const [sales, customerRows, dueBySale, { currency }] = await Promise.all([
    db.select().from(customerSales),
    db.select().from(customers),
    dueDatesBySale(db),
    readSettings(db),
  ]);
  return agingOf(sales, customerRows, session.today, currency, dueBySale);
});

/**
 * The facts of one customer's payment reminder: their name, the address on
 * file (or none, for a letter) and what they owe now, one amount per
 * currency. The window words the letter (reminder-document.ts).
 */
const getReminder = defineHandler("receivables.getReminder", async ({ db, args }) => {
  const customer = await findByPublicId(db, customers, args.customerId);
  if (!customer) throw recordNotFound("customer");

  const sales = await db
    .select()
    .from(customerSales)
    .where(and(eq(customerSales.customerId, customer.publicId)));
  const settings = await readSettings(db);
  const owed = totalsByCurrency(
    sales.map((sale) => ({ currency: sale.currency, amount: saleBalance(sale, settings.currency) })),
    settings.currency,
  );
  if (owed.length === 0) throw new HttpError(409, "This customer has no outstanding balance");

  // Facts only: the window words the letter in the language and format it is printed in.
  return {
    customerId: customer.publicId,
    customerName: customerDisplayName(customer),
    to: customer.email ?? "",
    owed,
  };
});

/**
 * One customer's account between two days: their sales, what came back of them, what they paid and
 * what was paid back, each on its own day. With no last day it closes at what they owe (saleBalance);
 * up to a given day it leaves out what is dated after it. A deleted customer's account can still be read.
 */
const getStatement = defineHandler("receivables.getStatement", async ({ db, session, args }) => {
  const customer = await findByPublicId(db, customers, args.customerId);
  if (!customer) throw recordNotFound("customer");
  if (args.from && args.to && args.from > args.to) throw new HttpError(400, "The from date must not be after the to date");
  const settings = await readSettings(db);
  const sales = db.select().from(customerSales).where(and(eq(customerSales.customerId, customer.publicId), isNull(customerSales.deletedAt))).orderBy(asEntered).all();
  const saleById = new Map(sales.map((sale) => [sale.publicId, sale]));
  const ofCustomer = <Row extends { customerSaleId: string | null }>(rows: readonly Row[]) =>
    rows.flatMap((row) => {
      const sale = saleById.get(row.customerSaleId ?? "");
      return sale ? [{ sale, row }] : [];
    });
  const paid = ofCustomer(db.select().from(payments).where(and(isNotNull(payments.customerSaleId), isNull(payments.deletedAt))).orderBy(asEntered).all());
  const back = ofCustomer(db.select().from(saleReturns).where(isNull(saleReturns.deletedAt)).orderBy(asEntered).all());
  const documents = db.select().from(invoices).where(and(isNotNull(invoices.documentNumber), isNull(invoices.deletedAt), isNull(invoices.cancelledAt))).all();
  const invoiceOf = (saleId: string) => documents.find((one) => one.sourceSaleId === saleId && documentKindTraits(one.documentKind).creditable);
  const entry = (sale: (typeof sales)[number], fields: Pick<StatementEntry, "kind" | "date" | "amount"> & Partial<StatementEntry>): StatementEntry => ({
    currency: currencyOf(sale, settings.currency), saleId: sale.publicId, documentNumber: null, dueDate: null, paymentMethod: null, reference: null, ...fields,
  });
  const entries = [
    ...sales.map((sale) => {
      const document = invoiceOf(sale.publicId);
      return entry(sale, { kind: "sale", date: sale.saleDate ?? "", amount: sale.amount ?? 0, documentNumber: document?.documentNumber ?? null, dueDate: document?.dueDate ?? null });
    }),
    ...back.flatMap(({ sale, row }) => [
      entry(sale, { kind: "return", date: row.returnDate, amount: -row.amount, documentNumber: documents.find((one) => one.sourceType === "sale_return" && one.sourceId === row.publicId)?.documentNumber ?? null }),
      ...(row.refundAmount > 0 ? [entry(sale, { kind: "refund", date: row.returnDate, amount: row.refundAmount, paymentMethod: row.refundMethod })] : []),
    ]),
    ...paid.map(({ sale, row }) => entry(sale, { kind: "payment", date: row.paidOn, amount: -row.amount, paymentMethod: row.paymentMethod, reference: row.reference })),
  ];
  const days = entries.flatMap(({ date }) => date || []).sort();
  const last = [session.today, args.from ?? "", days.at(-1) ?? ""].sort().at(-1)!;
  const to = args.to ?? last;
  const from = args.from ?? (days[0] && days[0] < to ? days[0] : to);
  return { customer: buildCustomerSnapshot(customer, ""), from, to, accounts: customerStatement(entries, from, to) };
});

export const receivablesHandlers = {
  "receivables.getAging": getAging,
  "receivables.getReminder": getReminder,
  "receivables.getStatement": getStatement,
} satisfies RpcTable<RpcHandler>;
