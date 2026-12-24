// The one rule for what a sale or bill has paid and still owes, and when a sale is overdue.
import { describe, expect, it } from "vitest";

import { paidTarget } from "../../src/local/payments";
import { billBalance, dueDateByTerms, isDueSoon, isOverdue, saleBalance, totalsByCurrency } from "../../../src/shared/balances";

describe("balances", () => {
  it("counts a paid amount only on a partly paid document", () => {
    const sale = { amount: 100, returnedAmount: 0, paidAmount: 40, deletedAt: null };
    expect(saleBalance({ ...sale, paymentStatus: "partial" })).toBe(60);
    expect(saleBalance({ ...sale, paymentStatus: "unpaid" })).toBe(100);
    expect(saleBalance({ ...sale, paymentStatus: "paid" })).toBe(0);
    expect(saleBalance({ ...sale, paymentStatus: "unpaid", deletedAt: 1 })).toBe(0);
    // What came back is no longer owed.
    expect(saleBalance({ ...sale, returnedAmount: 25, paymentStatus: "partial" })).toBe(35);
    const bill = { totalAmount: 50, paidAmount: 0, deletedAt: null };
    expect(billBalance({ ...bill, paymentStatus: "unpaid" })).toBe(50);
    expect(billBalance({ ...bill, paymentStatus: "unpaid", status: "cancelled" })).toBe(0);
  });

  it("takes a save that says paid for all of the total, unpaid for none, and holds a part payment inside it", () => {
    const paid = (paymentStatus: string | undefined, paidAmount?: number) => paidTarget({ paymentStatus, paidAmount }, 80.004, "EUR", { paidAmount: 12, paymentStatus: "partial" });
    expect(paid("paid", 5)).toBe(80);
    expect(paid("unpaid", 5)).toBe(0);
    expect(paid("partial", 30)).toBe(30);
    expect(paid(undefined, 300)).toBe(80);
    expect(paid("partial", -3)).toBe(0);
    // Said nothing, or only what is stored: the payments stay.
    expect(paid("partial")).toBeUndefined();
    expect(paid(undefined)).toBeUndefined();
    expect(paid("partial", 12)).toBeUndefined();
  });

  it("is overdue after 30 days when unset, or after an issued invoice's due date", () => {
    expect(isOverdue("2026-11-01", "2026-12-01")).toBe(false);
    expect(isOverdue("2026-10-31", "2026-12-01")).toBe(true);
    // Short due date: overdue at 10 days even though under 30 days from sale.
    expect(isOverdue("2026-11-20", "2026-12-01", "2026-12-01")).toBe(false);
    expect(isOverdue("2026-11-20", "2026-12-02", "2026-12-01")).toBe(true);
    // Long due date (net-60): not overdue at 45 days until due date passes.
    expect(isOverdue("2026-10-01", "2026-11-15", "2026-12-01")).toBe(false);
  });

  it("is due from seven days before the day it is due", () => {
    expect(isDueSoon("2026-12-09", "2026-12-01")).toBe(false);
    expect(isDueSoon("2026-12-08", "2026-12-01")).toBe(true);
    expect(isDueSoon("2026-11-30", "2026-12-01")).toBe(true);
  });

  it("works a bill's due date out of its supplier's terms, and names none for custom ones", () => {
    expect(dueDateByTerms("immediate", "2026-12-24")).toBe("2026-12-24");
    expect(dueDateByTerms("net_15", "2026-12-24")).toBe("2027-01-08");
    expect(dueDateByTerms("custom", "2026-12-24")).toBe("");
    expect(dueDateByTerms(undefined, "2026-12-24")).toBe("");
  });

  it("totals per currency, never across them", () => {
    expect(totalsByCurrency([{ currency: null, amount: 5 }, { currency: "EUR", amount: 5 }, { currency: "USD", amount: 2 }], "EUR"))
      .toEqual([{ currency: "EUR", amount: 10 }, { currency: "USD", amount: 2 }]);
  });
});
