import { describe, expect, it } from "vitest";

import { formatAttentionDetail } from "./attention-detail";

const lot = (expired: boolean) =>
  formatAttentionDetail({ category: "expiring_lot", entityId: "ITM-1", date: "2026-06-01", meta: { lotNumber: "L-1", quantity: 2, expired } });

describe("a Needs attention detail line", () => {
  it("words a lot by whether it has expired yet", () => {
    expect(lot(false)).toMatch(/^Expiring lot · L-1 \(2\) · /);
    expect(lot(true)).toMatch(/^Expired lot · L-1 \(2\) · /);
  });

  it("words stock at or below zero as out of stock", () => {
    expect(formatAttentionDetail({ category: "low_stock", meta: { stock: 0, min: 5 } })).toBe("Out of stock");
  });

  it("words a sale and a bill as due or overdue on their due date", () => {
    const owed = { amount: 12.5, currency: "EUR", date: "2026-06-01" };
    expect(formatAttentionDetail({ category: "receivable", ...owed, meta: { customerId: "", overdue: false } })).toMatch(/^Due: .*12\.50.* · /);
    expect(formatAttentionDetail({ category: "receivable", ...owed, meta: { customerId: "", overdue: true } })).toMatch(/^Overdue: .* · /);
    // With no due date the day is the sale's own, so it is not shown as one.
    expect(formatAttentionDetail({ category: "receivable", ...owed, meta: { customerId: "", overdue: true, noDueDate: true } })).toMatch(/^Overdue: [^·]*$/);
    expect(formatAttentionDetail({ category: "bill_due", ...owed, meta: { overdue: false } })).toMatch(/^Due: .*12\.50.* · /);
    expect(formatAttentionDetail({ category: "bill_due", ...owed, meta: { overdue: true } })).toMatch(/^Overdue: /);
  });

  it("tells a recurring sale still to be made from what the customer owes already", () => {
    expect(formatAttentionDetail({ category: "recurring_sale", amount: 12.5, currency: "EUR", date: "2026-06-01", meta: { overdue: false } })).toMatch(/^Recurring sale · Due: .*12\.50.* · /);
  });

  // Rows a version up to 1.0.4 recorded: it listed only late sales, and knew no due date of a bill.
  it("still words what was recorded before due dates: a sale as overdue, a bill as unpaid", () => {
    expect(formatAttentionDetail({ category: "receivable", amount: 5, currency: "EUR", date: "2026-06-01", meta: { customerId: "" } })).toMatch(/^Overdue: /);
    expect(formatAttentionDetail({ category: "bill_due", amount: 5, currency: "EUR", date: "2026-06-01" })).toMatch(/^Unpaid expense: [^·]*$/);
  });

  it("shows an amount in its record's currency, not today's business currency", () => {
    expect(formatAttentionDetail({ category: "bill_due", amount: 12.5, currency: "USD" })).toMatch(/US\$12\.50|\$12\.50/);
    expect(formatAttentionDetail({ category: "bill_due", amount: 12.5, currency: "EUR" })).toMatch(/€/);
  });
});
