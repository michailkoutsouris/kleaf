// A register closure's warnings: what the service lists with each closure and
// what the closure dialog predicts live while the owner types. The branch
// semantics matter:
// - a date with a SINGLE closure keeps the per-closure checks (declared vs
//   expected totals, drawer vs opening + EXPECTED cash sales);
// - a date with MULTIPLE closures reconciles the DAY (aggregate declared
//   totals vs the day's expected sales) while each drawer is checked against
//   its OWN arithmetic (closing vs opening + its DECLARED cash), as sales
//   carry no location and the whole business's expected cash would flag every register.
import { roundMoney } from "./rounding";

export const RECONCILIATION_EPSILON = 0.01;

/** The cash a drawer opens with when the business has not set its own. */
export const DEFAULT_BASE_REGISTER_AMOUNT = 100;

type ClosureWarningType =
  | "sales_total_mismatch"
  | "card_sales_mismatch"
  | "cash_total_mismatch";

export interface ClosureWarning {
  type: ClosureWarningType;
  declared: number;
  expected: number;
  variance: number;
}

/** The day's recorded sales for the whole business (what the service calls expected). */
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

export function computeClosureWarnings(
  declared: DeclaredClosure,
  expected: ExpectedDaySales,
  /** Other live closures already recorded on the same date (excluding the one
   *  being edited). Their presence switches the day into multi-closure mode. */
  otherClosuresOnDate: Array<{ totalSales: number; cardSales: number }> = [],
): ClosureWarning[] {
  const expectedTotalSales = roundMoney(expected.totalSales);
  const expectedCashSales = roundMoney(expected.cashSales);
  const expectedCardSales = roundMoney(expectedTotalSales - expectedCashSales);
  const warnings: ClosureWarning[] = [];

  if (otherClosuresOnDate.length > 0) {
    const aggTotal = roundMoney(
      otherClosuresOnDate.reduce((sum, c) => sum + c.totalSales, declared.totalSales),
    );
    const aggCard = roundMoney(
      otherClosuresOnDate.reduce((sum, c) => sum + c.cardSales, declared.cardSales),
    );
    if (Math.abs(aggTotal - expectedTotalSales) >= RECONCILIATION_EPSILON) {
      warnings.push({
        type: "sales_total_mismatch",
        declared: aggTotal,
        expected: expectedTotalSales,
        variance: roundMoney(aggTotal - expectedTotalSales),
      });
    }
    if (Math.abs(aggCard - expectedCardSales) >= RECONCILIATION_EPSILON) {
      warnings.push({
        type: "card_sales_mismatch",
        declared: aggCard,
        expected: expectedCardSales,
        variance: roundMoney(aggCard - expectedCardSales),
      });
    }
    // Drawer arithmetic against the register's OWN declared cash.
    const expectedClosingCash = roundMoney(declared.openingCash + declared.cashSales);
    if (
      Math.abs(declared.closingCash - expectedClosingCash) >=
      RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "cash_total_mismatch",
        declared: declared.closingCash,
        expected: expectedClosingCash,
        variance: roundMoney(declared.closingCash - expectedClosingCash),
      });
    }
  } else {
    const expectedClosingCash = roundMoney(declared.openingCash + expectedCashSales);
    if (
      Math.abs(declared.totalSales - expectedTotalSales) >=
      RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "sales_total_mismatch",
        declared: declared.totalSales,
        expected: expectedTotalSales,
        variance: roundMoney(declared.totalSales - expectedTotalSales),
      });
    }
    if (
      Math.abs(declared.cardSales - expectedCardSales) >= RECONCILIATION_EPSILON
    ) {
      warnings.push({
        type: "card_sales_mismatch",
        declared: declared.cardSales,
        expected: expectedCardSales,
        variance: roundMoney(declared.cardSales - expectedCardSales),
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
        variance: roundMoney(declared.closingCash - expectedClosingCash),
      });
    }
  }

  return warnings;
}
