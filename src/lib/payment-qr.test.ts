import { describe, expect, it } from "vitest";

import {
  buildDocumentQrs,
  buildEpcQrPayload,
  computeRfReference,
  isValidRfReference,
} from "@/lib/payment-qr";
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

describe("buildEpcQrPayload", () => {
  it("builds the EPC 002 SCT layout with an RF reference", () => {
    const payload = buildEpcQrPayload({
      beneficiary: "ΠΛΑΣΤΑΡΓΙΑ ΣΤΑΜΑΤΙΑ",
      iban: "GR16 0110 1250 0000 0001 2300 695",
      amount: 47.97,
      reference: "RF18539007547034",
    });
    const lines = payload.split("\n");
    expect(lines[0]).toBe("BCD");
    expect(lines[1]).toBe("002");
    expect(lines[3]).toBe("SCT");
    expect(lines[6]).toBe("GR1601101250000000012300695");
    expect(lines[7]).toBe("EUR47.97");
    expect(lines[9]).toBe("RF18539007547034");
  });
});

const baseInvoice = {
  documentKind: "sales_invoice",
  documentNumber: "TIM-00001",
  publicId: "INV-X",
  currency: "EUR",
  totals: { payableAmount: 100 },
  cancelledAt: null,
} as unknown as InvoiceRecord;

const payment = { iban: "GR1601101250000000012300695", beneficiary: "Shop" };

describe("buildDocumentQrs", () => {
  it("emits a payment QR for a payable EUR document", () => {
    const qrs = buildDocumentQrs(baseInvoice, payment);
    expect(qrs.payment?.rf).toBe(computeRfReference("TIM-00001"));
    expect(qrs.payment?.payload).toContain("SCT");
  });

  it("skips credit and delivery notes", () => {
    for (const documentKind of ["credit_note", "delivery_note"]) {
      const qrs = buildDocumentQrs(
        { ...baseInvoice, documentKind } as InvoiceRecord,
        payment,
      );
      expect(qrs.payment).toBeUndefined();
    }
  });

  it("skips without configured IBAN or with zero amount", () => {
    expect(buildDocumentQrs(baseInvoice, null).payment).toBeUndefined();
    expect(
      buildDocumentQrs(
        { ...baseInvoice, totals: { payableAmount: 0 } } as InvoiceRecord,
        payment,
      ).payment,
    ).toBeUndefined();
  });

  it("adds the myDATA verification URL only when submitted", () => {
    const submitted = buildDocumentQrs(
      {
        ...baseInvoice,
        mydataStatus: "submitted",
        mydataQrUrl: "https://mydata.aade.gr/qr/x",
      } as InvoiceRecord,
      null,
    );
    expect(submitted.mydataUrl).toBe("https://mydata.aade.gr/qr/x");
    const cancelled = buildDocumentQrs(
      {
        ...baseInvoice,
        mydataStatus: "cancelled",
        mydataQrUrl: "https://mydata.aade.gr/qr/x",
      } as InvoiceRecord,
      null,
    );
    expect(cancelled.mydataUrl).toBeUndefined();
  });
});
