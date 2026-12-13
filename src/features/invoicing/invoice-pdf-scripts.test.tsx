// @vitest-environment node
// The invoice PDF embeds Noto Sans, so a customer and lines named in Latin,
// Greek and Cyrillic come out as those letters, never as missing-glyph boxes
// or a substituted built-in font.
import { describe, expect, it } from "vitest";

import "@/test/pdf-fonts";
import { renderDocumentPdf } from "@/components/documents/DocumentPdf";
import { invoiceDocument } from "./invoice-document";
import type { InvoiceRecord } from "./invoices-storage";
import { pdfText } from "@/test/pdf-text";
import { documentWording } from "@/shared/document-wording";

const renderInvoicePdf = (invoice: InvoiceRecord) => renderDocumentPdf(invoiceDocument(invoice, null, "el-GR"));

const line = (id: string, description: string, grossAmount: number) => ({
  id,
  description,
  quantity: 1,
  unit: "pcs",
  unitPrice: grossAmount,
  discountAmount: 0,
  vatRate: 0,
  netAmount: grossAmount,
  vatAmount: 0,
  grossAmount,
  taxGroupId: null,
  taxes: [],
});

// The labels the service snapshots on an English document as it is issued.
const { labels: LABELS, paymentMethods } = documentWording("en");

const invoice = (language: "el" | "en") =>
  ({
    id: "INV-AAAABBBB",
    publicId: "INV-AAAABBBB",
    documentNumber: "INV-00001",
    sourceType: "customer_sale",
    sourceId: "SAL-AAAABBBB",
    documentKind: "invoice",
    language,
    issueDate: "2026-11-25",
    currency: "GBP",
    paymentMethod: "transfer",
    issuerSnapshot: { name: "Example Workshop Ltd" },
    customerSnapshot: { name: "Иван Петров", address: "Οδός Ερμού 1" },
    lineItems: [line("SLI-1", "Widget repair", 10), line("SLI-2", "Συντήρηση λέβητα", 20), line("SLI-3", "Ремонт двигателя", 30)],
    totals: { netAmount: 60, vatAmount: 0, discountAmount: 0, grossAmount: 60, payableAmount: 60, currency: "GBP" },
    labels: { ...LABELS, paymentMethods, title: language === "el" ? "Σημείωμα χρέωσης" : "Statement of charges" },
    createdAt: 1_764_028_800_000,
  }) as unknown as InvoiceRecord;

// Rendering with embedded fonts takes ~0.2 s alone but has passed 5 s when the full suite shares the CPU.
describe("the invoice PDF", { timeout: 20_000 }, () => {
  it.each(["el", "en"] as const)("draws Latin, Greek and Cyrillic names in its embedded font (%s)", async (language) => {
    const pdf = Buffer.from(await (await renderInvoicePdf(invoice(language))).arrayBuffer());
    const { text, missing } = pdfText(pdf);

    expect(missing).toBe(0);
    for (const name of ["Иван Петров", "Οδός Ερμού 1", "Widget repair", "Συντήρηση λέβητα", "Ремонт двигателя"]) {
      expect(text).toContain(name);
    }
  });

  it("prints the issuer details the document was issued with and the title it carries", async () => {
    const issued = {
      ...invoice("el"),
      documentNumber: "INV-00001",
      issuerSnapshot: { name: "Κήπος ΑΕ", taxId: "094014201", address: "Ερμού 1", city: "Αθήνα", postalCode: "10563" },
      labels: { ...LABELS, paymentMethods, title: "Σημείωμα χρέωσης" },
    } as InvoiceRecord;
    const { text } = pdfText(Buffer.from(await (await renderInvoicePdf(issued)).arrayBuffer()));

    for (const detail of ["Σημείωμα χρέωσης INV-00001", "Κήπος ΑΕ", "094014201", "Ερμού 1", "Αθήνα"]) expect(text).toContain(detail);
  });

  it("prints each line's tax label and rate, and a reverse-charge code's note", async () => {
    const reverseCharge = {
      code: "reverse-charge", label: { en: "Reverse charge" }, rate: 0, kind: "reverse-charge", applyOnTop: false, amount: 0,
      note: { en: "Reverse charge: customer to account for the VAT to HMRC" },
    };
    const vat20 = { code: "vat-20", label: { en: "VAT 20%" }, rate: 20, kind: "standard", note: { en: "" }, applyOnTop: false, amount: 2 };
    const taxed = {
      ...invoice("en"),
      lineItems: [{ ...line("SLI-1", "Widget repair", 12), taxes: [vat20] }, { ...line("SLI-2", "Consulting", 20), taxes: [reverseCharge] }],
    } as InvoiceRecord;
    const { text } = pdfText(Buffer.from(await (await renderInvoicePdf(taxed)).arrayBuffer()));

    for (const printed of ["VAT 20%", "Reverse charge 0%", "Reverse charge: customer to account for the VAT to HMRC"]) expect(text).toContain(printed);
  });

  it("keeps ToUnicode letters intact on a later PDF after a Greek PDF embeds compound glyphs", async () => {
    const greek = documentWording("el");
    const first = {
      ...invoice("el"),
      documentKind: "receipt",
      documentNumber: "RCT-00001",
      sourceId: "SAL-YOXVL-GP4",
      currency: "EUR",
      issuerSnapshot: { name: "Kleaf Workshop", taxId: "094014201" },
      customerSnapshot: { name: "Мария Иванова" },
      lineItems: [line("SLI-1", "Επισκευή λέβητα", 50)],
      totals: { netAmount: 50, vatAmount: 0, discountAmount: 0, grossAmount: 50, payableAmount: 50, currency: "EUR" },
      labels: { ...greek.labels, paymentMethods: greek.paymentMethods, title: "Σημείωμα πώλησης" },
    } as InvoiceRecord;
    const second = {
      ...first,
      documentKind: "delivery_note",
      documentNumber: "DLN-00001",
      labels: { ...greek.labels, paymentMethods: greek.paymentMethods, title: "Λίστα συσκευασίας" },
    } as InvoiceRecord;

    await renderInvoicePdf(first);
    const { text, missing } = pdfText(Buffer.from(await (await renderInvoicePdf(second)).arrayBuffer()));
    expect(missing).toBe(0);
    expect(text).toContain("Λίστα συσκευασίας DLN-00001");
  });

  it("would show a name in a script its font lacks as missing glyphs", async () => {
    const lacking = { ...invoice("en"), customerSnapshot: { name: "漢字" } } as InvoiceRecord;
    const { text, missing } = pdfText(Buffer.from(await (await renderInvoicePdf(lacking)).arrayBuffer()));

    expect(missing).toBe(2);
    expect(text).not.toContain("漢字");
  });
});
