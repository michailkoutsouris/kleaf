// @vitest-environment node
// The validity notice a business document was issued with (spec stories
// 70-72) prints on its PDF, on screen and on the print sheet: a non-fiscal
// document's notice in every language it has (the Greek preset's is
// bilingual), the neutral notice in the document's language, else English, and
// nothing on an ordinary document.
import { Font } from "@react-pdf/renderer";
import { basename, join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { renderDocumentPdf } from "@/components/invoicing/VercelLightInvoicePdf";
import { QuoteDocumentActions } from "@/components/quotes/QuoteDocumentActions";
import { renderQuotePdf } from "@/components/quotes/QuotePdf";
import type { InvoiceRecord } from "@/lib/invoices-storage";
import { quoteDocument } from "@/lib/quote-document";
import type { QuoteRecord } from "@/lib/quotes-storage";
import type { DocumentNotice } from "@/shared/business-documents";
import { pdfText } from "@/test/pdf-text";

for (const source of Font.getRegisteredFonts()["Noto Sans"].sources) {
  source.src = join(__dirname, "../../../public/fonts", basename(source.src));
}

const GREEK: DocumentNotice = { nonFiscal: true, text: { el: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ", en: "NOT A TAX DOCUMENT" } };
const BILINGUAL = "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ / NOT A TAX DOCUMENT";
const NEUTRAL: DocumentNotice = { nonFiscal: false, text: { en: "This document has not been registered with or checked by any tax authority." } };

const LABELS = {
  invoiceNumber: "Document No.", issueDate: "Issue date", dueDate: "Due date", issuer: "Issuer", customer: "Customer",
  contactName: "Contact", taxId: "VAT / Tax ID", taxOffice: "Tax office", gemi: "Registry", profession: "Profession",
  address: "Address", description: "Description", quantity: "Qty", unit: "Unit", unitPrice: "Unit price",
  discount: "Discount", vatRate: "VAT", net: "Net", vat: "VAT amount", gross: "Total", subtotal: "Net subtotal",
  totalVat: "VAT total", grandTotal: "Amount due", paymentMethod: "Payment method", notes: "Notes",
  sourceMetadata: "Source details", currency: "Currency",
  paymentMethods: { cash: "Cash", card: "Card", transfer: "Bank transfer", other: "Other" },
};

const invoice = (notice: DocumentNotice, language: "el" | "en" = "el") =>
  ({
    id: "INV-AAAA1111",
    publicId: "INV-AAAA1111",
    documentNumber: "INV-00001",
    sourceType: "customer_sale",
    sourcePublicId: "SAL-AAAA1111",
    documentKind: "invoice",
    template: "vercel_light",
    language,
    issueDate: "2026-03-05",
    currency: "EUR",
    paymentMethod: "cash",
    issuerSnapshot: { name: "Κήπος ΑΕ", taxId: "094014201" },
    customerSnapshot: { name: "Acme" },
    lineItems: [{ id: "SLI-1", description: "Consulting", quantity: 1, unit: "pcs", unitPrice: 124, discountAmount: 0, vatRate: 24, netAmount: 100, vatAmount: 24, grossAmount: 124 }],
    totals: { netAmount: 100, vatAmount: 24, discountAmount: 0, grossAmount: 124, payableAmount: 124, currency: "EUR" },
    labels: { ...LABELS, title: language === "el" ? "Σημείωμα χρέωσης" : "Statement of charges" },
    notice,
    createdAt: 1_764_028_800_000,
  }) as unknown as InvoiceRecord;

const quote = (notice: DocumentNotice) =>
  ({
    id: "QUO-AAAA1111",
    documentNumber: "QUO-00001",
    customerName: "Acme",
    status: "draft",
    issueDate: "2026-03-05",
    currency: "EUR",
    subtotal: 100,
    vatAmount: 24,
    discountAmount: 0,
    total: 124,
    notice,
    items: [{ id: "QUI-1", name: "Consulting", quantity: 1, unitPrice: 100, discountAmount: 0, vatRate: 24, lineTotal: 124 }],
  }) as unknown as QuoteRecord;

const invoicePdf = async (doc: InvoiceRecord) => pdfText(Buffer.from(await (await renderDocumentPdf(doc, null)).arrayBuffer()));
const quotePdf = async (doc: QuoteRecord) => pdfText(Buffer.from(await (await renderQuotePdf(quoteDocument(doc))).arrayBuffer()));
const pages = (pdf: Blob) => pdf.arrayBuffer().then((bytes) => Buffer.from(bytes).toString("latin1").match(/\/Type \/Page\b/g)?.length);

describe("a Greek-preset document", () => {
  it.each(["el", "en"] as const)("prints the bilingual notice on the invoice PDF and its print sheet (%s)", async (language) => {
    expect((await invoicePdf(invoice(GREEK, language))).text).toContain(BILINGUAL);
    expect(renderToStaticMarkup(<InvoicePreview invoice={invoice(GREEK, language)} />)).toContain(BILINGUAL);
  });

  it("tops every page of the invoice PDF with the notice and adds no page", async () => {
    const pdf = await renderDocumentPdf(invoice(GREEK), null);
    const count = await pages(pdf);

    expect(count).toBe(await pages(await renderDocumentPdf(invoice(null), null)));
    expect(pdfText(Buffer.from(await pdf.arrayBuffer())).text.split(BILINGUAL)).toHaveLength(count! + 1);
  });

  it("prints the bilingual notice on the quote's PDF", async () => {
    expect((await quotePdf(quote(GREEK))).text).toContain(BILINGUAL);
  });
});

describe("an ordinary document", () => {
  it("prints no notice", async () => {
    const pdf = (await invoicePdf(invoice(null))).text;
    expect(pdf).not.toContain("NOT A TAX DOCUMENT");
    expect(pdf).not.toContain("tax authority");
    expect((await quotePdf(quote(null))).text).not.toContain("tax authority");
  });
});

describe("a document under Other", () => {
  it("prints the neutral notice, in English when the document's language has none", async () => {
    expect((await invoicePdf(invoice(NEUTRAL, "el"))).text).toContain(NEUTRAL!.text.en);
    expect(renderToStaticMarkup(<InvoicePreview invoice={invoice(NEUTRAL, "en")} />)).toContain(NEUTRAL!.text.en);
    expect((await quotePdf(quote(NEUTRAL))).text).toContain(NEUTRAL!.text.en);
  });
});

describe("the quote's print sheet", () => {
  it("carries the notice", () => {
    // DocumentActions renders the sheet only while printing; its children are the sheet.
    const sheet = QuoteDocumentActions({ quote: quote(GREEK) }).props.children;
    expect(renderToStaticMarkup(<>{sheet}</>)).toContain(BILINGUAL);
  });
});
