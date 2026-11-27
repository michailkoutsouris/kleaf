// The accountant export's CSV files, written in the window from the rows of
// accountant.getExport with the separator and decimal mark the owner chose:
// the sales journal (with each recorded fiscal document, labelled as entered
// by the owner and not verified), the expenses journal, the tax summary (one
// block per currency, never a total across two) and, when there are any, the
// staff hours. The dialog saves each one through a native save dialog.
import type { AccountantExport } from "./accountant-storage";
import { buildCsvContent, type CsvCell, type CsvFormat } from "./csv-export";
import { FISCAL_DOCUMENT_CHANNELS } from "./fiscal-documents-storage";
import { t } from "./i18n";

export interface CsvFile {
  filename: string;
  content: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const joined = (values: string[]) => values.join(" | ");

export function accountantCsvFiles(
  data: AccountantExport,
  period: { from: string; to: string },
  format: CsvFormat,
): CsvFile[] {
  const file = (name: string, headers: string[], rows: CsvCell[][]): CsvFile => ({
    filename: `${name}-${period.from}_${period.to}.csv`,
    content: buildCsvContent(headers, rows, format),
  });
  const rates = [...new Set(data.salesRows.flatMap((r) => Object.keys(r.vatBreakdown)))].sort((a, b) => Number(b) - Number(a));

  const files = [
    file(
      "sales",
      [
        t("Date"), t("Document"), t("Kind"), t("Customer"), t("Tax ID"),
        ...rates.flatMap((r) => [`${t("Net")} ${r}%`, `${t("VAT")} ${r}%`]),
        t("Net total"), t("VAT total"), t("Gross total"), t("Currency"),
        t("Fiscal document channel (entered by you, not verified)"),
        t("Fiscal document number (entered by you, not verified)"),
        t("Authority mark (entered by you, not verified)"),
      ],
      data.salesRows.map((r) => [
        r.issueDate, r.documentNumber, r.kind, r.customerName, r.customerTaxId,
        ...rates.flatMap((rate) => [r.vatBreakdown[rate]?.net ?? 0, r.vatBreakdown[rate]?.vat ?? 0]),
        r.netAmount, r.vatAmount, r.grossAmount, r.currency,
        joined(r.fiscalDocuments.map((d) => t(FISCAL_DOCUMENT_CHANNELS[d.channel] ?? d.channel))),
        joined(r.fiscalDocuments.map((d) => d.documentNumber)),
        joined(r.fiscalDocuments.map((d) => d.authorityMark)),
      ]),
    ),
    file(
      "expenses",
      [t("Date"), t("Reference"), t("Supplier"), t("Tax ID"), t("Net"), t("VAT"), t("Shipping"), t("Discount"), t("Total"), t("Currency"), t("Payment status"), t("Status")],
      data.expenseRows.map((r) => [
        r.orderDate, r.reference, r.supplierName, r.supplierTaxId,
        r.subtotal, r.taxAmount, r.shippingCost, r.discountAmount, r.totalAmount, r.currency,
        r.paymentStatus, r.status,
      ]),
    ),
    file(
      "tax-summary",
      [t("Currency"), t("Section"), t("Rate"), t("Net"), t("VAT")],
      data.taxSummary.flatMap((s) => [
        ...s.sales.map((rate) => [s.currency, t("Sales (output)"), `${rate.rate}%`, rate.net, rate.vat]),
        [s.currency, t("Sales total"), "", s.salesTotals.net, s.salesTotals.vat],
        [s.currency, t("Purchases (input)"), "", s.purchases.net, s.purchases.vat],
        [s.currency, t("VAT balance"), "", r2(s.salesTotals.net - s.purchases.net), r2(s.salesTotals.vat - s.purchases.vat)],
      ]),
    ),
  ];
  if (data.shifts.length > 0) {
    files.push(file(
      "hours",
      [t("Date"), t("Staff member"), t("Start"), t("End"), t("Break (min)"), t("Hours"), t("Notes")],
      data.shifts.map((s) => [s.date, s.personName ?? s.personnelId, s.startTime, s.endTime, s.breakMinutes, s.hours, s.notes ?? ""]),
    ));
  }
  return files;
}
