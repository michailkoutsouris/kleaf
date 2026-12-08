// Pure client-side mirror of the register-closure warning arithmetic so the
// dialog can predict, live, exactly which warnings a save will raise.
//
// KEEP IN SYNC with `buildRegisterClosureViews` in
// `service/src/routes/registerClosures.ts` (the server is authoritative; the
// worker does not import client modules — same pattern as geo.ts /
// naceSectors.ts). The branch semantics matter:
// - a date with a SINGLE closure keeps the per-closure checks (declared vs
//   expected totals, drawer vs opening + EXPECTED cash sales);
// - a date with MULTIPLE closures reconciles the DAY (aggregate declared
//   totals vs the day's expected sales) while each drawer is checked against
//   its OWN arithmetic (closing vs opening + its DECLARED cash) — sales carry
//   no location, so org-wide expected cash would flag every register.

export const RECONCILIATION_EPSILON = 0.01;

export type ClosureWarningType =
  | "sales_total_mismatch"
  | "card_sales_mismatch"
  | "cash_total_mismatch";

export interface ClosureWarning {
  type: ClosureWarningType;
  declared: number;
  expected: number;
  variance: number;
}

/** The day's org-wide recorded sales (what the server calls expected). */
export interface ExpectedDaySales {
  totalSales: number;
  cashSales: number;
  cardSales: number;
}

export interface DeclaredClosure {
  openingCash: number;
  cashSales: number;
  cardSales: number;
  totalSales: number;
  closingCash: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function computeClosureWarnings(
  declared: DeclaredClosure,
  expected: ExpectedDaySales,
  /** Other live closures already recorded on the same date (excluding the one
   *  being edited). Their presence switches the day into multi-closure mode. */
  otherClosuresOnDate: Array<{ totalSales: number; cardSales: number }> = [],
): ClosureWarning[] {
  const expectedTotalSales = r2(expected.totalSales);
  const expectedCashSales = r2(expected.cashSales);
  const expectedCardSales = r2(expectedTotalSales - expectedCashSales);
  const warnings: ClosureWarning[] = [];

  if (otherClosuresOnDate.length > 0) {
    const aggTotal = r2(
      otherClosuresOnDate.reduce((sum, c) => sum + c.totalSales, declared.totalSales),
    );
    const aggCard = r2(
      otherClosuresOnDate.reduce((sum, c) => sum + c.cardSales, declared.cardSales),
    );
    if (Math.abs(aggTotal - expectedTotalSales) >= RECONCILIATION_EPSILON) {
      warnings.push({
        type: "sales_total_mismatch",
        declared: aggTotal,
        expected: expectedTotalSales,
        variance: r2(aggTotal - expectedTotalSales),
      });
    }
    if (Math.abs(aggCard - expectedCardSales) >= RECONCILIATION_EPSILON) {
      warnings.push({
        type: "card_sales_mismatch",
        declared: aggCard,
        expected: expectedCardSales,
        variance: r2(aggCard - expectedCardSales),
      });
    }
    // Drawer arithmetic against the register's OWN declared cash.
    const expectedClosingCash = r2(declared.openingCash + declared.cashSales);
    if (
      Math.abs(declared.closingCash - expectedClosingCash) >=
      RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "cash_total_mismatch",
        declared: declared.closingCash,
        expected: expectedClosingCash,
        variance: r2(declared.closingCash - expectedClosingCash),
      });
    }
  } else {
    const expectedClosingCash = r2(declared.openingCash + expectedCashSales);
    if (
      Math.abs(declared.totalSales - expectedTotalSales) >=
      RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "sales_total_mismatch",
        declared: declared.totalSales,
        expected: expectedTotalSales,
        variance: r2(declared.totalSales - expectedTotalSales),
      });
    }
    if (
      Math.abs(declared.cardSales - expectedCardSales) >= RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "card_sales_mismatch",
        declared: declared.cardSales,
        expected: expectedCardSales,
        variance: r2(declared.cardSales - expectedCardSales),
      });
    }
    if (
      Math.abs(declared.closingCash - expectedClosingCash) >=
      RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "cash_total_mismatch",
        declared: declared.closingCash,
        expected: expectedClosingCash,
        variance: r2(declared.closingCash - expectedClosingCash),
      });
    }
  }

  return warnings;
}
