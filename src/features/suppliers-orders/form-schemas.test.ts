import { describe, expect, it } from "vitest";

import { validationIssues } from "@/lib/validation";
import { billSchema, inventorySupplierProfileSchema } from "./form-schemas";

describe("inventorySupplierProfileSchema phones", () => {
  const supplier = { name: "Berlin Teile", supplierType: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer", contacts: [] } as const;

  it("reads a phone typed without its code in the business country", () => {
    expect(inventorySupplierProfileSchema.parse({ ...supplier, businessCountry: "DE", phone: "030 12345678" }).phone).toBe("+493012345678");
  });

  it("keeps a phone typed without its code as typed when the business has no country", () => {
    expect(inventorySupplierProfileSchema.parse({ ...supplier, phone: "030 12345678" }).phone).toBe("030 12345678");
  });

  it("says a missing name is required before it says how short it is", () => {
    expect(validationIssues(inventorySupplierProfileSchema, { ...supplier, name: "  " })[0]).toEqual({
      field: "name",
      message: "Supplier name is required",
    });
  });
});

describe("billSchema", () => {
  it("reads the typed amount and keeps a supplier publicId as it is", () => {
    const parsed = billSchema.parse({ supplierId: "SUP-MIKE12345", date: "2026-05-15", amount: "42.28" });

    expect(parsed).toEqual({ supplierId: "SUP-MIKE12345", date: "2026-05-15", amount: 42.28 });
  });

  it("says which field is missing", () => {
    const result = billSchema.safeParse({ supplierId: "", date: "", amount: "" });

    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
      ["supplierId", "Supplier is required"],
      ["date", "Bill date is required"],
      ["amount", "Amount is required"],
    ]);
  });

  it("refuses a zero amount", () => {
    expect(() => billSchema.parse({ supplierId: "SUP-1", date: "2026-05-15", amount: "0" })).toThrow("Amount must be greater than 0");
  });
});

describe("inventorySupplierProfileSchema", () => {
  it("normalizes supplier and contact phones with country context", () => {
    const parsed = inventorySupplierProfileSchema.parse({
      name: "Warehouse Partner",
      supplierType: "distributor",
      paymentTerms: "net_30",
      paymentMethod: "bank_transfer",
      currency: "EUR",
      country: "GRC",
      phone: "2273012345",
      mobile: "6971234567",
      contacts: [
        {
          name: "Maria",
          phone: "2273098765",
          mobile: "6941234567",
        },
      ],
    });

    expect(parsed.phone).toBe("+302273012345");
    expect(parsed.mobile).toBe("+306971234567");
    expect(parsed.contacts).toEqual([
      expect.objectContaining({
        phone: "+302273098765",
        mobile: "+306941234567",
      }),
    ]);
  });
});
