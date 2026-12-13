/** Below this profit margin (percent of the price) an item reads as Low margin. */
const LOW_MARGIN_PERCENT = 20;

/**
 * The profit margin as a percent of the selling price: (price - cost) / price.
 * Null when there is no price or no cost to compare.
 */
export function profitMargin(price: number, cost: number): number | null {
  if (!(price > 0) || !(cost > 0)) return null;
  return ((price - cost) / price) * 100;
}

/** A margin under LOW_MARGIN_PERCENT that is still a profit. */
export const isLowMargin = (margin: number | null): boolean => margin !== null && margin >= 0 && margin < LOW_MARGIN_PERCENT;

/** A component quantity with its waste added: what making one actually uses. */
export const withWaste = (quantity: number, wastePercent?: number | null) => quantity * (1 + (wastePercent || 0) / 100);

/** A product component's cost: its quantity, waste included, at its unit cost. */
export const componentCost = ({ quantityRequired, unitCost, wastePercent }: { quantityRequired: number; unitCost: number; wastePercent?: number | null }) =>
  withWaste(quantityRequired, wastePercent) * unitCost;
