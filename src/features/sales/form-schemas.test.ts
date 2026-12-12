import { describe, expect, it } from "vitest";

import { customerSaleSchema } from "./form-schemas";

describe("customerSaleSchema", () => {
  it("rejects line items when discount exceeds line total", () => {
    expect(() =>
      customerSaleSchema.parse({
        customerId: "CUS-AAAABBBB",
        date: "2026-03-15",
        paymentMethod: "cash",
        items: [
          {
            catalogItemId: "PSV-AAAABBBB",
            quantity: 1,
            unitPrice: 20,
            discountAmount: 21,
          },
        ],
      }),
    ).toThrow("Discount cannot exceed line total");
  });
});
