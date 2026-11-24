import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import type { InvoiceRecord } from "@/lib/invoices-storage";

const GREEK_INVOICE: InvoiceRecord = {
  id: "INV-AAAABBBB",
  publicId: "INV-AAAABBBB",
  sourceType: "customer_sale",
  sourcePublicId: "SAL-AAAABBBB",
  sourceSalePublicId: "SAL-AAAABBBB",
  documentKind: "sales_invoice",
  template: "vercel_light",
  language: "el",
  issueDate: "2026-04-29",
  currency: "EUR",
  paymentMethod: "transfer",
  issuerSnapshot: {
    name: "Korvin SA",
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
  labels: {
    title: "Τιμολόγιο Πώλησης",
    invoiceNumber: "Αρ. παραστατικού",
    issueDate: "Ημερομηνία έκδοσης",
    dueDate: "Ημερομηνία λήξης",
    issuer: "Εκδότης",
    customer: "Πελάτης",
    contactName: "Επαφή",
    taxId: "ΑΦΜ",
    taxOffice: "ΔΟΥ",
    gemi: "ΓΕΜΗ",
    profession: "Επάγγελμα",
    address: "Διεύθυνση",
    description: "Περιγραφή",
    quantity: "Ποσ.",
    unit: "Μον.",
    unitPrice: "Τιμή μον.",
    discount: "Έκπτωση",
    vatRate: "ΦΠΑ",
    net: "Καθαρή αξία",
    vat: "Ποσό ΦΠΑ",
    gross: "Σύνολο",
    subtotal: "Καθαρή αξία",
    totalVat: "Σύνολο ΦΠΑ",
    grandTotal: "Πληρωτέο",
    paymentMethod: "Τρόπος πληρωμής",
    notes: "Σημειώσεις",
    sourceMetadata: "Στοιχεία πηγής",
    currency: "Νόμισμα",
    paymentMethods: {
      cash: "Μετρητά",
      card: "Κάρτα",
      transfer: "Τραπεζική μεταφορά",
      other: "Άλλο",
    },
  },
  sourceMetadata: [{ label: "Αρ. πώλησης", value: "SAL-AAAABBBB" }],
  createdAt: 1777459200000,
};

describe("InvoicePreview", () => {
  it("renders saved Greek invoice labels independent of app UI language", () => {
    render(<InvoicePreview invoice={GREEK_INVOICE} scale="compact" />);

    expect(
      screen.getByText("Τιμολόγιο Πώλησης INV-AAAABBBB"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("ΑΦΜ")).toHaveLength(2);
    expect(screen.getByText("Πληρωτέο")).toBeInTheDocument();
    expect(screen.getByText("Τραπεζική μεταφορά")).toBeInTheDocument();
  });
});
