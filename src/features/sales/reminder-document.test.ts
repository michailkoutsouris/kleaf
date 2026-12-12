import { describe, expect, it } from "vitest";

import { reminderDocument } from "./reminder-document";

const acme = { customerId: "CUS-ACME0001", customerName: "Acme", to: "ar@acme.example", owed: [{ currency: "GBP", amount: 550 }] };
const spaced = (text: string) => text.replace(/\s/g, " "); // the amount's space is a no-break one

describe("the payment reminder letter", () => {
  it("names the customer and the amount in the business's format, whatever the letter's language", () => {
    const english = reminderDocument(acme, "en", "en-GB");
    expect(english).toMatchObject({ to: "ar@acme.example", heading: "Acme", subject: "Payment reminder: £550.00 outstanding" });
    expect(english.body).toContain("Dear Acme,");
    expect(english.body).toContain("an outstanding balance of £550.00");

    const greek = reminderDocument(acme, "el", "en-GB");
    expect(spaced(greek.subject ?? "")).toBe("Υπενθύμιση πληρωμής: υπόλοιπο £550.00");
    expect(greek.body).toContain("Αγαπητέ/ή Acme,");
  });

  it.each([
    ["de", /^Zahlungserinnerung/],
    ["fr", /^Rappel de paiement/],
    ["es", /^Recordatorio de pago/],
    ["it", /^Sollecito di pagamento/],
  ] as const)("is worded in %s too (SPE-9)", (language, subject) => {
    expect(reminderDocument(acme, language, "en-GB").subject).toMatch(subject);
  });

  it("writes each currency's amount with its own decimals and never adds currencies up", () => {
    const owed = [{ currency: "GBP", amount: 550 }, { currency: "JPY", amount: 1200 }];
    expect(reminderDocument({ ...acme, owed }, "en", "en-GB").subject).toBe("Payment reminder: £550.00 + JP¥1,200 outstanding");
  });
});
