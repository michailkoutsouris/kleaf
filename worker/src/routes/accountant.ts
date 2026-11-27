// The accountant export on the business file (spec stories 65, 81 and 82): a
// period's journals as rows the window writes into CSV files for the
// accountant's own software (src/lib/accountant-export.ts), saved through
// native save dialogs. Nothing is sent from here.
//
//  1. Sales journal: issued business documents (invoices, receipts, credit
//     notes) with the customer's tax ID and a per-rate net/tax breakdown.
//     Credit notes count NEGATIVE; cancelled documents and delivery notes stay out.
//  2. Expenses journal: purchase orders, header-only expenses included, with
//     the supplier's tax ID.
//  3. Tax summary: output tax per rate against input tax, one block per
//     currency: amounts in different currencies are never added together.
//  4. Staff hours: the period's worked shifts and each staff member's total.
import { and, eq, gte, isNull, lte } from "drizzle-orm";

import type { LocalDb as Db } from "../local/database";
import { inventorySuppliers, invoices, purchaseOrders } from "../local/schema";
import { HttpError } from "../session";
import { readBusinessCurrency } from "./settings";
import { listShiftsInRange } from "./shifts";
import type { LocalRpcHandler as RpcHandler } from "./types";

const round = (v: number) => Math.round(v * 100) / 100;

interface LineItem {
  vatRate?: number;
  netAmount?: number;
  vatAmount?: number;
}
interface Totals {
  netAmount?: number;
  vatAmount?: number;
  grossAmount?: number;
}
interface CustomerSnapshot {
  name?: string;
  taxId?: string;
}

export interface SalesJournalRow {
  issueDate: string;
  documentNumber: string;
  kind: string;
  customerName: string;
  customerTaxId: string;
  /** per-rate breakdown, e.g. { "24": { net, vat }, "13": {…} } */
  vatBreakdown: Record<string, { net: number; vat: number }>;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  currency: string;
}

export interface ExpenseJournalRow {
  orderDate: string;
  reference: string;
  supplierName: string;
  supplierTaxId: string;
  subtotal: number;
  taxAmount: number;
  shippingCost: number;
  discountAmount: number;
  totalAmount: number;
  currency: string;
  paymentStatus: string;
  status: string;
}

/** One currency's output tax per rate against its input tax. */
export interface TaxSummary {
  currency: string;
  sales: Array<{ rate: number; net: number; vat: number }>;
  salesTotals: { net: number; vat: number; gross: number };
  purchases: { net: number; vat: number; total: number; count: number };
}

function parseRange(args: Record<string, unknown>): { from: string; to: string } {
  const from = String(args.from ?? "").slice(0, 10);
  const to = String(args.to ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new HttpError(400, "A from/to date range (YYYY-MM-DD) is required");
  }
  if (from > to) throw new HttpError(400, "The from date must not be after the to date");
  return { from, to };
}

/** The period's journals. A record that names no currency is in the business currency. */
export async function computeExport(db: Db, orgId: string, from: string, to: string) {
  const [shifts, docs, orders, suppliers, businessCurrency] = await Promise.all([
    listShiftsInRange(db, orgId, from, to),
    db.select().from(invoices).where(and(
      eq(invoices.organizationId, orgId),
      isNull(invoices.deletedAt),
      gte(invoices.issueDate, from),
      lte(invoices.issueDate, to),
    )),
    db.select().from(purchaseOrders).where(and(
      eq(purchaseOrders.organizationId, orgId),
      isNull(purchaseOrders.deletedAt),
      gte(purchaseOrders.orderDate, from),
      lte(purchaseOrders.orderDate, to),
    )),
    db.select({
      publicId: inventorySuppliers.publicId,
      companyName: inventorySuppliers.companyName,
      taxId: inventorySuppliers.taxId,
    }).from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    readBusinessCurrency(db, orgId),
  ]);
  const supById = new Map(suppliers.map((s) => [s.publicId, s]));

  const summaries = new Map<string, { rates: Map<number, { net: number; vat: number }>; summary: TaxSummary }>();
  const summaryFor = (currency: string) => {
    let entry = summaries.get(currency);
    if (!entry) {
      entry = {
        rates: new Map(),
        summary: { currency, sales: [], salesTotals: { net: 0, vat: 0, gross: 0 }, purchases: { net: 0, vat: 0, total: 0, count: 0 } },
      };
      summaries.set(currency, entry);
    }
    return entry;
  };

  const salesRows: SalesJournalRow[] = [];
  for (const doc of docs) {
    // Non-fiscal / voided documents stay out of the books.
    if (doc.documentKind === "delivery_note") continue;
    if (doc.cancelledAt != null) continue;
    const sign = doc.documentKind === "credit_note" ? -1 : 1;
    const totals = (doc.totals ?? {}) as Totals;
    const lines = (Array.isArray(doc.lineItems) ? doc.lineItems : []) as LineItem[];
    const customer = (doc.customerSnapshot ?? {}) as CustomerSnapshot;
    const { rates, summary } = summaryFor(doc.currency);

    const breakdown: Record<string, { net: number; vat: number }> = {};
    for (const line of lines) {
      const rate = Number(line.vatRate ?? 0);
      const key = String(rate);
      const cell = breakdown[key] ?? { net: 0, vat: 0 };
      cell.net = round(cell.net + sign * Number(line.netAmount ?? 0));
      cell.vat = round(cell.vat + sign * Number(line.vatAmount ?? 0));
      breakdown[key] = cell;
      const agg = rates.get(rate) ?? { net: 0, vat: 0 };
      agg.net = round(agg.net + sign * Number(line.netAmount ?? 0));
      agg.vat = round(agg.vat + sign * Number(line.vatAmount ?? 0));
      rates.set(rate, agg);
    }

    const net = sign * Number(totals.netAmount ?? 0);
    const vat = sign * Number(totals.vatAmount ?? 0);
    const gross = sign * Number(totals.grossAmount ?? 0);
    summary.salesTotals.net = round(summary.salesTotals.net + net);
    summary.salesTotals.vat = round(summary.salesTotals.vat + vat);
    summary.salesTotals.gross = round(summary.salesTotals.gross + gross);

    salesRows.push({
      issueDate: doc.issueDate,
      documentNumber: doc.documentNumber || doc.publicId,
      kind: doc.documentKind,
      customerName: customer.name ?? "",
      customerTaxId: customer.taxId ?? "",
      vatBreakdown: breakdown,
      netAmount: round(net),
      vatAmount: round(vat),
      grossAmount: round(gross),
      currency: doc.currency,
    });
  }
  salesRows.sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.documentNumber.localeCompare(b.documentNumber));

  const expenseRows: ExpenseJournalRow[] = [];
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const sup = supById.get(order.supplierId);
    const currency = order.currency ?? businessCurrency ?? "";
    const subtotal = Number(order.subtotal ?? 0);
    const tax = Number(order.taxAmount ?? 0);
    const total = Number(order.totalAmount ?? 0);
    const { purchases } = summaryFor(currency).summary;
    purchases.net = round(purchases.net + subtotal);
    purchases.vat = round(purchases.vat + tax);
    purchases.total = round(purchases.total + total);
    purchases.count += 1;
    expenseRows.push({
      orderDate: order.orderDate ?? "",
      reference: order.publicId,
      supplierName: sup?.companyName ?? order.supplierId,
      supplierTaxId: sup?.taxId ?? "",
      subtotal: round(subtotal),
      taxAmount: round(tax),
      shippingCost: round(Number(order.shippingCost ?? 0)),
      discountAmount: round(Number(order.discountAmount ?? 0)),
      totalAmount: round(total),
      currency,
      paymentStatus: order.paymentStatus ?? "",
      status: order.status ?? "",
    });
  }
  expenseRows.sort((a, b) => a.orderDate.localeCompare(b.orderDate) || a.reference.localeCompare(b.reference));

  const taxSummary: TaxSummary[] = [...summaries.values()]
    .map(({ rates, summary }) => ({
      ...summary,
      sales: [...rates.entries()].map(([rate, v]) => ({ rate, net: v.net, vat: v.vat })).sort((a, b) => b.rate - a.rate),
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));

  // Staff hours: per-person totals + the raw shifts.
  const hoursByPerson = new Map<string, { personName: string; shifts: number; hours: number }>();
  for (const shift of shifts) {
    const cur = hoursByPerson.get(shift.personnelId) ?? { personName: shift.personName ?? shift.personnelId, shifts: 0, hours: 0 };
    cur.shifts += 1;
    cur.hours = round(cur.hours + shift.hours);
    hoursByPerson.set(shift.personnelId, cur);
  }
  const hoursRows = [...hoursByPerson.values()].sort((a, b) => a.personName.localeCompare(b.personName));

  return { salesRows, expenseRows, taxSummary, shifts, hoursRows };
}

const getExport: RpcHandler = async ({ db, session, args }) => {
  const { from, to } = parseRange(args);
  return computeExport(db, session.organizationId, from, to);
};

export const accountantHandlers: Record<string, RpcHandler> = {
  "accountant.getExport": getExport,
};
