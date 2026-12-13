import { describe, expect, it } from "vitest";

import { billSchema } from "./form-schemas";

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
      ["date", "Expense date is required"],
      ["amount", "Amount is required"],
    ]);
  });

  it("refuses a zero amount", () => {
    expect(() => billSchema.parse({ supplierId: "SUP-1", date: "2026-05-15", amount: "0" })).toThrow("Amount must be greater than 0");
  });
});
