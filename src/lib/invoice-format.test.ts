import { describe, expect, it } from "vitest";

import { invoiceEmailDraft } from "@/lib/invoice-document";
import { formatInvoicePercent } from "@/lib/invoice-format";
import type { InvoiceRecord } from "@/lib/invoices-storage";

const invoice = (language: InvoiceRecord["language"], title: string) =>
  ({
    publicId: "INV-AAAABBBB",
    documentNumber: "TIM-00007",
    language,
    labels: { title },
    issuerSnapshot: { name: "Example Workshop Ltd" },
    customerSnapshot: { name: "Иван Петров", email: "ivan@example.test" },
  }) as unknown as InvoiceRecord;

describe("an invoice's email draft", () => {
  it("is addressed to the customer and names the document, in the document's language", () => {
    expect(invoiceEmailDraft(invoice("en", "Sales Invoice"))).toEqual({
      to: "ivan@example.test",
      subject: "Sales Invoice TIM-00007 — Example Workshop Ltd",
      body: "Dear Иван Петров,\n\nPlease find attached Sales Invoice TIM-00007.\n\nExample Workshop Ltd",
    });
    expect(invoiceEmailDraft(invoice("el", "Τιμολόγιο Πώλησης"))).toEqual({
      to: "ivan@example.test",
      subject: "Τιμολόγιο Πώλησης TIM-00007 — Example Workshop Ltd",
      body: "Αγαπητέ/ή Иван Петров,\n\nΕπισυνάπτεται Τιμολόγιο Πώλησης TIM-00007.\n\nExample Workshop Ltd",
    });
  });

  it("is written in any document language (SPE-9)", () => {
    expect(invoiceEmailDraft(invoice("it", "Fattura")).body).toBe(
      "Gentile Иван Петров,\n\nin allegato trova Fattura TIM-00007.\n\nExample Workshop Ltd",
    );
    expect(invoiceEmailDraft(invoice("fr", "Facture")).body).toMatch(/^Bonjour Иван Петров,\n\nVeuillez trouver ci-joint Facture TIM-00007\./);
  });

  it("leaves the address for the owner to fill in when the customer has none", () => {
    const draft = invoiceEmailDraft({ ...invoice("en", "Retail Receipt"), customerSnapshot: { name: "" }, issuerSnapshot: { name: "" } });
    expect(draft).toEqual({ to: "", subject: "Retail Receipt TIM-00007", body: "Dear customer,\n\nPlease find attached Retail Receipt TIM-00007.\n\n" });
  });
});

describe("a tax rate on a document", () => {
  it("formats in the document's language, never the code's", () => {
    expect(formatInvoicePercent(24, "el")).toBe("24,00%");
    expect(formatInvoicePercent(13.5, "en")).toBe("13.50%");
  });
});
