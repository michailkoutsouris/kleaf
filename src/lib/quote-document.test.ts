import { afterEach, describe, expect, it } from "vitest";

import { setFormatOverride } from "@/lib/formats";
import { quoteDocument } from "@/lib/quote-document";
import type { QuoteRecord } from "@/lib/quotes-storage";

afterEach(() => setFormatOverride(null));

const QUOTE: QuoteRecord = {
  id: "QUO-AAAA1111",
  customerPublicId: "CUS-AAAA1111",
  customerName: "Acme Ltd",
  customerEmail: "buy@acme.example",
  status: "sent",
  issueDate: "2026-11-25",
  validUntil: "2026-12-24",
  currency: "GBP",
  subtotal: 240,
  vatAmount: 48,
  discountAmount: 10,
  total: 288,
  notes: "Delivery within a week.",
  items: [
    { id: "QUI-AAAA1111", name: "Consulting", quantity: 2, unitPrice: 100, discountAmount: 0, vatRate: 20, lineTotal: 240 },
    { id: "QUI-AAAA2222", name: "Setup", quantity: 1, unitPrice: 50, discountAmount: 10, vatRate: 20, lineTotal: 48, notes: "On site" },
  ],
};

const PROFILE = {
  companyName: "Korvin Workshop",
  taxId: "GB123456789",
  taxOffice: "",
  businessProfession: "Repairs",
  street: "High Street",
  streetNumber: "1",
  postalCode: "SW1A 1AA",
  city: "London",
  region: "",
};

describe("a quote as a document for the customer", () => {
  it("carries the business profile, the customer, the lines, the totals and the validity, in the computer's formats", () => {
    setFormatOverride("en-GB");
    const document = quoteDocument(QUOTE, PROFILE);

    expect(document).toMatchObject({
      title: "Quote QUO-AAAA1111",
      fileName: "Quote QUO-AAAA1111.pdf",
      business: { name: "Korvin Workshop", details: ["High Street 1, SW1A 1AA London", "Repairs", "Tax ID GB123456789"] },
      customer: { name: "Acme Ltd", details: ["buy@acme.example"] },
      facts: [
        ["Issue date", "25/11/2026"],
        ["Valid until", "24/12/2026"],
      ],
      lines: [
        { name: "Consulting", note: "VAT 20%", quantity: "2", unitPrice: "£100.00", total: "£240.00" },
        { name: "Setup", note: "On site · Discount −£10.00 · VAT 20%", quantity: "1", unitPrice: "£50.00", total: "£48.00" },
      ],
      totals: [
        ["Subtotal", "£240.00"],
        ["Discount", "−£10.00"],
        ["VAT", "£48.00"],
      ],
      total: ["Total", "£288.00"],
      notes: "Delivery within a week.",
      to: "buy@acme.example",
      subject: "Quote QUO-AAAA1111 · Korvin Workshop",
    });
    expect(document.body).toBe(
      [
        "Hello Acme Ltd,",
        "",
        "Please find attached our quote QUO-AAAA1111 for £288.00, valid until 24/12/2026.",
        "",
        "Korvin Workshop",
      ].join("\n"),
    );
  });

  it("leaves out what the quote and the business profile don't have", () => {
    setFormatOverride("en-GB");
    const document = quoteDocument(
      { ...QUOTE, customerName: undefined, customerEmail: undefined, validUntil: undefined, discountAmount: 0, notes: undefined },
      { companyName: "", taxId: "" },
    );

    expect(document.business).toBeNull();
    expect(document.customer).toBeNull();
    expect(document.facts).toEqual([["Issue date", "25/11/2026"]]);
    expect(document.totals.map(([label]) => label)).toEqual(["Subtotal", "VAT"]);
    expect(document.to).toBe("");
    expect(document.subject).toBe("Quote QUO-AAAA1111");
    expect(document.body).toBe("Please find attached our quote QUO-AAAA1111 for £288.00.");
  });
});
