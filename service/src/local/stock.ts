// The stock rules every writer of an item's stock shares: which way a movement
// moves stock, when stock may go below zero, and when an item counts as low.
import { STOCK_MOVEMENT_DIRECTION, STOCK_MOVEMENT_TYPES, type StockMovementType } from "../../../src/shared/vocabularies";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { allocatePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import type { TrackingDetail } from "../routes/tracking";
import { HttpError } from "../lib/rpc-error";
import type { LocalDb } from "./database";
import { updateVersioned } from "./entity-store";
import { inventoryItems, inventoryStockMovements, roundTo } from "./schema";

type StockItem = {
  itemName?: string | null;
  currentStock?: number | null;
  minimumStock?: number | null;
  trackStock?: boolean | null;
  allowNegativeStock?: boolean | null;
  isActive?: boolean | null;
};

/** The signed stock change of a movement, by its type's STOCK_MOVEMENT_DIRECTION; an unknown type keeps its own sign. */
export function movementDelta(movementType: string, quantity: number): number {
  const direction = isEnumValue(STOCK_MOVEMENT_TYPES, movementType) ? STOCK_MOVEMENT_DIRECTION[movementType] : "signed";
  if (direction === "out") return -Math.abs(quantity);
  if (direction === "in") return Math.abs(quantity);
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

type InventoryItem = typeof inventoryItems.$inferSelect;

/** What a stock movement records besides the stock it moved. */
type Movement = {
  movementType: StockMovementType;
  movementId?: string;
  unitCost?: number | null;
  referenceType: string;
  referenceId: string | null;
  notes?: string | null;
  trackingDetail?: TrackingDetail | null;
  batchNumber?: string | null;
  expiryDate?: string | null;
};

async function insertMovement(tx: LocalDb, itemPublicId: string, stockBefore: number, stockAfter: number, m: Movement) {
  const now = Date.now();
  const [movement] = await tx.insert(inventoryStockMovements).values({
    publicId: m.movementId ?? allocatePublicId(tx, "inventoryStockMovements"),
    inventoryItemId: itemPublicId,
    movementType: m.movementType,
    quantity: roundTo(stockAfter - stockBefore, 3),
    stockBefore,
    stockAfter,
    unitCost: m.unitCost ?? null,
    referenceType: m.referenceType,
    referenceId: m.referenceId,
    batchNumber: m.batchNumber ?? null,
    expiryDate: m.expiryDate ?? null,
    trackingDetail: m.trackingDetail?.serials || m.trackingDetail?.lots ? m.trackingDetail : null,
    notes: m.notes ?? null,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  }).returning();
  return movement!;
}

/**
 * Moves an item's stock by `delta` and records the movement, in the caller's
 * transaction: refuses stock below zero (unless the item may go negative),
 * saves the item at its read version (or `expectedVersion`), and stores the
 * movement with its signed quantity. Serial and lot detail is the caller's,
 * worked out before. Returns the saved item and movement.
 */
export async function moveStock(tx: LocalDb, item: InventoryItem, m: Movement & { delta: number; expectedVersion?: number }) {
  const stockBefore = Number(item.currentStock ?? 0);
  const stockAfter = roundTo(stockBefore + m.delta, 3);
  if (m.delta < 0) assertStockAvailable(item, stockAfter);
  const saved = await updateVersioned(tx, inventoryItems, item, m.expectedVersion, { currentStock: stockAfter });
  return { item: saved, movement: await insertMovement(tx, item.publicId, stockBefore, stockAfter, m) };
}

/**
 * Records the stock a new item was created with (written with the item, so
 * the item itself is not saved again): the movement from no stock to its
 * current stock.
 */
export const recordOpeningStock = (tx: LocalDb, item: Pick<InventoryItem, "publicId" | "currentStock">, m: Movement) =>
  insertMovement(tx, item.publicId, 0, Number(item.currentStock ?? 0), m);
