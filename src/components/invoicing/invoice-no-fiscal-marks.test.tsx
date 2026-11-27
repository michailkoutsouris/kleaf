// @vitest-environment node
// The app's own business documents never print a tax authority's mark, its QR
// code or a fiscal document-type code (spec story 74), under any preset: a
// non-fiscal document with the Greek notice, Other's neutral one or an
// ordinary one. A sale whose tax document was issued elsewhere and recorded
// here still gets a plain business document: neither the PDF the Invoicing
// page saves nor the print sheet carries the recorded number or mark, even for
// a document that still holds web-era transmission fields or the kind's type
// code. Quotes/pro-formas neither.
import { Font } from "@react-pdf/renderer";
import { basename, join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { renderDocumentPdf } from "@/components/invoicing/VercelLightInvoicePdf";
import { QuoteDocumentActions } from "@/components/quotes/QuoteDocumentActions";
import { renderQuotePdf } from "@/components/quotes/QuotePdf";
import type { FiscalDocumentRecord } from "@/lib/fiscal-documents-storage";
import type { InvoiceRecord } from "@/lib/invoices-storage";
import { quoteDocument } from "@/lib/quote-document";
import type { QuoteRecord } from "@/lib/quotes-storage";
import type { DocumentNotice } from "@/shared/business-documents";
import { pdfText } from "@/test/pdf-text";

for (const source of Font.getRegisteredFonts()["Noto Sans"].sources) {
  source.src = join(__dirname, "../../../public/fonts", basename(source.src));
}

// The tax document the owner issued through the tax authority's app and recorded against the sale.
const recorded: FiscalDocumentRecord = {
  id: "FDC-AAAA1111",
  channel: "authority_app",
  documentNumber: "ΑΛΠ-1042",
  authorityMark: "400001234567890",
  saleId: "SAL-AAAA1111",
  invoiceId: null,
  version: 1,
  createdAt: 1_764_028_800_000,
  updatedAt: 1_764_028_800_000,
};

const line = { id: "SLI-1", description: "Espresso", quantity: 2, unit: "pcs", unitPrice: 3, discountAmount: 0, vatRate: 24, netAmount: 4.84, vatAmount: 1.16, grossAmount: 6 };

// The notice each kind of preset gives a document: the Greek one, Other's neutral one, none.
const NOTICES: Array<[string, DocumentNotice]> = [
  ["Greek", { nonFiscal: true, text: { el: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ", en: "NOT A TAX DOCUMENT" } }],
  ["Other", { nonFiscal: false, text: { en: "This document has not been registered with or checked by any tax authority." } }],
  ["self-issued valid", null],
];
const KINDS = [
  ["receipt", "11.1"],
  ["invoice", "1.1"],
  ["credit_note", "11.4"],
  ["delivery_note", "9.3"],
] as const;

const invoice = (language: "el" | "en", [documentKind, mydataDocType]: readonly [string, string] = KINDS[0], notice: DocumentNotice = null) =>
  ({
    id: "INV-AAAA1111",
    publicId: "INV-AAAA1111",
    documentNumber: "ALP-00001",
    sourceType: "customer_sale",
    sourcePublicId: recorded.saleId,
    sourceSalePublicId: recorded.saleId,
    documentKind,
    mydataDocType,
    notice,
    // Web-era transmission fields an old record could still carry.
    mydataStatus: "submitted",
    mydataMark: recorded.authorityMark,
    mydataQrUrl: "https://mydata.aade.gr/timologio/qrcodeviewer?q=abc",
    template: "vercel_light",
    language,
    issueDate: "2026-03-05",
    currency: "GBP",
    paymentMethod: "cash",
    issuerSnapshot: { name: "Example Cafe Ltd", taxId: "094014201" },
    customerSnapshot: { name: "Walk-in customer" },
    lineItems: [line],
    totals: { netAmount: 4.84, vatAmount: 1.16, discountAmount: 0, grossAmount: 6, payableAmount: 6, currency: "GBP" },
    labels: {
      title: language === "el" ? "Απόδειξη Λιανικής" : "Retail Receipt",
      invoiceNumber: "Document No.", issueDate: "Issue date", dueDate: "Due date", issuer: "Issuer", customer: "Customer",
      contactName: "Contact", taxId: "VAT / Tax ID", taxOffice: "Tax office", gemi: "Registry", profession: "Profession",
      address: "Address", description: "Description", quantity: "Qty", unit: "Unit", unitPrice: "Unit price",
      discount: "Discount", vatRate: "VAT", net: "Net", vat: "VAT amount", gross: "Total", subtotal: "Net subtotal",
      totalVat: "VAT total", grandTotal: "Amount due", paymentMethod: "Payment method", notes: "Notes",
      sourceMetadata: "Source details", currency: "Currency",
      paymentMethods: { cash: "Cash", card: "Card", transfer: "Bank transfer", other: "Other" },
    },
    createdAt: 1_764_028_800_000,
  }) as unknown as InvoiceRecord;

const NEVER_PRINTED = [recorded.authorityMark, recorded.documentNumber, "MARK", "myDATA", "ΑΑΔΕ", "AADE"];
// A type code as a number of its own, not part of an amount such as 1.16.
const TYPE_CODES = KINDS.map(([, code]) => new RegExp(`(?<![\\d.])${code.replace(".", "\\.")}(?!\\d)`));

/** No authority mark, recorded number or fiscal type code in a document's text or markup. */
function expectUnmarked(text: string) {
  for (const value of NEVER_PRINTED) expect(text).not.toContain(value);
  for (const code of TYPE_CODES) expect(text).not.toMatch(code);
}

// Runs before any Greek document renders: fontkit caches glyphs process-wide, and a
// glyph first laid out in a Greek document can lose its ToUnicode entry, so pdfText
// would drop letters it reads back. The drawn PDF is unaffected.
// No QR code of any kind, not even a bank's payment QR (spec: no app-issued
// document prints a QR code). The account and the RF reference print as text.
describe("a payable document with the business's bank account set", () => {
  const account = { iban: "DE89 3704 0044 0532 0130 00", beneficiary: "Example Cafe Ltd", bic: null };
  const payable = { ...invoice("en"), currency: "EUR", totals: { ...invoice("en").totals, currency: "EUR" } } as InvoiceRecord;

  it("prints the account and the payment reference as text, and no QR code", async () => {
    const pdf = Buffer.from(await (await renderDocumentPdf(payable, account)).arrayBuffer());
    const sheet = renderToStaticMarkup(<InvoicePreview invoice={payable} paymentSettings={account} />);

    for (const text of [pdfText(pdf).text, sheet]) {
      expect(text).toContain("DE89 3704 0044 0532 0130 00");
      expect(text).toContain("RF");
    }
    expect(pdf.toString("latin1")).not.toMatch(/\/Subtype\s*\/Image/);
    expect(sheet).not.toContain("<svg");
  });
});

describe.each(["el", "en"] as const)("a business document for a sale with a recorded fiscal document (%s)", (language) => {
  it("saves a PDF with no authority mark, no tax-authority QR code and no fiscal document-type code", async () => {
    const pdf = Buffer.from(await (await renderDocumentPdf(invoice(language), null)).arrayBuffer());
    const { text } = pdfText(pdf);

    expect(text).toContain("Espresso");
    expect(text).toContain("ALP-00001");
    expectUnmarked(text);
    expect(pdf.toString("latin1")).not.toMatch(/\/Subtype\s*\/Image/);
  });

  it("prints the same document: the print sheet has no authority mark, QR code or type code either", () => {
    const sheet = renderToStaticMarkup(<InvoicePreview invoice={invoice(language)} paymentSettings={null} />);

    expect(sheet).toContain("Espresso");
    expect(sheet).toContain("ALP-00001");
    expectUnmarked(sheet);
    expect(sheet).not.toContain("<svg");
  });
});

describe.each(NOTICES)("under a %s preset", (_preset, notice) => {
  it.each(KINDS)("a %s's PDF and print sheet carry no authority mark, QR code or fiscal type code", async (...kind) => {
    const doc = invoice("el", kind, notice);
    const pdf = Buffer.from(await (await renderDocumentPdf(doc, null)).arrayBuffer());
    const sheet = renderToStaticMarkup(<InvoicePreview invoice={doc} paymentSettings={null} />);

    expectUnmarked(pdfText(pdf).text);
    expectUnmarked(sheet);
    expect(pdf.toString("latin1")).not.toMatch(/\/Subtype\s*\/Image/);
    expect(sheet).not.toContain("<svg");
  });

  it("a quote/pro-forma's PDF and print sheet carry none either", async () => {
    const quote = {
      id: "QUO-AAAA1111", documentNumber: "QUO-00001", customerName: "Walk-in customer", status: "sent", currency: "GBP",
      subtotal: 4.84, vatAmount: 1.16, discountAmount: 0, total: 6, notice,
      items: [{ id: "QUI-1", name: "Espresso", quantity: 2, unitPrice: 2.42, discountAmount: 0, vatRate: 24, lineTotal: 6 }],
    } as unknown as QuoteRecord;
    const pdf = Buffer.from(await (await renderQuotePdf(quoteDocument(quote))).arrayBuffer());
    const sheet = renderToStaticMarkup(<>{QuoteDocumentActions({ quote }).props.children}</>);

    expect(pdfText(pdf).text).toContain("Espresso");
    expectUnmarked(pdfText(pdf).text);
    expectUnmarked(sheet);
    expect(pdf.toString("latin1")).not.toMatch(/\/Subtype\s*\/Image/);
    expect(sheet).not.toContain("<svg");
  });
});
