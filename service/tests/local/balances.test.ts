// The one rule for what a sale or bill still owes, and when a sale is overdue.
import { describe, expect, it } from "vitest";

import { billBalance, isOverdue, saleBalance, totalsByCurrency } from "../../src/local/balances";

describe("balances", () => {
  it("counts a paid amount only on a partly paid document", () => {
    const sale = { amount: 100, paidAmount: 40, deletedAt: null };
    expect(saleBalance({ ...sale, paymentStatus: "partial" })).toBe(60);
    expect(saleBalance({ ...sale, paymentStatus: "unpaid" })).toBe(100);
    expect(saleBalance({ ...sale, paymentStatus: null })).toBe(0);
    expect(saleBalance({ ...sale, paymentStatus: "unpaid", deletedAt: 1 })).toBe(0);
    const bill = { totalAmount: 50, paidAmount: 0, deletedAt: null };
    expect(billBalance({ ...bill, paymentStatus: null })).toBe(50);
    expect(billBalance({ ...bill, paymentStatus: "unpaid", status: "cancelled" })).toBe(0);
  });

  it("is overdue after 30 days, like the aging buckets", () => {
    expect(isOverdue("2026-11-01", "2026-12-01")).toBe(false);
    expect(isOverdue("2026-10-31", "2026-12-01")).toBe(true);
  });

  it("totals per currency, never across them", () => {
    expect(totalsByCurrency([{ currency: null, amount: 5 }, { currency: "EUR", amount: 5 }, { currency: "USD", amount: 2 }], "EUR"))
      .toEqual([{ currency: "EUR", amount: 10 }, { currency: "USD", amount: 2 }]);
  });
});
