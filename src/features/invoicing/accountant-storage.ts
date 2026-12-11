// Client data layer for the accountant export: one read (rpcQuery) of a
// period's journals, which the window writes into CSV files
// (src/features/invoicing/accountant-export.ts). Nothing is sent anywhere.
import { rpcQuery } from "@/lib/rpc-client";

import { api, type RpcResult } from "@/lib/rpc-api";

/** accountant.getExport's answer: a period's journals, tax summary and worked hours. */
export type AccountantExport = RpcResult<"accountant.getExport">;
export type SalesJournalRow = AccountantExport["salesRows"][number];
export type ExpenseJournalRow = AccountantExport["expenseRows"][number];
/** One currency's output tax per tax column against its input tax. */
export type TaxSummary = AccountantExport["taxSummary"][number];
/** One column of the tax breakdown: a tax code at its rate (a line with no tax is under "0"). */
export type TaxColumn = Omit<TaxSummary["sales"][number], "net" | "vat">;

export function getAccountantExport(from: string, to: string) {
  return rpcQuery(api.accountant.getExport, { from, to });
}
