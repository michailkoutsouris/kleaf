// A bulk change: the same fields, and one price, on many records of a list at
// once. The window's preview and the service's save (service/src/local/bulk.ts)
// both work out a record here, so the prices shown are the prices saved.
import { roundMoney, roundTo, type MoneyPrecision } from "./rounding";

/** One price of every record, by its field: set to an amount, or moved by a percent (10 is a tenth more, -100 is free). */
export type PriceChange<Field extends string = string> = { field: Field } & ({ amount: number } | { percent: number });

/** The fields of `row` the change makes different; none when the row stays as it is. A percent gives no price to a record that has none. */
export function bulkPatch(
  row: Record<string, unknown>,
  { set, price }: { set?: Record<string, unknown>; price?: PriceChange },
  currency: MoneyPrecision,
): Record<string, unknown> {
  const next = { ...set };
  if (price) {
    const was = row[price.field];
    if ("amount" in price) next[price.field] = roundMoney(price.amount, currency);
    // Rounded twice: 0.60 and 2.5% more is 0.61499… to a computer, which would lose the half cent.
    else if (typeof was === "number") next[price.field] = roundMoney(roundTo(was * (1 + price.percent / 100), 8), currency);
  }
  return Object.fromEntries(Object.entries(next).filter(([field, value]) => value !== undefined && value !== row[field]));
}
