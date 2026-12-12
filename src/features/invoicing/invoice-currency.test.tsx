// @vitest-environment node
// A business document shows its amounts in its own currency, the business
// currency it was issued in: on screen and in the saved PDF, never in euros.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import "@/test/pdf-fonts";
import { renderDocumentPdf } from "@/components/documents/DocumentPdf";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { documentWording } from "@/shared/document-wording";
import { pdfText } from "@/test/pdf-text";
import { invoiceDocument } from "./invoice-document";
import type { InvoiceRecord } from "./invoices-storage";

// The labels the service snapshots on an English document as it is issued.
const ENGLISH = documentWording("en");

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
  labels: { title: "Invoice", ...ENGLISH.labels, paymentMethods: ENGLISH.paymentMethods },
  sourceMetadata: [],
  createdAt: 1_764_028_800_000,
} as unknown as InvoiceRecord;

// Rendering with embedded fonts has passed 5 s when the full suite shares the CPU.
describe("a business document in pounds sterling", { timeout: 20_000 }, () => {
  it("shows every amount in pounds on screen", () => {
    const sheet = renderToStaticMarkup(<DocumentSheet document={invoiceDocument(POUNDS_INVOICE, null, "en-GB")} />);

    expect(sheet).toContain("£1,240.50");
    expect(sheet).not.toMatch(/€|EUR|euro/i);
  });

  it("writes every amount, and the total in words, in pounds into the PDF", async () => {
    const pdf = await renderDocumentPdf(invoiceDocument(POUNDS_INVOICE, null, "en-GB"));
    const { text } = pdfText(Buffer.from(await pdf.arrayBuffer()));

    expect(text).toContain("£1,240.50");
    // The font draws "fi" as one ligature glyph, which reads back as nothing.
    expect(text).toMatch(/one thousand two hundred forty British pounds and (fi)?fty pence/);
    expect(text).not.toMatch(/€|EUR|euro/i);
  });
});
