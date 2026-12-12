// The accountant export's CSV files, written by the window from the rows the
// local service returns (accountant.getExport).
import Papa from "papaparse";
import { beforeEach, describe, expect, it } from "vitest";

import { accountantCsvFiles } from "./accountant-export";
import type { AccountantExport } from "./accountant-storage";
import { setLanguage } from "@/lib/i18n";

const PERIOD = { from: "2026-06-01", to: "2026-06-30" };
const ENTERED = "(entered by you, not verified)";

const data: AccountantExport = {
  salesRows: [
    {
      issueDate: "2026-06-03",
      documentNumber: "INV-00001",
      kind: "invoice",
      customerName: "Acme LLC",
      customerTaxId: "094014298",
      vatBreakdown: { "24": { net: 200, vat: 48 } },
      netAmount: 200,
      vatAmount: 48,
      grossAmount: 248,
      currency: "EUR",
      fiscalDocuments: [{ channel: "provider", documentNumber: "ΤΔΑ-0101", authorityMark: "400001234567890" }],
    },
    {
      issueDate: "2026-06-04",
      documentNumber: "CRN-00001",
      kind: "credit_note",
      customerName: "=HYPERLINK(\"http://example.invalid\")",
      customerTaxId: "",
      vatBreakdown: { "20": { net: -50, vat: -10 } },
      netAmount: -50,
      vatAmount: -10,
      grossAmount: -60,
      currency: "USD",
      fiscalDocuments: [],
    },
  ],
  expenseRows: [
    {
      orderDate: "2026-06-08",
      reference: "POR-00001",
      supplierName: "Προμηθευτής ΕΠΕ",
      supplierTaxId: "987654321",
      subtotal: 40,
      taxAmount: 8,
      shippingCost: 0,
      discountAmount: 0,
      totalAmount: 48,
      currency: "EUR",
      paymentStatus: "paid",
      status: "received",
    },
  ],
  taxSummary: [
    {
      currency: "EUR",
      sales: [{ key: "24", label: null, rate: 24, kind: null, net: 200, vat: 48 }],
      salesTotals: { net: 200, vat: 48, gross: 248 },
      purchases: { net: 40, vat: 8, total: 48, count: 1 },
    },
    {
      currency: "USD",
      sales: [{ key: "20", label: null, rate: 20, kind: null, net: -50, vat: -10 }],
      salesTotals: { net: -50, vat: -10, gross: -60 },
      purchases: { net: 0, vat: 0, total: 0, count: 0 },
    },
  ],
  shifts: [
    { id: "WSH-0001", personnelId: "PER-0001", personName: "Nikos Mastoras", date: "2026-06-02", startTime: "09:00", endTime: "17:00", breakMinutes: 30, hours: 7.5, notes: null, createdAt: 0, updatedAt: 0, version: 1 },
  ],
  hoursRows: [{ personName: "Nikos Mastoras", shifts: 1, hours: 7.5 }],
};

const comma = { separator: "," as const, decimal: "." as const };
const read = (content: string, separator = ",") =>
  Papa.parse<string[]>(content.replace(/^\ufeff/, ""), { delimiter: separator, skipEmptyLines: true }).data;
const file = (name: string, format = comma, input = data) => {
  const found = accountantCsvFiles(input, PERIOD, format).find((f) => f.filename === `${name}-2026-06-01_2026-06-30.csv`);
  if (!found) throw new Error(`no ${name} file`);
  return read(found.content, format.separator);
};

describe("the accountant export's CSV files", () => {
  beforeEach(() => setLanguage("en"));

  it("are the sales journal, the expenses journal, the tax summary and the staff hours", () => {
    expect(accountantCsvFiles(data, PERIOD, comma).map((f) => f.filename)).toEqual([
      "sales-2026-06-01_2026-06-30.csv",
      "expenses-2026-06-01_2026-06-30.csv",
      "tax-summary-2026-06-01_2026-06-30.csv",
      "hours-2026-06-01_2026-06-30.csv",
    ]);
    expect(accountantCsvFiles({ ...data, shifts: [], hoursRows: [] }, PERIOD, comma).map((f) => f.filename)).not.toContain(
      "hours-2026-06-01_2026-06-30.csv",
    );
  });

  it("list each recorded fiscal document's channel, number and authority mark under headings saying the owner entered them, unverified", () => {
    const [header, invoice, credit] = file("sales");

    expect(header).toEqual([
      "Date", "Document", "Kind", "Customer", "Tax ID", "Net 24%", "VAT 24%", "Net 20%", "VAT 20%",
      "Net total", "VAT total", "Gross total", "Currency",
      `Fiscal document channel ${ENTERED}`, `Fiscal document number ${ENTERED}`, `Authority mark ${ENTERED}`,
    ]);
    expect(invoice).toEqual([
      "2026-06-03", "INV-00001", "invoice", "Acme LLC", "094014298", "200", "48", "0", "0", "200", "48", "248", "EUR",
      "Provider", "ΤΔΑ-0101", "400001234567890",
    ]);
    // A credit note's amounts stay negative numbers; a customer name that looks like a formula is neutralised.
    expect(credit.slice(3, 13)).toEqual(["'=HYPERLINK(\"http://example.invalid\")", "", "0", "0", "-50", "-10", "-50", "-10", "-60", "USD"]);
    expect(credit.slice(13)).toEqual(["", "", ""]);
  });

  it("carry no column derived from the app's own tax-authority transmission", () => {
    const headers = accountantCsvFiles(data, PERIOD, comma).map((f) => read(f.content)[0].join("|"));

    for (const header of headers) {
      expect(header).not.toMatch(/mydata|document type/i);
      // No bare MARK or tax-ID column; the recorded mark is the owner's "Authority mark".
      expect(header).not.toMatch(/\bMARK\b|ΑΦΜ/);
    }
  });

  it("total the tax summary per currency, never across two", () => {
    expect(file("tax-summary")).toEqual([
      ["Currency", "Section", "Tax", "Net", "VAT"],
      ["EUR", "Sales (output)", "24%", "200", "48"],
      ["EUR", "Sales total", "", "200", "48"],
      ["EUR", "Purchases (input)", "", "40", "8"],
      ["EUR", "VAT balance", "", "160", "40"],
      ["USD", "Sales (output)", "20%", "-50", "-10"],
      ["USD", "Sales total", "", "-50", "-10"],
      ["USD", "Purchases (input)", "", "0", "0"],
      ["USD", "VAT balance", "", "-50", "-10"],
    ]);
    expect(file("expenses")[0]).toContain("Currency");
    expect(file("expenses")[1]).toEqual(["2026-06-08", "POR-00001", "Προμηθευτής ΕΠΕ", "987654321", "40", "8", "0", "0", "48", "EUR", "paid", "received"]);
  });

  it("keep each tax code apart: compound taxes in their own columns, exempt and reverse-charge sales told from zero-rated ones (SPE-15)", () => {
    const column = (key: string, label: string, rate: number, kind: "standard" | "zero" | "exempt" | "reverse-charge") =>
      ({ key, label: { en: label }, rate, kind });
    const columns = [column("gst@5", "GST", 5, "standard"), column("pst@7", "PST", 7, "standard"), column("ex@0", "Exempt", 0, "exempt"), column("rc@0", "Reverse charge", 0, "reverse-charge"), column("z@0", "Zero", 0, "zero")];
    const row = (documentNumber: string, vatBreakdown: Record<string, { net: number; vat: number }>) =>
      ({ ...data.salesRows[0], documentNumber, vatBreakdown, fiscalDocuments: [] });
    const input: AccountantExport = {
      ...data,
      salesRows: [
        row("INV-1", { "gst@5": { net: 100, vat: 5 }, "pst@7": { net: 100, vat: 7 } }),
        row("INV-2", { "ex@0": { net: 100, vat: 0 } }),
        row("INV-3", { "rc@0": { net: 100, vat: 0 } }),
        row("INV-4", { "z@0": { net: 100, vat: 0 } }),
      ],
      taxSummary: [{ ...data.taxSummary[0], sales: columns.map((c) => ({ ...c, net: 100, vat: c.rate })) }],
    };

    expect(file("sales", comma, input)[0].slice(5, 15)).toEqual([
      "Net PST 7%", "VAT PST 7%", "Net GST 5%", "VAT GST 5%", "Net Exempt", "VAT Exempt",
      "Net Reverse charge", "VAT Reverse charge", "Net Zero (Zero-rated)", "VAT Zero (Zero-rated)",
    ]);
    expect(file("tax-summary", comma, input).slice(1, 6).map((r) => r.slice(2, 3))).toEqual([
      ["GST 5%"], ["PST 7%"], ["Exempt"], ["Reverse charge"], ["Zero (Zero-rated)"],
    ]);
  });

  it("name the staff member on each shift of the hours file", () => {
    expect(file("hours")).toEqual([
      ["Date", "Staff member", "Start", "End", "Break (min)", "Hours", "Notes"],
      ["2026-06-02", "Nikos Mastoras", "09:00", "17:00", "30", "7.5", ""],
    ]);
  });

  it("write amounts with the chosen separator and decimal mark", () => {
    const format = { separator: ";" as const, decimal: "," as const };
    const sales = accountantCsvFiles({ ...data, salesRows: [{ ...data.salesRows[0], netAmount: 1234.56 }] }, PERIOD, format)[0];

    expect(sales.content.split("\r\n")[1]).toBe(
      "2026-06-03;INV-00001;invoice;Acme LLC;094014298;200;48;1234,56;48;248;EUR;Provider;ΤΔΑ-0101;400001234567890",
    );
  });
});
