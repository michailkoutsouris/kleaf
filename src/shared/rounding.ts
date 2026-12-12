// The one rounding rule for amounts and quantities, in the window and the service alike.

/** Round half away from zero to `decimals` places, on the decimal digits a number prints as (1.005 → 1.01). */
export function roundTo(value: number, decimals: number): number {
  // Shift through the exponent rather than multiplying, so 1.005 rounds to 1.01.
  const [mantissa, exponent = "0"] = String(Math.abs(value)).split("e");
  const shifted = Math.round(Number(`${mantissa}e${Number(exponent) + decimals}`));
  return shifted === 0 ? 0 : Math.sign(value) * Number(`${shifted}e-${decimals}`);
}

/** An amount to the cent. */
export const roundMoney = (value: number): number => roundTo(value, 2);

/**
 * A quantity's one definition, for every line, stock level and count: three
 * places (grams, millilitres), so the smallest is 0.001, up to `max`.
 */
export const QUANTITY = { decimals: 3, min: 0.001, max: 99_999_999 } as const;
/** A percentage's bounds: a tax rate, a discount, a component's waste. */
export const PERCENT = { min: 0, max: 100 } as const;

/** A quantity to its three places. */
export const roundQuantity = (value: number): number => roundTo(value, QUANTITY.decimals);

/** A quantity input's bounds and step; a field where none is a valid answer (a count) sets `min={0}` after it. */
export const QUANTITY_INPUT = { min: QUANTITY.min, max: QUANTITY.max, step: QUANTITY.min } as const;
