// The warning rules on their own; service/tests/local/register-closures.test.ts
// covers them through the service's closure list.
import { describe, expect, it } from "vitest";

import {
  computeClosureWarnings,
  type DeclaredClosure,
  type ExpectedDaySales,
} from "./register-closure";

const day: ExpectedDaySales = {
  totalSales: 100,
  cashSales: 60,
  cardSales: 40,
};

const balanced: DeclaredClosure = {
  openingCash: 50,
  cashSales: 60,
  cardSales: 40,
  totalSales: 100,
  closingCash: 110,
};

describe("computeClosureWarnings — single closure on the date", () => {
  it("returns no warnings when everything reconciles", () => {
    expect(computeClosureWarnings(balanced, day)).toEqual([]);
  });

  it("flags declared totals against the day's expected sales", () => {
    const warnings = computeClosureWarnings(
      { ...balanced, totalSales: 120, cardSales: 60 },
      day,
    );
    expect(warnings).toEqual([
      {
        type: "sales_total_mismatch",
        declared: 120,
        expected: 100,
        variance: 20,
      },
      {
        type: "card_sales_mismatch",
        declared: 60,
        expected: 40,
        variance: 20,
      },
    ]);
  });

  it("checks the drawer against opening + EXPECTED cash sales", () => {
    // Declared cash matches the drawer, but the day's recorded cash differs:
    // the service compares closing vs opening + expectedCashSales in single
    // mode, so the drawer flags even though opening + declared cash matches.
    const warnings = computeClosureWarnings(
      { ...balanced, cashSales: 70, totalSales: 110, closingCash: 120 },
      day,
    );
    expect(warnings).toContainEqual({
      type: "cash_total_mismatch",
      declared: 120,
      expected: 110, // 50 opening + 60 expected cash
      variance: 10,
    });
  });

  it("ignores sub-cent noise (0.01 threshold)", () => {
    const warnings = computeClosureWarnings(
      { ...balanced, closingCash: 110.005 },
      day,
    );
    expect(warnings).toEqual([]);
  });
});

describe("computeClosureWarnings — multiple closures on the date", () => {
  it("reconciles the day's aggregate and each drawer's own arithmetic", () => {
    // Store A already declared 40 total / 20 card. This register (Store B)
    // declares 60/20 — aggregate 100 total, 40 card matches the day.
    const warnings = computeClosureWarnings(
      {
        openingCash: 30,
        cashSales: 40,
        cardSales: 20,
        totalSales: 60,
        closingCash: 70, // 30 + 40 = its own declared cash
      },
      day,
      [{ totalSales: 40, cardSales: 20 }],
    );
    expect(warnings).toEqual([]);
  });

  it("attaches the day-level mismatch when aggregates drift", () => {
    const warnings = computeClosureWarnings(
      {
        openingCash: 30,
        cashSales: 40,
        cardSales: 30,
        totalSales: 70,
        closingCash: 70,
      },
      day,
      [{ totalSales: 40, cardSales: 20 }],
    );
    expect(warnings).toEqual([
      {
        type: "sales_total_mismatch",
        declared: 110,
        expected: 100,
        variance: 10,
      },
      {
        type: "card_sales_mismatch",
        declared: 50,
        expected: 40,
        variance: 10,
      },
    ]);
  });

  it("checks each drawer against its OWN declared cash, not org-wide", () => {
    // As in the service's test: register B declares 50 expected drawer math
    // but counted 60 — flagged with expected 50, declared 60.
    const warnings = computeClosureWarnings(
      {
        openingCash: 10,
        cashSales: 40,
        cardSales: 20,
        totalSales: 60,
        closingCash: 60,
      },
      day,
      [{ totalSales: 40, cardSales: 20 }],
    );
    expect(warnings).toContainEqual({
      type: "cash_total_mismatch",
      declared: 60,
      expected: 50, // 10 opening + 40 its own declared cash
      variance: 10,
    });
  });
});

describe("computeClosureWarnings — several locations", () => {
  const missesSales: DeclaredClosure = { ...balanced, totalSales: 70, cardSales: 10, closingCash: 111 };

  it("checks only the drawer until every location has closed the day", () => {
    expect(computeClosureWarnings(missesSales, day, [], 2)).toEqual([
      { type: "cash_total_mismatch", declared: 111, expected: 110, variance: 1 },
    ]);
  });

  it("reconciles the day against its sales once the last location closes", () => {
    const types = computeClosureWarnings(missesSales, day, [{ totalSales: 0, cardSales: 0 }], 2).map((w) => w.type);
    expect(types).toEqual(expect.arrayContaining(["sales_total_mismatch", "card_sales_mismatch"]));
  });
});
