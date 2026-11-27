// @vitest-environment node
// The app's own business documents never print a tax authority's mark, its QR
// code or a fiscal document-type code (spec story 74). A sale whose tax
// document was issued elsewhere and recorded here still gets a plain business
// document: neither the PDF the Invoicing page saves nor the print sheet
// carries the recorded number or mark, even for an invoice that still holds
// web-era transmission fields or the kind's type code.
import { Font } from "@react-pdf/renderer";
import { basename, join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { renderDocumentPdf } from "@/components/invoicing/VercelLightInvoicePdf";
import type { FiscalDocumentRecord } from "@/lib/fiscal-documents-storage";
import type { InvoiceRecord } from "@/lib/invoices-storage";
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

const invoice = (language: "el" | "en") =>
  ({
    id: "INV-AAAA1111",
    publicId: "INV-AAAA1111",
    documentNumber: "ALP-00001",
    sourceType: "customer_sale",
    sourcePublicId: recorded.saleId,
    sourceSalePublicId: recorded.saleId,
    documentKind: "retail_receipt",
    mydataDocType: "11.1",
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

const NEVER_PRINTED = [recorded.authorityMark, recorded.documentNumber, "MARK", "myDATA", "ΑΑΔΕ", "AADE", "11.1"];

describe.each(["el", "en"] as const)("a business document for a sale with a recorded fiscal document (%s)", (language) => {
  it("saves a PDF with no authority mark, no tax-authority QR code and no fiscal document-type code", async () => {
    const pdf = Buffer.from(await (await renderDocumentPdf(invoice(language), null)).arrayBuffer());
    const { text } = pdfText(pdf);

    expect(text).toContain("Espresso");
    expect(text).toContain("ALP-00001");
    for (const value of NEVER_PRINTED) expect(text).not.toContain(value);
    expect(pdf.toString("latin1")).not.toMatch(/\/Subtype\s*\/Image/);
  });

  it("prints the same document: the print sheet has no authority mark, QR code or type code either", () => {
    const sheet = renderToStaticMarkup(<InvoicePreview invoice={invoice(language)} paymentSettings={null} />);

    expect(sheet).toContain("Espresso");
    expect(sheet).toContain("ALP-00001");
    for (const value of NEVER_PRINTED) expect(sheet).not.toContain(value);
    expect(sheet).not.toContain("<svg");
  });
});
