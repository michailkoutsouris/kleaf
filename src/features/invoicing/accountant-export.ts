// The accountant export's CSV files, written in the window from the rows of
// accountant.getExport with the separator and decimal mark the owner chose:
// the sales journal (with each recorded fiscal document, labelled as entered
// by the owner and not verified), the expenses journal, the tax summary (one
// block per currency, never a total across two) and, when there are any, the
// staff hours. The dialog saves each one through a native save dialog.
import { pickWording, TAX_KINDS } from "@/shared/tax-engine";

import type { AccountantExport, TaxColumn } from "./accountant-storage";
import { buildCsvContent, type CsvCell, type CsvFormat } from "@/lib/csv-export";
import { fileName } from "@/shared/file-name";
import { FISCAL_DOCUMENT_CHANNEL } from "./fiscal-documents-storage";
import { t } from "@/lib/i18n";
import { currentLanguage } from "@/lib/preferences";
import { roundMoney } from "@/shared/rounding";

export interface CsvFile {
  filename: string;
  content: string;
}

const joined = (values: string[]) => values.join(" | ");

/**
 * A tax column's name: the tax code's label in the interface language (the
 * untaxed "0" column has only its rate), with the rate when the label lacks it, and the kind when no tax is charged, so exempt,
 * reverse-charge and zero-rated sales read apart.
 */
function taxColumnName({ label, rate, kind }: TaxColumn): string {
  const name = (label && pickWording(label, currentLanguage())) || `${rate}%`;
  if (kind === "zero" || kind === "exempt" || kind === "reverse-charge") {
    const kindName = t(TAX_KINDS.entries[kind].label);
    return name === kindName ? name : `${name} (${kindName})`;
  }
  return name.includes(`${rate}%`) ? name : `${name} ${rate}%`;
}

export function accountantCsvFiles(
  data: AccountantExport,
  period: { from: string; to: string },
  format: CsvFormat,
): CsvFile[] {
  const file = (name: string, headers: string[], rows: CsvCell[][]): CsvFile => ({
    filename: fileName(`${name}-${period.from}_${period.to}`, "csv"),
    content: buildCsvContent(headers, rows, format),
  });
  // One column per tax code (described in the tax summary), never one per summed rate.
  const described = new Map(data.taxSummary.flatMap((summary) => summary.sales).map((column) => [column.key, column]));
  const columns = [...new Set(data.salesRows.flatMap((r) => Object.keys(r.vatBreakdown)))]
    .map((key): TaxColumn => described.get(key) ?? { key, label: null, rate: Number(key) || 0, kind: null })
    .sort((a, b) => b.rate - a.rate || a.key.localeCompare(b.key));

  const files = [
    file(
      "sales",
      [
        t("Date"), t("Document"), t("Kind"), t("Customer"), t("Tax ID"),
        ...columns.flatMap((column) => [`${t("Net")} ${taxColumnName(column)}`, `${t("VAT")} ${taxColumnName(column)}`]),
        t("Net total"), t("VAT total"), t("Gross total"), t("Currency"),
        t("Fiscal document channel (entered by you, not verified)"),
        t("Fiscal document number (entered by you, not verified)"),
        t("Authority mark (entered by you, not verified)"),
      ],
      data.salesRows.map((r) => [
        r.issueDate, r.documentNumber, r.kind, r.customerName, r.customerTaxId,
        ...columns.flatMap(({ key }) => [r.vatBreakdown[key]?.net ?? 0, r.vatBreakdown[key]?.vat ?? 0]),
        r.netAmount, r.vatAmount, r.grossAmount, r.currency,
        joined(r.fiscalDocuments.map((d) => FISCAL_DOCUMENT_CHANNEL.label(d.channel))),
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
      [t("Currency"), t("Section"), t("Tax"), t("Net"), t("VAT")],
      data.taxSummary.flatMap((s) => [
        ...s.sales.map((column) => [s.currency, t("Sales (output)"), taxColumnName(column), column.net, column.vat]),
        [s.currency, t("Sales total"), "", s.salesTotals.net, s.salesTotals.vat],
        [s.currency, t("Purchases (input)"), "", s.purchases.net, s.purchases.vat],
        [s.currency, t("VAT balance"), "", roundMoney(s.salesTotals.net - s.purchases.net, s.currency), roundMoney(s.salesTotals.vat - s.purchases.vat, s.currency)],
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
