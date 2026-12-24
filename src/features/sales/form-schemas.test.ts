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

  // 0.5 × 2.01 is 1.005, which a computer holds as a hair less: the line is worth 1.01.
  it("allows a discount of the whole line, as its total is rounded, and not a cent more", () => {
    const line = (discountAmount: number) =>
      customerSaleSchema.safeParse({
        customerId: null,
        date: "2026-03-15",
        paymentMethod: "cash",
        items: [{ catalogItemId: "PSV-AAAABBBB", quantity: 0.5, unitPrice: 2.01, discountAmount }],
      }).success;
    expect([line(1.01), line(1.02)]).toEqual([true, false]);
  });
});
