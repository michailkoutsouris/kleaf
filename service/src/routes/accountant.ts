// The accountant export on the business file (spec stories 65, 81 and 82): a
// period's journals as rows the window writes into CSV files for the
// accountant's own software (src/features/invoicing/accountant-export.ts), saved through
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
//  2. Expenses journal: purchase orders and expenses, with the supplier's
//     tax ID.
//  3. Tax summary: output tax per tax code against input tax, one block per
//     currency: amounts in different currencies are never added together.
//  4. Staff hours: the period's worked shifts and each staff member's total.
import { and, gte, inArray, isNull, lte } from "drizzle-orm";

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
  saleReturns,
  type CustomerSale,
} from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { returnLines } from "../local/sale-returns";
import { documentWording } from "../../../src/shared/document-wording";
import { buildCustomerSnapshot, businessDocumentLanguage, calculateTotals, saleDocumentLines } from "../local/documents";
import { readSettings } from "../local/business-settings";
import { listShiftsInRange } from "./shifts";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { roundMoney, roundTo } from "../../../src/shared/rounding";
import { booksSign, inBooks } from "../../../src/shared/business-documents";
import { isLiveExpense } from "../../../src/shared/vocabularies";


interface LineItem {
  netAmount: number;
  /** The tax codes the line was taxed with. */
  taxes: LineTax[];
}

/**
 * One column of the tax breakdown: a tax code at its rate (`<code>@<rate>`).
 * A line with no tax at all is under "0", with no label or kind.
 */
type TaxColumn = { key: string; label: Wording | null; rate: number; kind: TaxKind | null };

/** The columns a line's taxes go under, each with its tax. */
function taxColumns(line: LineItem): Array<TaxColumn & { vat: number }> {
  if (line.taxes.length === 0) return [{ key: "0", label: null, rate: 0, kind: null, vat: 0 }];
  return line.taxes.map((tax) => ({
    key: `${tax.code}@${tax.rate}`,
    label: tax.label ?? null,
    rate: tax.rate,
    kind: tax.kind ?? null,
    vat: tax.amount ?? 0,
  }));
}
interface Totals {
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
}
interface CustomerSnapshot {
  name?: string;
  taxId?: string;
}

/** A recorded fiscal document as the owner entered it. */
interface RecordedFiscalDocument {
  channel: string;
  documentNumber: string;
  authorityMark: string;
}

interface SalesJournalRow {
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

interface ExpenseJournalRow {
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
interface TaxSummary {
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
async function loadRecordedFiscalDocuments(db: Db) {
  const rows = await db.select().from(fiscalDocuments)
    .where(and(isNull(fiscalDocuments.deletedAt)));
  rows.sort((a, b) => a.createdAt - b.createdAt || a.publicId.localeCompare(b.publicId));
  const byInvoice = new Map<string, RecordedFiscalDocument[]>();
  const bySale = new Map<string, RecordedFiscalDocument[]>();
  for (const row of rows) {
    const [map, key] = row.invoiceId ? [byInvoice, row.invoiceId] : [bySale, row.customerSaleId];
    if (!key) continue;
    map.set(key, [...(map.get(key) ?? []), { channel: row.channel, documentNumber: row.documentNumber, authorityMark: row.authorityMark }]);
  }
  return { byInvoice, bySale };
}

/** The ones of `sales` that a recorded fiscal document covers but no issued business document does, with their lines and customers. */
async function withoutDocument(db: Db, sales: CustomerSale[], bySale: Map<string, RecordedFiscalDocument[]>) {
  const covered = sales.filter((sale) => bySale.has(sale.publicId));
  const saleIds = covered.map((sale) => sale.publicId);
  const documented = await db.select({
    saleId: invoices.sourceSaleId,
    documentKind: invoices.documentKind,
    documentNumber: invoices.documentNumber,
    cancelledAt: invoices.cancelledAt,
  }).from(invoices).where(and(inArray(invoices.sourceSaleId, saleIds), isNull(invoices.deletedAt)));
  const hasDocument = new Set(documented.filter(inBooks).map((d) => d.saleId));
  const open = covered.filter((sale) => !hasDocument.has(sale.publicId));
  const items = await db.select().from(customerSaleItems).where(and(
    inArray(customerSaleItems.customerSaleId, open.map((sale) => sale.publicId)),
    isNull(customerSaleItems.deletedAt),
  ));
  const customerIds = open.map((sale) => sale.customerId).filter((id): id is string => Boolean(id));
  const customerById = new Map((await db.select().from(customers).where(inArray(customers.publicId, customerIds))).map((c) => [c.publicId, c]));
  // Worded as a document issued now would be: in the business file's document language.
  return { open, items, customerById, language: await businessDocumentLanguage(db, undefined) };
}

/** What came back in the period of sales with no issued business document: a credit note stands for the others. */
async function undocumentedReturns(db: Db, from: string, to: string, bySale: Map<string, RecordedFiscalDocument[]>, currency: string): Promise<JournalEntry[]> {
  const returns = await db.select().from(saleReturns).where(and(isNull(saleReturns.deletedAt), gte(saleReturns.returnDate, from), lte(saleReturns.returnDate, to)));
  const sales = await db.select().from(customerSales).where(and(inArray(customerSales.publicId, returns.map((one) => one.customerSaleId)), isNull(customerSales.deletedAt)));
  const { open, items, customerById, language } = await withoutDocument(db, sales, bySale);
  return returns.flatMap((back) => {
    const sale = open.find((one) => one.publicId === back.customerSaleId);
    if (!sale) return [];
    const saleCurrency = sale.currency ?? currency;
    const returned = returnLines(db, [back]).flatMap((line) => {
      const sold = items.find((item) => item.publicId === line.customerSaleItemId);
      return sold ? [{ ...sold, quantity: line.quantity, netAmount: line.netAmount, taxAmount: line.taxAmount, lineTotal: line.lineTotal, taxes: line.taxes }] : [];
    });
    const lines = saleDocumentLines(sale, returned, language, saleCurrency);
    return [{
      issueDate: back.returnDate,
      documentNumber: back.publicId,
      kind: "sale_return",
      customer: buildCustomerSnapshot(customerById.get(sale.customerId ?? "") ?? null, documentWording(language).source.walkInCustomer),
      lines,
      totals: calculateTotals(lines, { totalOverride: back.amount, currency: saleCurrency }),
      currency: saleCurrency,
      fiscalDocuments: bySale.get(sale.publicId) ?? [],
    }];
  });
}

/**
 * The period's sales that a recorded fiscal document covers but no issued
 * business document does: their lines as a document would show them, in the
 * sale's own currency (the business currency it was made in).
 */
async function undocumentedSales(
  db: Db,
  from: string,
  to: string,
  bySale: Map<string, RecordedFiscalDocument[]>,
  currency: string,
): Promise<JournalEntry[]> {
  const sales = await db.select().from(customerSales).where(and(
    isNull(customerSales.deletedAt),
    gte(customerSales.saleDate, from),
    lte(customerSales.saleDate, to),
  ));
  const { open, items, customerById, language } = await withoutDocument(db, sales, bySale);
  return open.map((sale) => {
    const saleCurrency = sale.currency ?? currency;
    const lines = saleDocumentLines(sale, items.filter((item) => item.customerSaleId === sale.publicId), language, saleCurrency);
    return {
      issueDate: sale.saleDate!,
      documentNumber: sale.publicId,
      kind: "sale",
      customer: buildCustomerSnapshot(customerById.get(sale.customerId ?? "") ?? null, documentWording(language).source.walkInCustomer),
      lines,
      totals: calculateTotals(lines, { totalOverride: sale.amount ?? calculateTotals(lines, { currency: saleCurrency }).grossAmount, currency: saleCurrency }),
      currency: saleCurrency,
      fiscalDocuments: bySale.get(sale.publicId) ?? [],
    };
  });
}

function parseRange(args: { from: string; to: string }): { from: string; to: string } {
  if (args.from > args.to) throw new HttpError(400, "The from date must not be after the to date");
  return { from: args.from, to: args.to };
}

/** The period's journals. A record that names no currency is in the business currency. */
async function computeExport(db: Db, from: string, to: string) {
  const [shifts, docs, orders, suppliers, businessCurrency] = await Promise.all([
    listShiftsInRange(db, from, to),
    db.select().from(invoices).where(and(
      isNull(invoices.deletedAt),
      gte(invoices.issueDate, from),
      lte(invoices.issueDate, to),
    )),
    db.select().from(purchaseOrders).where(and(
      isNull(purchaseOrders.deletedAt),
      gte(purchaseOrders.orderDate, from),
      lte(purchaseOrders.orderDate, to),
    )),
    db.select({
      publicId: inventorySuppliers.publicId,
      name: inventorySuppliers.name,
      taxId: inventorySuppliers.taxId,
    }).from(inventorySuppliers),
    readSettings(db).then((s) => s.currency),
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

  const recorded = await loadRecordedFiscalDocuments(db);
  const entries: JournalEntry[] = [];
  for (const doc of docs) {
    if (!inBooks(doc)) continue;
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
        ...(doc.sourceSaleId ? recorded.bySale.get(doc.sourceSaleId) ?? [] : []),
      ],
    });
  }
  entries.push(...(await undocumentedSales(db, from, to, recorded.bySale, businessCurrency ?? "")));
  entries.push(...(await undocumentedReturns(db, from, to, recorded.bySale, businessCurrency ?? "")));

  const salesRows: SalesJournalRow[] = [];
  for (const entry of entries) {
    const sign = entry.kind === "sale_return" ? -1 : booksSign(entry.kind);
    const { totals, lines, customer } = entry;
    const { rates, summary } = summaryFor(entry.currency);

    const currency = entry.currency;
    const breakdown: Record<string, { net: number; vat: number }> = {};
    for (const line of lines) {
      const net = sign * line.netAmount;
      for (const { vat, ...column } of taxColumns(line)) {
        const cell = breakdown[column.key] ?? { net: 0, vat: 0 };
        cell.net = roundMoney(cell.net + net, currency);
        cell.vat = roundMoney(cell.vat + sign * vat, currency);
        breakdown[column.key] = cell;
        const agg = rates.get(column.key) ?? { ...column, net: 0, vat: 0 };
        agg.net = roundMoney(agg.net + net, currency);
        agg.vat = roundMoney(agg.vat + sign * vat, currency);
        rates.set(column.key, agg);
      }
    }

    const net = sign * totals.netAmount;
    const vat = sign * totals.vatAmount;
    const gross = sign * totals.grossAmount;
    summary.salesTotals.net = roundMoney(summary.salesTotals.net + net, currency);
    summary.salesTotals.vat = roundMoney(summary.salesTotals.vat + vat, currency);
    summary.salesTotals.gross = roundMoney(summary.salesTotals.gross + gross, currency);

    salesRows.push({
      issueDate: entry.issueDate,
      documentNumber: entry.documentNumber,
      kind: entry.kind,
      customerName: customer.name ?? "",
      customerTaxId: customer.taxId ?? "",
      vatBreakdown: breakdown,
      netAmount: roundMoney(net, currency),
      vatAmount: roundMoney(vat, currency),
      grossAmount: roundMoney(gross, currency),
      currency: entry.currency,
      fiscalDocuments: entry.fiscalDocuments,
    });
  }
  salesRows.sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.documentNumber.localeCompare(b.documentNumber));

  const expenseRows: ExpenseJournalRow[] = [];
  for (const order of orders) {
    if (!isLiveExpense(order)) continue;
    const sup = supById.get(order.supplierId);
    const currency = order.currency ?? businessCurrency ?? "";
    const subtotal = order.subtotal ?? 0;
    const tax = order.taxAmount ?? 0;
    const total = order.totalAmount ?? 0;
    const { purchases } = summaryFor(currency).summary;
    purchases.net = roundMoney(purchases.net + subtotal, currency);
    purchases.vat = roundMoney(purchases.vat + tax, currency);
    purchases.total = roundMoney(purchases.total + total, currency);
    purchases.count += 1;
    expenseRows.push({
      orderDate: order.orderDate ?? "",
      reference: order.publicId,
      supplierName: sup?.name ?? order.supplierId,
      supplierTaxId: sup?.taxId ?? "",
      subtotal: roundMoney(subtotal, currency),
      taxAmount: roundMoney(tax, currency),
      shippingCost: roundMoney(order.shippingCost ?? 0, currency),
      discountAmount: roundMoney(order.discountAmount ?? 0, currency),
      totalAmount: roundMoney(total, currency),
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

  const hoursByPerson = new Map<string, { personName: string; shifts: number; hours: number }>();
  for (const shift of shifts) {
    const cur = hoursByPerson.get(shift.personnelId) ?? { personName: shift.personName ?? shift.personnelId, shifts: 0, hours: 0 };
    cur.shifts += 1;
    cur.hours = roundTo(cur.hours + shift.hours, 2);
    hoursByPerson.set(shift.personnelId, cur);
  }
  const hoursRows = [...hoursByPerson.values()].sort((a, b) => a.personName.localeCompare(b.personName));

  return { salesRows, expenseRows, taxSummary, shifts, hoursRows };
}

const getExport = defineHandler("accountant.getExport", async ({ db, args }) => {
  const { from, to } = parseRange(args);
  return computeExport(db, from, to);
});

export const accountantHandlers = {
  "accountant.getExport": getExport,
} satisfies RpcTable<RpcHandler>;
