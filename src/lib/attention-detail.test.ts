import { describe, expect, it } from "vitest";

import { formatAttentionDetail } from "./attention-detail";

const money = (amount: number | undefined) => `€${amount ?? 0}`;
const lot = (expired: boolean) =>
  formatAttentionDetail(
    { category: "expiring_lot", entityId: "ITM-1", date: "2026-06-01", meta: { lotNumber: "L-1", quantity: 2, expired } },
    money,
  );

describe("a Needs attention detail line", () => {
  it("words a lot by whether it has expired yet", () => {
    expect(lot(false)).toMatch(/^Expiring lot · L-1 \(2\) · /);
    expect(lot(true)).toMatch(/^Expired lot · L-1 \(2\) · /);
  });

  it("words stock at or below zero as out of stock", () => {
    expect(formatAttentionDetail({ category: "low_stock", meta: { stock: 0, min: 5 } }, money)).toBe("Out of stock");
  });
});
