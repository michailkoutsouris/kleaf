// Receivables on the business file: aging over unpaid and partly paid customer
// sales, by customer and age bucket, and the payment reminder. The reminder is
// only prepared here (a read: it writes nothing); the owner opens it as an
// email draft in their own mail app or prints it as a letter. Nothing is sent.
import { and, eq } from "drizzle-orm";

import { safeNormalizePublicId } from "../lib/publicIds";
import { businessToday } from "../lib/zonedDateTime";
import type { LocalDb as Db } from "../local/database";
import { customers, customerSales, roundTo, settings } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler } from "./types";

const DAY = 24 * 60 * 60 * 1000;
const round = (v: number) => roundTo(v, 2);

type SaleRow = {
  customerPublicId: string | null;
  saleDate: string | null;
  amount: number | null;
  paymentStatus: string | null;
  paidAmount: number | null;
  deletedAt: number | null;
};
type CustomerRow = { publicId: string; fullName: string; companyName: string | null; email: string | null; deletedAt: number | null };

/** Days from a YYYY-MM-DD sale date to `today` (0 for a future, blank or unreadable date). */
function ageDays(saleDate: string | null, today: string): number {
  const days = Math.round((Date.parse(today) - Date.parse(saleDate ?? "")) / DAY);
  return Number.isFinite(days) ? Math.max(0, days) : 0;
}

function bucketOf(age: number): "current" | "d30" | "d60" | "d90" | "d90plus" {
  if (age <= 30) return "current";
  if (age <= 60) return "d30";
  if (age <= 90) return "d60";
  if (age <= 120) return "d90";
  return "d90plus";
}

/** What a live sale still has open: its amount less what was paid on it. */
function outstandingOf(sale: SaleRow): number {
  const status = sale.paymentStatus ?? "paid";
  if (sale.deletedAt != null || status === "paid") return 0;
  const paid = status === "partial" ? Number(sale.paidAmount ?? 0) : 0;
  return round(Math.max(0, Number(sale.amount ?? 0) - paid));
}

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
    d90plus: number;
    oldestDays: number;
    openCount: number;
  };
  const byCustomer = new Map<string, Row>();
  const totals = { outstanding: 0, current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 };

  for (const sale of sales) {
    const outstanding = outstandingOf(sale);
    if (outstanding <= 0) continue;
    const age = ageDays(sale.saleDate, today);
    const bucket = bucketOf(age);
    const key = sale.customerPublicId ?? "__walkin__";
    const customer = sale.customerPublicId ? byPublicId.get(sale.customerPublicId) : undefined;
    const row: Row = byCustomer.get(key) ?? {
      customerPublicId: sale.customerPublicId ?? null,
      customerName: customer ? customer.companyName || customer.fullName || "—" : "Walk-in customer",
      customerEmail: customer?.email ?? null,
      outstanding: 0,
      current: 0,
      d30: 0,
      d60: 0,
      d90: 0,
      d90plus: 0,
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

const getAging: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [sales, customerRows] = await Promise.all([
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    db.select().from(customers).where(eq(customers.organizationId, orgId)),
  ]);
  return agingOf(sales, customerRows, businessToday(session));
};

async function businessCurrency(db: Db, orgId: string) {
  const [row] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.organizationId, orgId)).limit(1);
  return row?.currency ?? null;
}

/** The reminder's wording in each document language. */
const REMINDER_TEXT = {
  en: {
    subject: (amount: string) => `Payment reminder: ${amount} outstanding`,
    body: (name: string, amount: string) =>
      `Dear ${name},\n\nOur records show an outstanding balance of ${amount}. We would appreciate settlement at your earliest convenience.\n\nThank you.`,
  },
  el: {
    subject: (amount: string) => `Υπενθύμιση πληρωμής: υπόλοιπο ${amount}`,
    body: (name: string, amount: string) =>
      `Αγαπητέ/ή ${name},\n\nΑπό τα στοιχεία μας προκύπτει ανεξόφλητο υπόλοιπο ${amount}. Παρακαλούμε για την τακτοποίησή του.\n\nΕυχαριστούμε.`,
  },
};

/**
 * Prepares one customer's payment reminder in the document language: the
 * address on file (or none, for a letter), a subject and a body naming the
 * customer and what they owe now. A read: it writes nothing and sends nothing.
 */
const getReminder: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const customerPublicId = safeNormalizePublicId(args.customerId);
  const [customer] = customerPublicId
    ? await db
        .select()
        .from(customers)
        .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, customerPublicId)))
        .limit(1)
    : [];
  if (!customer || customer.deletedAt != null) throw new HttpError(404, "Customer not found");

  const sales = await db
    .select()
    .from(customerSales)
    .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.customerPublicId, customer.publicId)));
  const outstanding = round(sales.reduce((sum, sale) => sum + outstandingOf(sale), 0));
  if (outstanding <= 0) throw new HttpError(409, "This customer has no outstanding balance");

  const language = args.language === "el" ? "el" : "en";
  const currency = await businessCurrency(db, orgId);
  // As formatMoney (src/shared/currency.ts) formats a document amount, which the
  // worker can't import (it reads the UI's locale): the currency's own decimals, two without one.
  const amount = new Intl.NumberFormat(
    language,
    currency ? { style: "currency", currency } : { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  ).format(outstanding);
  const name = customer.companyName || customer.fullName;
  return {
    customerId: customer.publicId,
    customerName: name,
    to: customer.email ?? "",
    outstanding,
    currency,
    language,
    subject: REMINDER_TEXT[language].subject(amount),
    body: REMINDER_TEXT[language].body(name, amount),
  };
};

export const receivablesHandlers: Record<string, RpcHandler> = {
  "receivables.getAging": getAging,
  "receivables.getReminder": getReminder,
};
