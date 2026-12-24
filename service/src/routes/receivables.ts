// Receivables on the business file: aging over unpaid and partly paid customer
// sales, by customer and age bucket, and the facts of a payment reminder (a
// read: it writes nothing). The window words the letter; the owner opens it as
// an email draft in their own mail app or prints it. Nothing is sent.
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { documentKindTraits } from "../../../src/shared/business-documents";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { customers, customerSales, invoices } from "../local/schema";
import { roundMoney } from "../../../src/shared/rounding";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { agingBucketOf, type PaymentStatus } from "../../../src/shared/vocabularies";
import { daysOpen, overdueAge, saleBalance, totalsByCurrency } from "../../../src/shared/balances";
import { readSettings } from "../local/business-settings";
import type { LocalDb } from "../local/database";
import { findLive, recordNotFound } from "../local/entity-store";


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
  const customer = await findLive(db, customers, args.customerId);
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

export const receivablesHandlers = {
  "receivables.getAging": getAging,
  "receivables.getReminder": getReminder,
} satisfies RpcTable<RpcHandler>;
