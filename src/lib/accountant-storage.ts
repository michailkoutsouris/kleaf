// Client data layer for the accountant export bridge. The export is a
// one-shot read (rpcQuery); emailing it to the accountant is a mutation.
import { createClientMutationId, rpcApi, rpcMutation, rpcQuery } from "@/lib/rpc-client";

export interface SalesJournalRow {
  issueDate: string;
  documentNumber: string;
  kind: string;
  mydataDocType: string;
  mydataMark: string;
  customerName: string;
  customerTaxId: string;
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

export interface AccountantExport {
  salesRows: SalesJournalRow[];
  expenseRows: ExpenseJournalRow[];
  vatSummary: VatSummary;
}

export async function getAccountantExport(from: string, to: string): Promise<AccountantExport> {
  return rpcQuery<AccountantExport>(rpcApi.accountant.getExport, { from, to });
}

export interface EmailExportResult {
  status: "sent" | "skipped";
  recipient: string;
  counts: { sales: number; expenses: number };
}

export async function emailAccountantExport(
  from: string,
  to: string,
  recipient: string,
): Promise<EmailExportResult> {
  return rpcMutation<EmailExportResult>(rpcApi.accountant.emailExport, {
    from,
    to,
    recipient,
    clientMutationId: createClientMutationId(),
  });
}
