// The accountant export on the business file (spec stories 65, 81 and 82): a
// period's journals as rows the window writes into CSV files for the
// accountant's own software (src/lib/accountant-export.ts), saved through
// native save dialogs. Nothing is sent from here.
//
//  1. Sales journal: issued business documents (invoices, receipts, credit
//     notes) with the customer's tax ID and a net/tax breakdown per tax code
//     (taxColumns): compound taxes stay apart, and exempt, reverse-charge and
//     zero-rated sales each keep their own code.
//     Credit notes count NEGATIVE; drafts, cancelled documents and delivery
//     notes stay out. Each row carries the recorded fiscal documents (channel,
//     number, authority mark: entered by the owner, never verified) covering
//     the document or its sale; a sale with one but no business document is a
//     row of its own. Nothing the app's own tax-authority transmission stored
//     (the document-type code, its mark) is read.
//  2. Expenses journal: purchase orders, header-only expenses included, with
//     the supplier's tax ID.
//  3. Tax summary: output tax per tax code against input tax, one block per
//     currency: amounts in different currencies are never added together.
//  4. Staff hours: the period's worked shifts and each staff member's total.
import { and, eq, gte, inArray, isNotNull, isNull, lte } from "drizzle-orm";

import type { LineTax, TaxKind, Wording } from "../../../src/shared/tax-engine";

import type { LocalDb as Db } from "../local/database";
import {
  customers,
  customerSaleItems,
  customerSales,
  fiscalDocuments,
  inventorySuppliers,
  invoices,
  purchaseOrders,
} from "../local/schema";
import { HttpError } from "../session";
import { buildCustomerSnapshot, calculateTotals, saleDocumentLines } from "./invoices";
import { readBusinessCurrency } from "./settings";
import { listShiftsInRange } from "./shifts";
import type { LocalRpcHandler as RpcHandler } from "./types";
import { roundMoney as round } from "../../../src/shared/tax-engine";


interface LineItem {
  vatRate?: number;
  netAmount?: number;
  vatAmount?: number;
  /** The tax codes the line was taxed with (none on a document from before the tax engine). */
  taxes?: LineTax[];
}

/**
 * One column of the tax breakdown: a tax code at its rate (`<code>@<rate>`),
 * or, for a line from before the tax engine, its one rate (`<rate>`, no label
 * or kind). A line with no tax at all is under "0".
 */
export type TaxColumn = { key: string; label: Wording | null; rate: number; kind: TaxKind | null };

/** The columns a line's taxes go under, each with its tax. */
function taxColumns(line: LineItem): Array<TaxColumn & { vat: number }> {
  if (!Array.isArray(line.taxes)) {
    const rate = Number(line.vatRate ?? 0);
    return [{ key: String(rate), label: null, rate, kind: null, vat: Number(line.vatAmount ?? 0) }];
  }
  if (line.taxes.length === 0) return [{ key: "0", label: null, rate: 0, kind: null, vat: 0 }];
  return line.taxes.map((tax) => ({
    key: `${tax.code}@${tax.rate}`,
    label: tax.label ?? null,
    rate: tax.rate,
    kind: tax.kind ?? null,
    vat: Number(tax.amount ?? 0),
  }));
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

/** A recorded fiscal document as the owner entered it. */
export interface RecordedFiscalDocument {
  channel: string;
  documentNumber: string;
  authorityMark: string;
}

export interface SalesJournalRow {
  issueDate: string;
  documentNumber: string;
  kind: string;
  customerName: string;
  customerTaxId: string;
  /** Net and tax per tax column (TaxColumn's key), e.g. { "gst@5": { net, vat }, "pst@7": {…} } */
  vatBreakdown: Record<string, { net: number; vat: number }>;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  currency: string;
  fiscalDocuments: RecordedFiscalDocument[];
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

/** One currency's output tax per tax column against its input tax. */
export interface TaxSummary {
  currency: string;
  sales: Array<TaxColumn & { net: number; vat: number }>;
  salesTotals: { net: number; vat: number; gross: number };
  purchases: { net: number; vat: number; total: number; count: number };
}

/** A sales journal row before its amounts are signed and summed. */
interface JournalEntry {
  issueDate: string;
  documentNumber: string;
  kind: string;
  customer: CustomerSnapshot;
  lines: LineItem[];
  totals: Totals;
  currency: string;
  fiscalDocuments: RecordedFiscalDocument[];
}

/** The live recorded fiscal documents, oldest first, by the business document or sale they cover. */
async function loadRecordedFiscalDocuments(db: Db, orgId: string) {
  const rows = await db.select().from(fiscalDocuments)
    .where(and(eq(fiscalDocuments.organizationId, orgId), isNull(fiscalDocuments.deletedAt)));
  rows.sort((a, b) => a.createdAt - b.createdAt || a.publicId.localeCompare(b.publicId));
  const byInvoice = new Map<string, RecordedFiscalDocument[]>();
  const bySale = new Map<string, RecordedFiscalDocument[]>();
  for (const row of rows) {
    const [map, key] = row.invoicePublicId ? [byInvoice, row.invoicePublicId] : [bySale, row.customerSalePublicId];
    if (!key) continue;
    map.set(key, [...(map.get(key) ?? []), { channel: row.channel, documentNumber: row.documentNumber, authorityMark: row.authorityMark }]);
  }
  return { byInvoice, bySale };
}

/**
 * The period's sales that a recorded fiscal document covers but no issued
 * business document does: their lines as a document would show them, in the
 * sale's own currency (the business currency it was made in).
 */
async function undocumentedSales(
  db: Db,
  orgId: string,
  from: string,
  to: string,
  bySale: Map<string, RecordedFiscalDocument[]>,
  currency: string,
): Promise<JournalEntry[]> {
  const sales = (await db.select().from(customerSales).where(and(
    eq(customerSales.organizationId, orgId),
    isNull(customerSales.deletedAt),
    gte(customerSales.saleDate, from),
    lte(customerSales.saleDate, to),
  ))).filter((sale) => bySale.has(sale.publicId));
  const saleIds = sales.map((sale) => sale.publicId);
  if (saleIds.length === 0) return [];
  const [documented, items] = await Promise.all([
    db.select({ saleId: invoices.sourceSalePublicId, kind: invoices.documentKind }).from(invoices).where(and(
      eq(invoices.organizationId, orgId),
      inArray(invoices.sourceSalePublicId, saleIds),
      isNull(invoices.deletedAt),
      isNull(invoices.cancelledAt),
      isNotNull(invoices.documentNumber),
    )),
    db.select().from(customerSaleItems).where(and(
      eq(customerSaleItems.organizationId, orgId),
      inArray(customerSaleItems.customerSaleId, saleIds),
      isNull(customerSaleItems.deletedAt),
    )),
  ]);
  const hasDocument = new Set(documented.filter((d) => d.kind !== "delivery_note").map((d) => d.saleId));
  const open = sales.filter((sale) => !hasDocument.has(sale.publicId));
  const customerIds = open.map((sale) => sale.customerPublicId).filter((id): id is string => Boolean(id));
  const customerRows = customerIds.length === 0 ? [] : await db.select().from(customers)
    .where(and(eq(customers.organizationId, orgId), inArray(customers.publicId, customerIds)));
  const customerById = new Map(customerRows.map((c) => [c.publicId, c]));
  return open.map((sale) => {
    const lines = saleDocumentLines(sale, items.filter((item) => item.customerSaleId === sale.publicId));
    return {
      issueDate: sale.saleDate!,
      documentNumber: sale.publicId,
      kind: "sale",
      customer: buildCustomerSnapshot(customerById.get(sale.customerPublicId ?? "") ?? null, "Walk-in customer"),
      lines,
      totals: calculateTotals(lines, { totalOverride: Number(sale.amount ?? calculateTotals(lines).grossAmount) }),
      currency: sale.currency ?? currency,
      fiscalDocuments: bySale.get(sale.publicId) ?? [],
    };
  });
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

  const summaries = new Map<string, { rates: Map<string, TaxColumn & { net: number; vat: number }>; summary: TaxSummary }>();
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

  const recorded = await loadRecordedFiscalDocuments(db, orgId);
  const entries: JournalEntry[] = [];
  for (const doc of docs) {
    // Drafts, delivery notes and voided documents stay out of the books.
    if (doc.documentNumber == null || doc.documentKind === "delivery_note" || doc.cancelledAt != null) continue;
    entries.push({
      issueDate: doc.issueDate,
      documentNumber: doc.documentNumber,
      kind: doc.documentKind,
      customer: (doc.customerSnapshot ?? {}) as CustomerSnapshot,
      lines: (Array.isArray(doc.lineItems) ? doc.lineItems : []) as LineItem[],
      totals: (doc.totals ?? {}) as Totals,
      currency: doc.currency,
      fiscalDocuments: [
        ...(recorded.byInvoice.get(doc.publicId) ?? []),
        ...(doc.sourceSalePublicId ? recorded.bySale.get(doc.sourceSalePublicId) ?? [] : []),
      ],
    });
  }
  entries.push(...(await undocumentedSales(db, orgId, from, to, recorded.bySale, businessCurrency ?? "")));

  const salesRows: SalesJournalRow[] = [];
  for (const entry of entries) {
    const sign = entry.kind === "credit_note" ? -1 : 1;
    const { totals, lines, customer } = entry;
    const { rates, summary } = summaryFor(entry.currency);

    const breakdown: Record<string, { net: number; vat: number }> = {};
    for (const line of lines) {
      const net = sign * Number(line.netAmount ?? 0);
      for (const { vat, ...column } of taxColumns(line)) {
        const cell = breakdown[column.key] ?? { net: 0, vat: 0 };
        cell.net = round(cell.net + net);
        cell.vat = round(cell.vat + sign * vat);
        breakdown[column.key] = cell;
        const agg = rates.get(column.key) ?? { ...column, net: 0, vat: 0 };
        agg.net = round(agg.net + net);
        agg.vat = round(agg.vat + sign * vat);
        rates.set(column.key, agg);
      }
    }

    const net = sign * Number(totals.netAmount ?? 0);
    const vat = sign * Number(totals.vatAmount ?? 0);
    const gross = sign * Number(totals.grossAmount ?? 0);
    summary.salesTotals.net = round(summary.salesTotals.net + net);
    summary.salesTotals.vat = round(summary.salesTotals.vat + vat);
    summary.salesTotals.gross = round(summary.salesTotals.gross + gross);

    salesRows.push({
      issueDate: entry.issueDate,
      documentNumber: entry.documentNumber,
      kind: entry.kind,
      customerName: customer.name ?? "",
      customerTaxId: customer.taxId ?? "",
      vatBreakdown: breakdown,
      netAmount: round(net),
      vatAmount: round(vat),
      grossAmount: round(gross),
      currency: entry.currency,
      fiscalDocuments: entry.fiscalDocuments,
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
      sales: [...rates.values()].sort((a, b) => b.rate - a.rate || a.key.localeCompare(b.key)),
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
