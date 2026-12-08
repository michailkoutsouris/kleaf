// The stock rules every writer of an item's stock shares: which way a movement
// moves stock, when stock may go below zero, and when an item counts as low.
import { HttpError } from "../session";

type StockItem = {
  itemName?: string | null;
  currentStock?: number | null;
  minimumStock?: number | null;
  trackStock?: boolean | null;
  allowNegativeStock?: boolean | null;
  isActive?: boolean | null;
};

const TAKES_OUT = new Set(["out", "sale", "damaged", "expired"]);
const PUTS_IN = new Set(["in", "return", "initial"]);

/** The signed stock change of a movement: out-going types take stock away, in-coming ones add it, an adjustment keeps its own sign. */
export function movementDelta(movementType: string, quantity: number): number {
  if (TAKES_OUT.has(movementType)) return -Math.abs(quantity);
  if (PUTS_IN.has(movementType)) return Math.abs(quantity);
  return quantity;
}

/** Whether an item's stock may fall below zero: it does not track stock, or the owner allowed it. */
export const mayGoNegative = (item: StockItem) => item.trackStock === false || item.allowNegativeStock === true;

/** Refuses a change that would leave the item below zero, unless it may go negative. */
export function assertStockAvailable(item: StockItem, stockAfter: number, message = `Insufficient stock for "${item.itemName}"`) {
  if (stockAfter < 0 && !mayGoNegative(item)) throw new HttpError(409, message);
}

/** An active, stock-tracked item at or below its reorder point. */
export const isLowStock = (item: StockItem) =>
  item.isActive !== false && item.trackStock !== false && Number(item.currentStock ?? 0) <= Number(item.minimumStock ?? 0);
