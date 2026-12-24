import { describe, expect, it } from "vitest";

import { documentWording } from "@/shared/document-wording";

import { invoiceDocument } from "./invoice-document";
import type { InvoiceRecord } from "./invoices-storage";

const ENGLISH = documentWording("en");

const invoice = (numbering: { documentNumber: string | null; sequenceNumber: number | null }) =>
  ({
    publicId: "INV-7Q3K9X2M",
    ...numbering,
    documentKind: "invoice",
    language: "en",
    issueDate: "2026-11-25",
    currency: "EUR",
    issuerSnapshot: { name: "Example Workshop Ltd" },
    customerSnapshot: { name: "Example Customer Ltd" },
    lineItems: [],
    totals: { netAmount: 0, vatAmount: 0, discountAmount: 0, grossAmount: 0, payableAmount: 0, currency: "EUR" },
    labels: { title: "Invoice", ...ENGLISH.labels, paymentMethods: ENGLISH.paymentMethods },
    sourceMetadata: [],
  }) as unknown as InvoiceRecord;

describe("an invoice's serial number", () => {
  it("is the number its series allocated, never digits cut from the random public id", () => {
    const facts = invoiceDocument(invoice({ documentNumber: "INV-2026-00042", sequenceNumber: 42 }), null, "el-GR").facts;
    expect(facts).toContainEqual([ENGLISH.template.serialNumber, "42"]);
    expect(facts.flat()).not.toContain("2");
  });

  it("is not printed on a draft, which has no number yet", () => {
    const facts = invoiceDocument(invoice({ documentNumber: null, sequenceNumber: null }), null, "el-GR").facts;
    expect(facts.map(([label]) => label)).not.toContain(ENGLISH.template.serialNumber);
  });
});

describe("an invoice's parties", () => {
  it("print the whole address, its region too", () => {
    const abroad = {
      ...invoice({ documentNumber: "INV-00004", sequenceNumber: 4 }),
      customerSnapshot: { name: "Example Customer Ltd", address: "Via Roma 1", postalCode: "20121", city: "Milano", region: "Lombardia", country: "ITA" },
    } as unknown as InvoiceRecord;
    expect(JSON.stringify(invoiceDocument(abroad, null, "en-US"))).toContain("Lombardia");
  });
});

describe("an invoice's source details", () => {
  it("are worded in the document's language from their keys", () => {
    const greek = { ...invoice({ documentNumber: "INV-00001", sequenceNumber: 1 }), language: "el", sourceMetadata: [{ key: "saleId", value: "SAL-AAAABBBB" }] } as InvoiceRecord;
    expect(invoiceDocument(greek, null, "el-GR").details).toContainEqual([documentWording("el").source.saleId, "SAL-AAAABBBB"]);
  });

  it("print a rental period's raw dates in the document's locale", () => {
    const rental = { ...invoice({ documentNumber: "INV-00002", sequenceNumber: 2 }), sourceMetadata: [{ key: "rentalPeriod", value: "2026-06-01/2026-06-05" }] } as InvoiceRecord;
    expect(invoiceDocument(rental, null, "en-US").details).toContainEqual([documentWording("en").source.rentalPeriod, "06/01/2026 – 06/05/2026"]);
  });
});

describe("an invoice's due date", () => {
  it("prints beside the issue date when set, and is omitted when absent", () => {
    const withDue = { ...invoice({ documentNumber: "INV-00003", sequenceNumber: 3 }), dueDate: "2026-12-25" } as InvoiceRecord;
    const facts = invoiceDocument(withDue, null, "en-US").facts;
    expect(facts).toEqual([
      [ENGLISH.template.serialNumber, "3"],
      [ENGLISH.labels.issueDate, "11/25/2026"],
      [ENGLISH.labels.dueDate, "12/25/2026"],
      [ENGLISH.labels.currency, "EUR"],
    ]);

    const withoutDue = invoice({ documentNumber: "INV-00004", sequenceNumber: 4 });
    expect(invoiceDocument(withoutDue, null, "en-US").facts.map(([label]) => label)).not.toContain(ENGLISH.labels.dueDate);
  });
});
