import { describe, expect, it } from "vitest";

import { saleDocumentKind } from "./business-documents";
import { customerDisplayName, customerOtherName } from "./customer-name";

describe("customer names", () => {
  it("leads a business with its company and a private customer with their name", () => {
    const business = { customerType: "business", fullName: "Maria Pappa", companyName: "Pappa Ltd" };
    const individual = { customerType: "individual", fullName: "Nikos Ioannou", companyName: "Ioannou & Sons" };
    expect(customerDisplayName(business)).toBe("Pappa Ltd");
    expect(customerOtherName(business)).toBe("Maria Pappa");
    expect(customerDisplayName(individual)).toBe("Nikos Ioannou");
    expect(customerOtherName(individual)).toBe("Ioannou & Sons");
  });

  it("falls back to the name there is, and never repeats it", () => {
    expect(customerDisplayName({ customerType: "business", fullName: "Maria Pappa", companyName: " " })).toBe("Maria Pappa");
    expect(customerOtherName({ customerType: "business", fullName: "Maria Pappa", companyName: "" })).toBe("");
    expect(customerOtherName({ customerType: "business", fullName: "Acme", companyName: "Acme" })).toBe("");
    expect(customerDisplayName({ fullName: null, companyName: "Acme" })).toBe("Acme");
  });

  it("invoices a business and gives a private customer a receipt, though they keep a company name", () => {
    expect(saleDocumentKind({ customerType: "business" })).toBe("invoice");
    expect(saleDocumentKind({ customerType: "individual" })).toBe("receipt");
    expect(saleDocumentKind(null)).toBe("receipt");
  });
});
