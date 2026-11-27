// @vitest-environment node
// The invoice PDF embeds Noto Sans, so a customer and lines named in Latin,
// Greek and Cyrillic come out as those letters, never as missing-glyph boxes
// or a substituted built-in font.
import { Font } from "@react-pdf/renderer";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";

import { renderInvoicePdf } from "@/components/invoicing/VercelLightInvoicePdf";
import type { InvoiceRecord } from "@/lib/invoices-storage";
import { pdfText } from "@/test/pdf-text";

// The window loads the bundled fonts from the app's own pages; here the same files come from disk.
for (const source of Font.getRegisteredFonts()["Noto Sans"].sources) {
  source.src = join(__dirname, "../../../public/fonts", basename(source.src));
}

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
});

const LABELS = {
  invoiceNumber: "Document No.",
  issueDate: "Issue date",
  dueDate: "Due date",
  issuer: "Issuer",
  customer: "Customer",
  contactName: "Contact",
  taxId: "VAT / Tax ID",
  taxOffice: "Tax office",
  gemi: "Registry",
  profession: "Profession",
  address: "Address",
  description: "Description",
  quantity: "Qty",
  unit: "Unit",
  unitPrice: "Unit price",
  discount: "Discount",
  vatRate: "VAT",
  net: "Net",
  vat: "VAT amount",
  gross: "Total",
  subtotal: "Net subtotal",
  totalVat: "VAT total",
  grandTotal: "Amount due",
  paymentMethod: "Payment method",
  notes: "Notes",
  sourceMetadata: "Source details",
  currency: "Currency",
  paymentMethods: { cash: "Cash", card: "Card", transfer: "Bank transfer", other: "Other" },
};

const invoice = (language: "el" | "en") =>
  ({
    id: "INV-AAAABBBB",
    publicId: "INV-AAAABBBB",
    documentNumber: "INV-00001",
    sourceType: "customer_sale",
    sourcePublicId: "SAL-AAAABBBB",
    documentKind: "invoice",
    template: "vercel_light",
    language,
    issueDate: "2026-11-25",
    currency: "GBP",
    paymentMethod: "transfer",
    issuerSnapshot: { name: "Example Workshop Ltd" },
    customerSnapshot: { name: "Иван Петров", address: "Οδός Ερμού 1" },
    lineItems: [line("SLI-1", "Widget repair", 10), line("SLI-2", "Συντήρηση λέβητα", 20), line("SLI-3", "Ремонт двигателя", 30)],
    totals: { netAmount: 60, vatAmount: 0, discountAmount: 0, grossAmount: 60, payableAmount: 60, currency: "GBP" },
    labels: { ...LABELS, title: language === "el" ? "Σημείωμα χρέωσης" : "Statement of charges" },
    createdAt: 1_764_028_800_000,
  }) as unknown as InvoiceRecord;

describe("the invoice PDF", () => {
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
      labels: { ...LABELS, title: "Σημείωμα χρέωσης" },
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

  it("would show a name in a script its font lacks as missing glyphs", async () => {
    const lacking = { ...invoice("en"), customerSnapshot: { name: "漢字" } } as InvoiceRecord;
    const { text, missing } = pdfText(Buffer.from(await (await renderInvoicePdf(lacking)).arrayBuffer()));

    expect(missing).toBe(2);
    expect(text).not.toContain("漢字");
  });
});
