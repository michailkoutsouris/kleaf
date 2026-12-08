// Client data layer for the accountant export: one read (rpcQuery) of a
// period's journals, which the window writes into CSV files
// (src/lib/accountant-export.ts). Nothing is sent anywhere.
import { rpcQuery } from "@/lib/rpc-client";

import type { TaxKind, Wording } from "@/shared/tax-engine";

import type { FiscalDocumentChannel } from "./fiscal-documents-storage";
import { api } from "@/lib/rpc-api";

/**
 * One column of the tax breakdown: a tax code at its rate, or, for a line from
 * before the tax engine, its one rate (no label or kind).
 */
export interface TaxColumn {
  key: string;
  label: Wording | null;
  rate: number;
  kind: TaxKind | null;
}

/** A recorded fiscal document as the owner entered it; never verified. */
export interface RecordedFiscalDocument {
  channel: FiscalDocumentChannel;
  documentNumber: string;
  authorityMark: string;
}

export interface SalesJournalRow {
  issueDate: string;
  documentNumber: string;
  /** A business document's kind, or "sale" for a sale with a recorded fiscal document and no business document. */
  kind: string;
  customerName: string;
  customerTaxId: string;
  /** Net and tax per tax column, by its key. */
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

export interface WorkedShift {
  id: string;
  personnelId: string;
  personName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  hours: number;
  notes: string | null;
}

export interface AccountantExport {
  salesRows: SalesJournalRow[];
  expenseRows: ExpenseJournalRow[];
  /** One entry per currency: amounts in different currencies are never added together. */
  taxSummary: TaxSummary[];
  shifts: WorkedShift[];
  hoursRows: Array<{ personName: string; shifts: number; hours: number }>;
}

export async function getAccountantExport(from: string, to: string): Promise<AccountantExport> {
  return rpcQuery<AccountantExport>(api.accountant.getExport, { from, to });
}
