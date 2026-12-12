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

/** A stock quantity to three places (grams, millilitres). */
export const roundQuantity = (value: number): number => roundTo(value, 3);
