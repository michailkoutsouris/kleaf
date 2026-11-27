import { describe, expect, it } from "vitest";

import { computeRfReference, documentPayment, isValidRfReference } from "@/lib/payment-details";
import type { InvoiceRecord } from "@/lib/invoices-storage";

describe("computeRfReference (ISO 11649)", () => {
  it("matches the standard example RF18539007547034", () => {
    expect(computeRfReference("539007547034")).toBe("RF18539007547034");
  });

  it("strips separators and uppercases (document numbers)", () => {
    const rf = computeRfReference("TIM-00042");
    expect(rf.startsWith("RF")).toBe(true);
    expect(rf.endsWith("TIM00042")).toBe(true);
    expect(isValidRfReference(rf)).toBe(true);
  });

  it("every generated reference validates", () => {
    for (const raw of ["ALP-00001", "PT-00007", "DA-12345", "X"]) {
      expect(isValidRfReference(computeRfReference(raw))).toBe(true);
    }
  });

  it("rejects tampered references", () => {
    expect(isValidRfReference("RF19539007547034")).toBe(false);
  });
});

const baseInvoice = {
  documentKind: "invoice",
  documentNumber: "TIM-00001",
  publicId: "INV-X",
  currency: "GBP",
  totals: { payableAmount: 100 },
  cancelledAt: null,
} as unknown as InvoiceRecord;

const payment = { iban: "GR1601101250000000012300695", beneficiary: "Shop" };

describe("documentPayment", () => {
  it("gives a payable document's account and RF reference, in any currency", () => {
    expect(documentPayment(baseInvoice, payment)).toEqual({
      iban: payment.iban,
      beneficiary: "Shop",
      bic: null,
      rf: computeRfReference("TIM-00001"),
    });
  });

  it("skips credit and delivery notes", () => {
    for (const documentKind of ["credit_note", "delivery_note"]) {
      expect(documentPayment({ ...baseInvoice, documentKind } as InvoiceRecord, payment)).toBeNull();
    }
  });

  it("skips without configured IBAN or with zero amount", () => {
    expect(documentPayment(baseInvoice, null)).toBeNull();
    expect(documentPayment({ ...baseInvoice, totals: { payableAmount: 0 } } as InvoiceRecord, payment)).toBeNull();
  });
});
