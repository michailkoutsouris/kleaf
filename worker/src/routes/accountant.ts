// Accountant export bridge (Tier 2 #1): a period-based, generic-CSV package
// the org's accountant imports into their own books (Epsilon/Union/Soft1 all
// import structured CSV). Three journals, computed from the fiscal documents:
//
//  1. SALES journal — issued documents (invoices/receipts/ΑΠΥ/credit notes)
//     with counterparty ΑΦΜ, per-VAT-rate net/VAT breakdown and myDATA
//     code/MARK. Credit notes appear with NEGATIVE amounts; cancelled and
//     delivery-note documents are excluded (non-fiscal).
//  2. EXPENSES journal — purchase orders (incl. header-only expenses) with
//     supplier ΑΦΜ and totals.
//  3. VAT summary — output VAT per rate (sales side) vs input VAT total
//     (purchases side; POs carry an aggregate tax amount, not per-rate).
//
// `accountant.getExport` returns the rows (the client downloads CSVs);
// `accountant.emailExport` builds the same CSVs server-side and emails them
// via the shared Resend transport (graceful skip without RESEND_API_KEY).
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { inventorySuppliers, invoices, purchaseOrders } from "../db/schema";
import {
  emailConfigured,
  ResendRejectedError,
  sendMail,
} from "../lib/email";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
  failExternalEffect,
  markExternalEffectUnknown,
} from "../lib/external-effect";
import { getMutationReceipt, writeMutationReceipt } from "../lib/sync";
import { HttpError } from "../session";
import { listShiftsInRange } from "./shiftsPostgres";
import type { RpcHandler } from "./types";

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
  mydataDocType: string;
  mydataMark: string;
  customerName: string;
  customerTaxId: string;
  /** per-VAT-rate breakdown, e.g. { "24": { net, vat }, "13": {…} } */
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
  paymentStatus: string;
  status: string;
}

export interface VatSummary {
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

/** Core export computation — exported for tests and the email path. */
export async function computeExport(db: Db, orgId: string, from: string, to: string) {
  const shifts = await listShiftsInRange(db, orgId, from, to);
  const [docs, orders, suppliers] = await Promise.all([
    db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, orgId),
          isNull(invoices.deletedAt),
          gte(invoices.issueDate, from),
          lte(invoices.issueDate, to),
        ),
      ),
    db
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, orgId),
          isNull(purchaseOrders.deletedAt),
          gte(purchaseOrders.orderDate, from),
          lte(purchaseOrders.orderDate, to),
        ),
      ),
    db
      .select({
        publicId: inventorySuppliers.publicId,
        companyName: inventorySuppliers.companyName,
        taxId: inventorySuppliers.taxId,
        deletedAt: inventorySuppliers.deletedAt,
      })
      .from(inventorySuppliers)
      .where(eq(inventorySuppliers.organizationId, orgId)),
  ]);
  const supById = new Map(suppliers.map((s) => [s.publicId, s]));

  const salesRows: SalesJournalRow[] = [];
  const vatByRate = new Map<number, { net: number; vat: number }>();
  const salesTotals = { net: 0, vat: 0, gross: 0 };

  for (const doc of docs) {
    // Non-fiscal / voided documents stay out of the books.
    if (doc.documentKind === "delivery_note") continue;
    if (doc.cancelledAt != null) continue;
    const sign = doc.documentKind === "credit_note" ? -1 : 1;
    const totals = (doc.totals ?? {}) as Totals;
    const lines = (Array.isArray(doc.lineItems) ? doc.lineItems : []) as LineItem[];
    const customer = (doc.customerSnapshot ?? {}) as CustomerSnapshot;

    const breakdown: Record<string, { net: number; vat: number }> = {};
    for (const line of lines) {
      const rate = Number(line.vatRate ?? 0);
      const key = String(rate);
      const cell = breakdown[key] ?? { net: 0, vat: 0 };
      cell.net = round(cell.net + sign * Number(line.netAmount ?? 0));
      cell.vat = round(cell.vat + sign * Number(line.vatAmount ?? 0));
      breakdown[key] = cell;
      const agg = vatByRate.get(rate) ?? { net: 0, vat: 0 };
      agg.net = round(agg.net + sign * Number(line.netAmount ?? 0));
      agg.vat = round(agg.vat + sign * Number(line.vatAmount ?? 0));
      vatByRate.set(rate, agg);
    }

    const net = sign * Number(totals.netAmount ?? 0);
    const vat = sign * Number(totals.vatAmount ?? 0);
    const gross = sign * Number(totals.grossAmount ?? 0);
    salesTotals.net = round(salesTotals.net + net);
    salesTotals.vat = round(salesTotals.vat + vat);
    salesTotals.gross = round(salesTotals.gross + gross);

    salesRows.push({
      issueDate: doc.issueDate,
      documentNumber: doc.documentNumber || doc.publicId,
      kind: doc.documentKind,
      mydataDocType: doc.mydataDocType ?? "",
      mydataMark: doc.mydataMark ?? "",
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
  const purchases = { net: 0, vat: 0, total: 0, count: 0 };
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const sup = supById.get(order.supplierId);
    const subtotal = Number(order.subtotal ?? 0);
    const tax = Number(order.taxAmount ?? 0);
    const total = Number(order.totalAmount ?? 0);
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
      paymentStatus: order.paymentStatus ?? "",
      status: order.status ?? "",
    });
  }
  expenseRows.sort((a, b) => a.orderDate.localeCompare(b.orderDate) || a.reference.localeCompare(b.reference));

  const vatSummary: VatSummary = {
    sales: [...vatByRate.entries()]
      .map(([rate, v]) => ({ rate, net: v.net, vat: v.vat }))
      .sort((a, b) => b.rate - a.rate),
    salesTotals,
    purchases,
  };

  // Hours journal (Tier 2 #5): per-person totals + the raw shifts.
  const hoursByPerson = new Map<string, { personName: string; shifts: number; hours: number }>();
  for (const shift of shifts) {
    const cur = hoursByPerson.get(shift.personnelId) ?? { personName: shift.personName ?? shift.personnelId, shifts: 0, hours: 0 };
    cur.shifts += 1;
    cur.hours = round(cur.hours + shift.hours);
    hoursByPerson.set(shift.personnelId, cur);
  }
  const hoursRows = [...hoursByPerson.values()].sort((a, b) => a.personName.localeCompare(b.personName));

  return { salesRows, expenseRows, vatSummary, shifts, hoursRows };
}

// ── CSV rendering (exported for tests + the email path; the client renders
//    its own download from the row data with the same column set) ───────────

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

export function salesCsv(rows: SalesJournalRow[]): string {
  const rates = [...new Set(rows.flatMap((r) => Object.keys(r.vatBreakdown)))].sort((a, b) => Number(b) - Number(a));
  const headers = [
    "Date", "Document", "Kind", "myDATA type", "MARK", "Customer", "VAT ID (ΑΦΜ)",
    ...rates.flatMap((r) => [`Net ${r}%`, `VAT ${r}%`]),
    "Net total", "VAT total", "Gross total", "Currency",
  ];
  return toCsv(
    headers,
    rows.map((r) => [
      r.issueDate, r.documentNumber, r.kind, r.mydataDocType, r.mydataMark, r.customerName, r.customerTaxId,
      ...rates.flatMap((rate) => {
        const cell = r.vatBreakdown[rate];
        return [cell?.net ?? 0, cell?.vat ?? 0];
      }),
      r.netAmount, r.vatAmount, r.grossAmount, r.currency,
    ]),
  );
}

export function expensesCsv(rows: ExpenseJournalRow[]): string {
  return toCsv(
    ["Date", "Reference", "Supplier", "VAT ID (ΑΦΜ)", "Net", "VAT", "Shipping", "Discount", "Total", "Payment status", "Status"],
    rows.map((r) => [
      r.orderDate, r.reference, r.supplierName, r.supplierTaxId,
      r.subtotal, r.taxAmount, r.shippingCost, r.discountAmount, r.totalAmount,
      r.paymentStatus, r.status,
    ]),
  );
}

export function vatSummaryCsv(summary: VatSummary): string {
  const rows: Array<Array<unknown>> = summary.sales.map((s) => [
    "Sales (output)", `${s.rate}%`, s.net, s.vat,
  ]);
  rows.push(["Sales total", "", summary.salesTotals.net, summary.salesTotals.vat]);
  rows.push(["Purchases (input)", "", summary.purchases.net, summary.purchases.vat]);
  rows.push([
    "VAT balance (output − input)", "",
    Math.round((summary.salesTotals.net - summary.purchases.net) * 100) / 100,
    Math.round((summary.salesTotals.vat - summary.purchases.vat) * 100) / 100,
  ]);
  return toCsv(["Section", "Rate", "Net", "VAT"], rows);
}

export function hoursCsv(shifts: Awaited<ReturnType<typeof listShiftsInRange>>): string {
  return toCsv(
    ["Date", "Person", "Start", "End", "Break (min)", "Hours", "Notes"],
    shifts.map((s) => [s.date, s.personName ?? s.personnelId, s.startTime, s.endTime, s.breakMinutes, s.hours, s.notes ?? ""]),
  );
}

// ── handlers ─────────────────────────────────────────────────────────────────

const getExport: RpcHandler = async ({ db, session, args }) => {
  const { from, to } = parseRange(args);
  return computeExport(db, session.organizationId, from, to);
};

/** Email the export package to the accountant (editor+). */
const emailExport: RpcHandler = async ({ db, env, session, args, pool }) => {
  const orgId = session.organizationId;
  const clientMutationId = String(args.clientMutationId ?? "").trim();
  if (!clientMutationId) {
    throw new HttpError(400, "clientMutationId is required");
  }
  const receipt = await getMutationReceipt(db, orgId, args.clientMutationId);
  if (receipt) return receipt.result;

  const { from, to } = parseRange(args);
  const to_ = String(args.recipient ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to_)) throw new HttpError(400, "A valid recipient email is required");

  const data = await computeExport(db, orgId, from, to);
  const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  let result: { status: "sent" | "skipped"; recipient: string; counts: { sales: number; expenses: number } };
  if (!emailConfigured(env)) {
    result = { status: "skipped", recipient: to_, counts: { sales: data.salesRows.length, expenses: data.expenseRows.length } };
  } else {
    const activePool = pool ?? createPool(env);
    const providerIdempotencyKey = `korvin-accountant-${clientMutationId}`;
    const claim = await beginExternalEffect({
      pool: activePool,
      scopeType: "organization",
      scopeId: orgId,
      operation: "accountant.emailExport",
      provider: "resend",
      clientMutationId,
      providerIdempotencyKey,
      request: {
        from,
        to,
        recipient: to_,
        salesCount: data.salesRows.length,
        expenseCount: data.expenseRows.length,
        shiftCount: data.shifts.length,
      },
      actorUserId: session.userId,
    });
    if (claim.kind === "execute") {
      let delivery: Awaited<ReturnType<typeof sendMail>>;
      try {
        delivery = await sendMail(env, {
          to: to_,
          subject: `Accounting export ${from} — ${to}`,
          html: `<p>Attached: sales journal (${data.salesRows.length} documents), expenses journal (${data.expenseRows.length} orders), and the VAT summary for ${from} — ${to}.</p>`,
          text: `Accounting export ${from} — ${to}. Sales: ${data.salesRows.length} documents, expenses: ${data.expenseRows.length} orders.`,
          idempotencyKey: providerIdempotencyKey,
          attachments: [
            { filename: `sales-${from}_${to}.csv`, content: b64(salesCsv(data.salesRows)) },
            { filename: `expenses-${from}_${to}.csv`, content: b64(expensesCsv(data.expenseRows)) },
            { filename: `vat-summary-${from}_${to}.csv`, content: b64(vatSummaryCsv(data.vatSummary)) },
            ...(data.shifts.length
              ? [{ filename: `hours-${from}_${to}.csv`, content: b64(hoursCsv(data.shifts)) }]
              : []),
          ],
        });
      } catch (error) {
        if (error instanceof ResendRejectedError) {
          await failExternalEffect({
            pool: activePool,
            claim,
            errorCode: `RESEND_HTTP_${error.status}`,
          });
          throw new HttpError(502, "The email provider rejected the request");
        }
        await markExternalEffectUnknown({
          pool: activePool,
          claim,
          errorCode: externalErrorCode(error, "RESEND"),
        });
        throw externalOutcomeUnknown(claim, error);
      }
      await confirmExternalEffect({
        pool: activePool,
        claim,
        providerResultId: delivery.id,
      });
    }
    result = { status: "sent", recipient: to_, counts: { sales: data.salesRows.length, expenses: data.expenseRows.length } };
  }
  await writeMutationReceipt(db, {
    organizationId: orgId,
    clientMutationId: args.clientMutationId,
    deviceId: args.deviceId,
    result,
    entityKinds: ["invoices"],
    touchedSyncIds: [],
  });
  return result;
};

export const accountantHandlers: Record<string, RpcHandler> = {
  "accountant.getExport": getExport,
  "accountant.emailExport": emailExport,
};

export const accountantMutations = ["accountant.emailExport"];
