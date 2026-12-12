// The one rule for what a sale or bill has paid and still owes, and when a sale is overdue.
import { describe, expect, it } from "vitest";

import { billBalance, isOverdue, paidAmountFor, saleBalance, totalsByCurrency } from "../../../src/shared/balances";

describe("balances", () => {
  it("counts a paid amount only on a partly paid document", () => {
    const sale = { amount: 100, paidAmount: 40, deletedAt: null };
    expect(saleBalance({ ...sale, paymentStatus: "partial" })).toBe(60);
    expect(saleBalance({ ...sale, paymentStatus: "unpaid" })).toBe(100);
    expect(saleBalance({ ...sale, paymentStatus: "paid" })).toBe(0);
    expect(saleBalance({ ...sale, paymentStatus: "unpaid", deletedAt: 1 })).toBe(0);
    const bill = { totalAmount: 50, paidAmount: 0, deletedAt: null };
    expect(billBalance({ ...bill, paymentStatus: "unpaid" })).toBe(50);
    expect(billBalance({ ...bill, paymentStatus: "unpaid", status: "cancelled" })).toBe(0);
  });

  it("pays all of a paid document, none of an unpaid one, and holds a part payment inside the total", () => {
    expect(paidAmountFor("paid", 80.004, 5)).toBe(80);
    expect(paidAmountFor("unpaid", 80, 5)).toBe(0);
    expect(paidAmountFor("partial", 80, 30)).toBe(30);
    expect(paidAmountFor("partial", 80, 300)).toBe(80);
    expect(paidAmountFor("partial", 80, -3)).toBe(0);
    expect(paidAmountFor("partial", 80, undefined, 12)).toBe(12);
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
