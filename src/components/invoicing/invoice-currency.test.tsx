// A business document shows its amounts in its own currency, the business
// currency it was issued in: on screen and in the saved PDF, never in euros.
import { render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderDocumentPdf } from "@/components/documents/DocumentPdf";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { invoiceDocument } from "@/lib/invoice-document";
import type { InvoiceRecord } from "@/lib/invoices-storage";

// The PDF's own primitives as plain elements, so the document the PDF is drawn
// from can be read as text.
const drawn = vi.hoisted(() => ({ document: null as ReactElement | null }));
vi.mock("@react-pdf/renderer", () => {
  const block = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Document: block,
    Page: block,
    View: block,
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    Image: () => null,
    Font: { register: () => undefined },
    StyleSheet: { create: <T,>(styles: T) => styles },
    pdf: (document: ReactElement) => {
      drawn.document = document;
      return { toBlob: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) };
    },
  };
});

const POUNDS_INVOICE = {
  id: "INV-AAAABBBB",
  publicId: "INV-AAAABBBB",
  sourceType: "customer_sale",
  documentKind: "invoice",
  language: "en",
  issueDate: "2026-11-25",
  currency: "GBP",
  paymentMethod: "transfer",
  issuerSnapshot: { name: "Example Workshop Ltd" },
  customerSnapshot: { name: "Example Customer Ltd" },
  lineItems: [
    {
      id: "SLI-AAAABBBB",
      description: "Service",
      quantity: 1,
      unitPrice: 1240.5,
      discountAmount: 0,
      vatRate: 20,
      netAmount: 1033.75,
      vatAmount: 206.75,
      grossAmount: 1240.5,
    },
  ],
  totals: { netAmount: 1033.75, vatAmount: 206.75, discountAmount: 0, grossAmount: 1240.5, payableAmount: 1240.5, currency: "GBP" },
  labels: {
    title: "Invoice",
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
  },
  sourceMetadata: [],
  createdAt: 1_764_028_800_000,
} as unknown as InvoiceRecord;

describe("a business document in pounds sterling", () => {
  it("shows every amount in pounds on screen", () => {
    const { container } = render(<DocumentSheet document={invoiceDocument(POUNDS_INVOICE)} />);

    expect(container.textContent).toContain("£1,240.50");
    expect(container.textContent).not.toMatch(/€|EUR|euro/i);
  });

  it("writes every amount, and the total in words, in pounds into the PDF", async () => {
    await renderDocumentPdf(invoiceDocument(POUNDS_INVOICE));
    const { container } = render(drawn.document!);

    expect(container.textContent).toContain("£1,240.50");
    expect(container.textContent).toContain("one thousand two hundred forty British pounds and fifty cents");
    expect(container.textContent).not.toMatch(/€|EUR|euro/i);
  });
});
