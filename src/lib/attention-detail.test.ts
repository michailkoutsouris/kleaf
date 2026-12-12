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

  it("shows an amount in its record's currency, not today's business currency", () => {
    expect(formatAttentionDetail({ category: "bill_due", amount: 12.5, currency: "USD" })).toMatch(/US\$12\.50|\$12\.50/);
    expect(formatAttentionDetail({ category: "bill_due", amount: 12.5, currency: "EUR" })).toMatch(/€/);
  });
});
