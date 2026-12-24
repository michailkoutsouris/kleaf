// A register closure's warnings: what the service lists with each closure and
// what the closure dialog predicts live while the owner types. The branch
// semantics matter:
// - a date with a SINGLE closure keeps the per-closure checks (declared vs
//   expected totals, drawer vs opening + EXPECTED cash sales);
// - a date with MULTIPLE closures reconciles the DAY (aggregate declared
//   totals vs the day's expected sales) while each drawer is checked against
//   its OWN arithmetic (closing vs opening + its DECLARED cash), as sales
//   carry no location and the whole business's expected cash would flag every register;
// - in a business with several locations a day reconciles against its sales
//   only once every location has closed (sales are the whole business's, not
//   one store's); until then each drawer is checked against its own
//   arithmetic only (reconcilesBusinessWide).
import { moneyStep, roundMoney } from "./rounding";

/**
 * Whether a day's closures are checked against the day's recorded sales. Sales
 * carry no location, so with several locations the check waits until every
 * location has closed that day; before that the dialog hides the expected
 * figures and the warnings cover each drawer's own arithmetic only.
 */
export const reconcilesBusinessWide = (locationCount: number, closuresOnDate: number): boolean =>
  closuresOnDate >= locationCount;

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

/** How far a closure's drawer was off: its cash total mismatches, as an absolute amount. */
export const cashMismatch = (warnings: readonly ClosureWarning[]): number =>
  warnings.reduce((sum, w) => (w.type === "cash_total_mismatch" ? sum + Math.abs(w.variance) : sum), 0);

/** The day's recorded cash and card sales for the whole business (what the service calls expected); bank transfers and other payments never pass through a register. */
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
  /** The business's live locations (reconcilesBusinessWide). */
  locationCount = 1,
  /** The closure's currency: sets the minor-unit rounding and variance threshold. */
  currency?: string | null,
): ClosureWarning[] {
  const epsilon = moneyStep(currency);
  const expectedTotalSales = roundMoney(expected.totalSales, currency);
  const expectedCashSales = roundMoney(expected.cashSales, currency);
  const expectedCardSales = roundMoney(expected.cardSales, currency);
  const warnings: ClosureWarning[] = [];

  if (!reconcilesBusinessWide(locationCount, otherClosuresOnDate.length + 1)) {
    const drawer = drawerWarning(declared, currency);
    return drawer ? [drawer] : [];
  }

  if (otherClosuresOnDate.length > 0) {
    const aggTotal = roundMoney(
      otherClosuresOnDate.reduce((sum, c) => sum + c.totalSales, declared.totalSales),
      currency,
    );
    const aggCard = roundMoney(
      otherClosuresOnDate.reduce((sum, c) => sum + c.cardSales, declared.cardSales),
      currency,
    );
    if (Math.abs(aggTotal - expectedTotalSales) >= epsilon) {
      warnings.push({
        type: "sales_total_mismatch",
        declared: aggTotal,
        expected: expectedTotalSales,
        variance: roundMoney(aggTotal - expectedTotalSales, currency),
      });
    }
    if (Math.abs(aggCard - expectedCardSales) >= epsilon) {
      warnings.push({
        type: "card_sales_mismatch",
        declared: aggCard,
        expected: expectedCardSales,
        variance: roundMoney(aggCard - expectedCardSales, currency),
      });
    }
    const drawer = drawerWarning(declared, currency);
    if (drawer) warnings.push(drawer);
  } else {
    const expectedClosingCash = roundMoney(declared.openingCash + expectedCashSales, currency);
    if (
      Math.abs(declared.totalSales - expectedTotalSales) >=
      epsilon
    ) {
      warnings.push({
        type: "sales_total_mismatch",
        declared: declared.totalSales,
        expected: expectedTotalSales,
        variance: roundMoney(declared.totalSales - expectedTotalSales, currency),
      });
    }
    if (
      Math.abs(declared.cardSales - expectedCardSales) >= epsilon
    ) {
      warnings.push({
        type: "card_sales_mismatch",
        declared: declared.cardSales,
        expected: expectedCardSales,
        variance: roundMoney(declared.cardSales - expectedCardSales, currency),
      });
    }
    if (
      Math.abs(declared.closingCash - expectedClosingCash) >=
      epsilon
    ) {
      warnings.push({
        type: "cash_total_mismatch",
        declared: declared.closingCash,
        expected: expectedClosingCash,
        variance: roundMoney(declared.closingCash - expectedClosingCash, currency),
      });
    }
  }

  return warnings;
}

/** Drawer arithmetic against the register's OWN declared cash: closing vs opening + declared cash sales. */
function drawerWarning(declared: DeclaredClosure, currency?: string | null): ClosureWarning | null {
  const epsilon = moneyStep(currency);
  const expectedClosingCash = roundMoney(declared.openingCash + declared.cashSales, currency);
  if (Math.abs(declared.closingCash - expectedClosingCash) < epsilon) return null;
  return {
    type: "cash_total_mismatch",
    declared: declared.closingCash,
    expected: expectedClosingCash,
    variance: roundMoney(declared.closingCash - expectedClosingCash, currency),
  };
}
