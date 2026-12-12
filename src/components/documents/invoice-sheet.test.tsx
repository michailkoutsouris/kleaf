import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { invoiceDocument } from "@/features/invoicing/invoice-document";
import type { InvoiceRecord } from "@/features/invoicing/invoices-storage";
import { documentWording } from "@/shared/document-wording";

// The labels the service snapshots on a Greek invoice as it is issued.
const GREEK = documentWording("el");

const GREEK_INVOICE: InvoiceRecord = {
  id: "INV-AAAABBBB",
  publicId: "INV-AAAABBBB",
  sourceType: "customer_sale",
  sourceId: "SAL-AAAABBBB",
  sourceSaleId: "SAL-AAAABBBB",
  documentKind: "invoice",
  language: "el",
  issueDate: "2026-04-29",
  currency: "EUR",
  paymentMethod: "transfer",
  issuerSnapshot: {
    name: "Kleaf SA",
    taxId: "EL123456789",
    taxOffice: "Α Αθηνών",
    profession: "Εμπόριο",
    address: "Σταδίου 1",
    city: "Αθήνα",
    postalCode: "10562",
  },
  customerSnapshot: {
    name: "Acme SA",
    contactName: "Alice Doe",
    customerType: "business",
    taxId: "EL987654321",
    taxOffice: "ΦΑΕ Αθηνών",
    address: "Ερμού 2",
    city: "Αθήνα",
    postalCode: "10563",
  },
  lineItems: [
    {
      id: "SLI-AAAABBBB",
      description: "Συντήρηση",
      quantity: 1,
      unit: "τεμ.",
      unitPrice: 124,
      discountAmount: 0,
      vatRate: 24,
      netAmount: 100,
      vatAmount: 24,
      grossAmount: 124,
      taxGroupId: "vat-24",
      taxes: [{ code: "vat-24", label: { el: "ΦΠΑ 24%", en: "VAT 24%" }, rate: 24, kind: "standard", note: { el: "", en: "" }, applyOnTop: false, amount: 24 }],
    },
  ],
  totals: {
    netAmount: 100,
    vatAmount: 24,
    discountAmount: 0,
    grossAmount: 124,
    payableAmount: 124,
    currency: "EUR",
  },
  labels: { title: "Τιμολόγιο Πώλησης", registryNumber: "Αριθμός ΓΕΜΗ", ...GREEK.labels, paymentMethods: GREEK.paymentMethods },
  sourceMetadata: [{ label: "Αρ. πώλησης", value: "SAL-AAAABBBB" }],
  // A draft's numbering, as the service sends it: the sheet titles it by its id.
  series: null,
  sequenceNumber: null,
  documentNumber: null,
  cancelledAt: null,
  deliveryDetails: null,
  relatedInvoiceId: null,
  dueDate: null,
  notes: null,
  notice: null,
  createdAt: 1777459200000,
  updatedAt: 1777459200000,
  version: 1,
  deletedAt: null,
};

// The invoice as the window shows and prints it: the one document sheet drawn from invoiceDocument.
describe("an invoice's sheet", () => {
  it("prints each line's tax label and rate in the document's language, and an exempt code's note", () => {
    const exempt = {
      code: "exempt-intra-eu",
      label: { el: "Ενδοκοινοτική παράδοση", en: "Intra-Community supply" },
      rate: 0,
      kind: "exempt" as const,
      note: { el: "Ενδοκοινοτική παράδοση: απαλλαγή ΦΠΑ, άρθρο 138 Οδηγίας 2006/112/ΕΚ", en: "Intra-Community supply: VAT exempt" },
      applyOnTop: false,
      amount: 0,
    };
    const vat13 = { code: "vat-13", label: { el: "ΦΠΑ 13%", en: "VAT 13%" }, rate: 13, kind: "reduced" as const, note: { el: "", en: "" }, applyOnTop: false, amount: 13 };
    render(
      <DocumentSheet document={invoiceDocument({
          ...GREEK_INVOICE,
          lineItems: [
            { ...GREEK_INVOICE.lineItems[0], id: "SLI-1", vatRate: 13, vatAmount: 13, grossAmount: 113, taxGroupId: "vat-13", taxes: [vat13] },
            { ...GREEK_INVOICE.lineItems[0], id: "SLI-2", description: "Εξαγωγή", vatRate: 0, vatAmount: 0, grossAmount: 100, taxGroupId: "exempt-intra-eu", taxes: [exempt] },
          ],
        }, null, "el-GR")} />,
    );

    expect(screen.getByText("ΦΠΑ 13%")).toBeInTheDocument();
    expect(screen.getByText("Ενδοκοινοτική παράδοση 0%")).toBeInTheDocument();
    expect(screen.getByText("Ενδοκοινοτική παράδοση: απαλλαγή ΦΠΑ, άρθρο 138 Οδηγίας 2006/112/ΕΚ")).toBeInTheDocument();
  });

  it("renders saved Greek invoice labels independent of app UI language", () => {
    render(<DocumentSheet document={invoiceDocument(GREEK_INVOICE, null, "el-GR")} />);

    expect(
      screen.getByText("Τιμολόγιο Πώλησης INV-AAAABBBB"),
    ).toBeInTheDocument();
    expect(screen.getAllByText(GREEK.labels.taxId)).toHaveLength(2);
    expect(screen.getByText(GREEK.labels.grandTotal)).toBeInTheDocument();
    expect(screen.getByText(GREEK.paymentMethods.transfer)).toBeInTheDocument();
  });

  it("prints a German document's template wording in German, with no Greek or English left in it (SPE-9)", () => {
    render(
      <DocumentSheet document={invoiceDocument({ ...GREEK_INVOICE, language: "de", cancelledAt: Date.UTC(2026, 4, 1) }, null, "el-GR")} />,
    );

    expect(screen.getByText("STORNIERT")).toBeInTheDocument();
    expect(screen.queryByText("ΑΚΥΡΩΜΕΝΟ")).not.toBeInTheDocument();
    expect(screen.queryByText("CANCELLED")).not.toBeInTheDocument();
    // Greek and English have number words for the total; German shows no line of Greek ones.
    expect(screen.queryByText(/ολογράφως/)).not.toBeInTheDocument();
  });
});
