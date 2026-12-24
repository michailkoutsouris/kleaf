// The stock engine every writer of an item's stock shares: which way a movement
// moves stock, when stock may go below zero, when an item counts as low, the
// movement writer, and the serial/lot registers below.
//
// Unit tracking on the business file (ADR-0002): per-unit SERIALS (with
// warranty) and LOT/batch registers (with expiry + FEFO) for inventory items
// flagged with trackingMode = 'serial' | 'lot'.
//
// Enforcement model (strict, chosen explicitly):
//  - trackingMode is settable only while the item's stock is 0 — tracked
//    stock can only ENTER through movements that carry detail.
//  - DIRECT stock operations (manual movements, PO receiving, transfers)
//    REQUIRE explicit serial/lot detail — they are refused without it.
//  - INDIRECT consumption (customer-sale stock impacts, repair orders) takes
//    the units a sale line chose, else auto-picks deterministically — FIFO
//    for serials (oldest received), FEFO for lots (earliest expiry, then
//    oldest) — so the counter flow is never blocked while the registers stay
//    exact. Every movement records the allocation it carried
//    (inventory_stock_movements.tracking_detail), and reversals invert
//    exactly that recorded detail.
//  - Stock counts cannot adjust tracked items — the register is the truth.
//
// The register helpers are synchronous (better-sqlite3), so History undo
// (./reverse.ts) runs them inside its own synchronous inverse.
import { roundQuantity } from "../../../src/shared/rounding";
import { and, eq, isNull } from "drizzle-orm";

import { addMonths } from "../../../src/shared/business-dates";
import { TRACKING_CODE_MAX } from "../../../src/shared/field-limits";
import { STOCK_MOVEMENT_DIRECTION, STOCK_MOVEMENT_TYPES, type StockMovementType, type StockReferenceType, type TrackingMode } from "../../../src/shared/vocabularies";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { allocatePublicId } from "../lib/publicIds";
import { HttpError } from "../lib/rpc-error";
import { readCountrySettings, settingsRow, taxInCost } from "./business-settings";
import type { LocalDb } from "./database";
import { asEntered, versionConflict } from "./entity-store";
import { NEXT_VERSION } from "./mutations";
import { inventoryItems, inventoryItemSuppliers, inventoryLots, inventorySerials, inventoryStockMovements, createStamp, type InventoryLot, type InventorySerial } from "./schema";

type StockItem = {
  name?: string | null;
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
export function assertStockAvailable(item: StockItem, stockAfter: number, message = 'Insufficient stock for "{{item}}"') {
  if (stockAfter < 0 && !mayGoNegative(item)) throw new HttpError(409, message, { item: item.name ?? "" });
}

/**
 * An active, stock-tracked item with a reorder point (a minimum above 0) whose
 * stock is at or below it: the one low-stock rule for reminders, the window's
 * tile, badge, filter and export, and replenishment drafts. An item with no
 * minimum is never low (the window still shows it out of stock at 0).
 */
export const isLowStock = (item: StockItem) => {
  const minimum = item.minimumStock ?? 0;
  return item.isActive !== false && item.trackStock !== false && minimum > 0 && (item.currentStock ?? 0) <= minimum;
};

/** A lot is expired once its expiry date has passed while stock of it is left; reminders and the lot register share this. */
export const isLotExpired = (lot: { expiryDate: string | null; quantityRemaining: number | null }, today: string) =>
  !!lot.expiryDate && lot.expiryDate < today && (lot.quantityRemaining ?? 0) > 0;

type InventoryItem = typeof inventoryItems.$inferSelect;

/** What a stock movement records besides the stock it moved. */
type Movement = {
  movementType: StockMovementType;
  /** One of two movements that leave the stock as it was (damaged goods come back and go): it may pass below zero. */
  evenIfShort?: boolean;
  movementId?: string;
  unitCost?: number | null;
  /** `net` when `unitCost` is a delivery's real price without tax; else it is the item's typed cost. */
  costBasis?: "net" | null;
  referenceType: StockReferenceType;
  referenceId: string | null;
  notes?: string | null;
  trackingDetail?: TrackingDetail | null;
  batchNumber?: string | null;
  expiryDate?: string | null;
};

/** A movement's cost as it is kept: a typed one with the tax in it. */
export const keptCost = (db: LocalDb, item: Pick<InventoryItem, "taxGroupId">, { unitCost = null, costBasis = null }: Pick<Movement, "unitCost" | "costBasis">) =>
  ({ unitCost, costBasis, unitTax: costBasis === "net" ? null : taxInCost(readCountrySettings(settingsRow(db)), unitCost, item.taxGroupId) });

/** Records a movement of stock the caller saved on the item itself. */
export function insertMovement(tx: LocalDb, item: Pick<InventoryItem, "publicId" | "taxGroupId">, stockBefore: number, stockAfter: number, m: Movement) {
  const now = Date.now();
  return tx.insert(inventoryStockMovements).values({
    publicId: m.movementId ?? allocatePublicId(tx, "inventoryStockMovements"),
    inventoryItemId: item.publicId,
    movementType: m.movementType,
    quantity: roundQuantity(stockAfter - stockBefore),
    stockBefore,
    stockAfter,
    ...keptCost(tx, item, m),
    referenceType: m.referenceType,
    referenceId: m.referenceId,
    batchNumber: m.batchNumber ?? null,
    expiryDate: m.expiryDate ?? null,
    trackingDetail: m.trackingDetail?.serials || m.trackingDetail?.lots ? m.trackingDetail : null,
    notes: m.notes ?? null,
    ...createStamp(now),
  }).returning().get();
}

/**
 * Moves an item's stock by `delta` and records the movement, in the caller's
 * transaction: refuses stock below zero (unless the item may go negative),
 * saves the item at its read version (or `expectedVersion`), and stores the
 * movement with its signed quantity. Serial and lot detail is the caller's,
 * worked out before. Returns the saved item and movement. It runs at once: a History undo, which
 * cannot wait, moves a return's stock through it too.
 */
export function moveStock(tx: LocalDb, item: InventoryItem, m: Movement & { delta: number; expectedVersion?: number }) {
  const stockBefore = item.currentStock ?? 0;
  const stockAfter = roundQuantity(stockBefore + m.delta);
  if (m.delta < 0 && !m.evenIfShort) assertStockAvailable(item, stockAfter);
  const version = m.expectedVersion ?? item.version;
  const stored = and(eq(inventoryItems.publicId, item.publicId), isNull(inventoryItems.deletedAt));
  const saved = tx.update(inventoryItems).set({ currentStock: stockAfter, version: NEXT_VERSION, updatedAt: Date.now() }).where(and(stored, eq(inventoryItems.version, version))).returning().get();
  if (!saved) throw versionConflict(tx.select().from(inventoryItems).where(eq(inventoryItems.publicId, item.publicId)).get() ?? null, version);
  return { item: saved, movement: insertMovement(tx, item, stockBefore, stockAfter, m) };
}

/**
 * Records the stock a new item was created with (written with the item, so
 * the item itself is not saved again): the movement from no stock to its
 * current stock.
 */
export const recordOpeningStock = (tx: LocalDb, item: Pick<InventoryItem, "publicId" | "taxGroupId" | "currentStock">, m: Movement) =>
  insertMovement(tx, item, 0, item.currentStock ?? 0, m);

/** A supplier's live links to items, or to one, as they were entered. */
const supplierLinks = (db: LocalDb, supplierId: string, itemId?: string) =>
  db.select().from(inventoryItemSuppliers)
    .where(and(eq(inventoryItemSuppliers.supplierId, supplierId), itemId ? eq(inventoryItemSuppliers.inventoryItemId, itemId) : undefined, isNull(inventoryItemSuppliers.deletedAt)))
    .orderBy(asEntered).all();

/** The link that keeps what a supplier charges for an item: the first, where they have two (a piece and a box). */
export const supplierLink = (db: LocalDb, supplierId: string, itemId: string) => supplierLinks(db, supplierId, itemId)[0];

/** What a supplier charges for each item they deliver, by the item's id: their link's price, which every delivery renews. */
export function supplierPrices(db: LocalDb, supplierId: string) {
  const prices = new Map<string, number>();
  for (const { inventoryItemId, costPrice } of supplierLinks(db, supplierId)) {
    if (costPrice && !prices.has(inventoryItemId)) prices.set(inventoryItemId, costPrice);
  }
  return prices;
}

export type { TrackingMode };

/** Serial/lot allocation carried by one stock movement (stored verbatim on
 *  inventory_stock_movements.tracking_detail so reversals can invert it). */
export interface TrackingDetail {
  serials?: string[];
  lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
}

interface TrackedItem {
  publicId: string;
  name: string;
  trackingMode?: string | null;
  warrantyMonths?: number | null;
}

export function itemTrackingMode(item: { trackingMode?: string | null }): TrackingMode | null {
  return item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : null;
}

/** The detail a request carried, if any (`serials` / `lots` arguments). */
export function requestedDetail(args: Record<string, any>): TrackingDetail | undefined {
  return args.serials || args.lots ? { serials: args.serials ?? undefined, lots: args.lots ?? undefined } : undefined;
}

/** One detail for several allocations of the same item: their serials, and their lots summed by lot number. */
export function mergeTrackingDetails(details: Array<TrackingDetail | null | undefined>): TrackingDetail {
  const serials = details.flatMap((d) => d?.serials ?? []);
  const lots = new Map<string, { lotNumber: string; quantity: number; expiryDate?: string | null }>();
  for (const lot of details.flatMap((d) => d?.lots ?? [])) {
    const seen = lots.get(lot.lotNumber);
    lots.set(lot.lotNumber, seen ? { ...seen, quantity: roundQuantity(seen.quantity + lot.quantity) } : { ...lot });
  }
  return { ...(serials.length ? { serials } : {}), ...(lots.size ? { lots: [...lots.values()] } : {}) };
}

export function cleanSerials(raw: unknown): string[] {
  const list = (Array.isArray(raw) ? raw : []).map((s) => String(s ?? "").trim()).filter(Boolean);
  const unique = [...new Set(list)];
  if (unique.length !== list.length) throw new HttpError(400, "Duplicate serial numbers in the request");
  for (const s of unique) {
    if (s.length > TRACKING_CODE_MAX) {
      throw new HttpError(400, "Serial numbers must be at most {{max}} characters", { max: TRACKING_CODE_MAX });
    }
  }
  return unique;
}

export function cleanLots(raw: unknown): Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }> {
  const list = (Array.isArray(raw) ? raw : []).map((l: any) => ({
    lotNumber: String(l?.lotNumber ?? "").trim(),
    quantity: roundQuantity(Math.abs(Number(l?.quantity ?? 0))),
    expiryDate: typeof l?.expiryDate === "string" && l.expiryDate ? l.expiryDate.slice(0, 10) : null,
  }));
  const seen = new Set<string>();
  for (const l of list) {
    if (!l.lotNumber) throw new HttpError(400, "Every lot allocation needs a lot number");
    if (!(l.quantity > 0)) throw new HttpError(400, "Every lot allocation needs a positive quantity");
    if (seen.has(l.lotNumber)) throw new HttpError(400, "Lot {{lot}} appears more than once", { lot: l.lotNumber });
    seen.add(l.lotNumber);
  }
  return list;
}

/** FEFO order: earliest expiry first (null expiry last), then oldest receipt. */
export function fefoSort<T extends { expiryDate: string | null; receivedAt: number }>(lots: T[]): T[] {
  return [...lots].sort((a, b) => {
    if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate) || a.receivedAt - b.receivedAt;
    if (a.expiryDate) return -1;
    if (b.expiryDate) return 1;
    return a.receivedAt - b.receivedAt;
  });
}

export const activeSerials = (db: LocalDb, itemPublicId: string) =>
  db
    .select()
    .from(inventorySerials)
    .where(
      and(
        eq(inventorySerials.inventoryItemId, itemPublicId),
        isNull(inventorySerials.deletedAt),
      ),
    )
    .all();

export const activeLots = (db: LocalDb, itemPublicId: string) =>
  db
    .select()
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.inventoryItemId, itemPublicId),
        isNull(inventoryLots.deletedAt),
      ),
    )
    .all();

/** Strict intake for a tracked item: the caller must supply detail matching
 *  the quantity exactly. Returns the normalized detail to store on the
 *  movement. `sourceType` labels where the units came from. */
export function applyTrackedIncrease(
  db: LocalDb,
  args: {
    item: TrackedItem;
    quantity: number;
    detail: TrackingDetail | undefined;
    sourceType: StockReferenceType;
    sourceId?: string | null;
    /** Units that were here before come back: a lot then holds more, but did not receive more. */
    comingBack?: boolean;
  },
): TrackingDetail {
  const mode = itemTrackingMode(args.item);
  if (!mode) return {};
  const now = Date.now();
  const quantity = roundQuantity(Math.abs(args.quantity));

  if (mode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new HttpError(400, '"{{item}}" is serial-tracked: quantities must be whole units', { item: args.item.name });
    }
    const serials = cleanSerials(args.detail?.serials);
    if (serials.length !== quantity) {
      throw new HttpError(400, '"{{item}}" is serial-tracked: give {{count}} serial numbers ({{given}} given)', {
        item: args.item.name,
        count: quantity,
        given: serials.length,
      });
    }
    const byNumber = new Map(activeSerials(db, args.item.publicId).map((s) => [s.serialNumber, s]));
    for (const serialNumber of serials) {
      const prior = byNumber.get(serialNumber);
      if (prior && prior.status === "in_stock") {
        throw new HttpError(409, "Serial {{serial}} is already in stock", { serial: serialNumber });
      }
      if (prior) {
        // Re-entry (e.g. a return or a reversed sale): back to in_stock.
        db.update(inventorySerials)
          .set({
            status: "in_stock",
            soldAt: null,
            soldRefType: null,
            soldRefId: null,
            warrantyUntil: null,
            version: NEXT_VERSION, updatedAt: now,
          })
          .where(eq(inventorySerials.id, prior.id))
          .run();
      } else {
        db.insert(inventorySerials)
          .values({
            publicId: allocatePublicId(db, "inventorySerials"),
            inventoryItemId: args.item.publicId,
            serialNumber,
            status: "in_stock",
            receivedAt: now,
            sourceType: args.sourceType,
            sourceId: args.sourceId ?? null,
            warrantyMonths: args.item.warrantyMonths ?? null,
            ...createStamp(now),
          })
          .run();
      }
    }
    return { serials };
  }

  const lots = cleanLots(args.detail?.lots);
  const total = roundQuantity(lots.reduce((s, l) => s + l.quantity, 0));
  if (lots.length === 0 || total !== quantity) {
    throw new HttpError(400, '"{{item}}" is lot-tracked: lot allocations must total {{quantity}} ({{total}} given)', {
      item: args.item.name,
      quantity,
      total,
    });
  }
  const byNumber = new Map(activeLots(db, args.item.publicId).map((l) => [l.lotNumber, l]));
  for (const alloc of lots) {
    const prior = byNumber.get(alloc.lotNumber);
    if (prior) {
      db.update(inventoryLots)
        .set({
          ...(args.comingBack ? {} : { quantityReceived: roundQuantity(prior.quantityReceived + alloc.quantity) }),
          quantityRemaining: roundQuantity(prior.quantityRemaining + alloc.quantity),
          ...(alloc.expiryDate ? { expiryDate: alloc.expiryDate } : {}),
          version: NEXT_VERSION, updatedAt: now,
        })
        .where(eq(inventoryLots.id, prior.id))
        .run();
    } else {
      db.insert(inventoryLots)
        .values({
          publicId: allocatePublicId(db, "inventoryLots"),
          inventoryItemId: args.item.publicId,
          lotNumber: alloc.lotNumber,
          expiryDate: alloc.expiryDate ?? null,
          quantityReceived: alloc.quantity,
          quantityRemaining: alloc.quantity,
          receivedAt: now,
          sourceType: args.sourceType,
          sourceId: args.sourceId ?? null,
          ...createStamp(now),
        })
        .run();
    }
  }
  return { lots };
}

/** Consume units of a tracked item. Explicit detail is validated against the
 *  register; with `autoPick` the server picks FIFO serials / FEFO lots. The
 *  returned detail is what the movement must store. */
export function applyTrackedDecrease(
  db: LocalDb,
  args: {
    item: TrackedItem;
    quantity: number;
    detail: TrackingDetail | undefined;
    autoPick: boolean;
    consumeStatus: "sold" | "consumed" | "removed";
    refType?: string | null;
    refId?: string | null;
    /** The business date a sale's warranty runs from (needed for "sold" only). */
    today?: string;
  },
): TrackingDetail {
  const mode = itemTrackingMode(args.item);
  if (!mode) return {};
  const now = Date.now();
  const quantity = roundQuantity(Math.abs(args.quantity));

  if (mode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new HttpError(400, '"{{item}}" is serial-tracked: quantities must be whole units', { item: args.item.name });
    }
    const inStock = activeSerials(db, args.item.publicId)
      .filter((s) => s.status === "in_stock")
      .sort((a, b) => a.receivedAt - b.receivedAt);
    let picked: InventorySerial[];
    const requested = cleanSerials(args.detail?.serials);
    if (requested.length > 0) {
      if (requested.length !== quantity) {
        throw new HttpError(400, "Give {{count}} serial numbers ({{given}} given)", { count: quantity, given: requested.length });
      }
      const byNumber = new Map(inStock.map((s) => [s.serialNumber, s]));
      picked = requested.map((serialNumber) => {
        const row = byNumber.get(serialNumber);
        if (!row) throw new HttpError(409, "Serial {{serial}} is not in stock", { serial: serialNumber });
        return row;
      });
    } else if (args.autoPick) {
      if (inStock.length < quantity) {
        throw new HttpError(409, 'Only {{count}} serials of "{{item}}" are in stock', { count: inStock.length, item: args.item.name });
      }
      picked = inStock.slice(0, quantity); // FIFO
    } else {
      throw new HttpError(400, '"{{item}}" is serial-tracked: pick {{count}} serial numbers', { item: args.item.name, count: quantity });
    }
    for (const row of picked) {
      const months = row.warrantyMonths ?? args.item.warrantyMonths ?? null;
      db.update(inventorySerials)
        .set({
          status: args.consumeStatus,
          soldAt: now,
          soldRefType: args.refType ?? null,
          soldRefId: args.refId ?? null,
          warrantyUntil: args.consumeStatus === "sold" && months && args.today ? addMonths(args.today, months) : null,
          version: NEXT_VERSION, updatedAt: now,
        })
        .where(eq(inventorySerials.id, row.id))
        .run();
    }
    return { serials: picked.map((s) => s.serialNumber) };
  }

  const lots = activeLots(db, args.item.publicId).filter((l) => l.quantityRemaining > 0);
  let allocations: Array<{ row: InventoryLot; quantity: number }>;
  const requested = cleanLots(args.detail?.lots);
  if (requested.length > 0) {
    const total = roundQuantity(requested.reduce((s, l) => s + l.quantity, 0));
    if (total !== quantity) {
      throw new HttpError(400, "Lot allocations must total {{quantity}} ({{total}} given)", { quantity, total });
    }
    const byNumber = new Map(lots.map((l) => [l.lotNumber, l]));
    allocations = requested.map((alloc) => {
      const row = byNumber.get(alloc.lotNumber);
      if (!row) throw new HttpError(409, "Lot {{lot}} has no stock left", { lot: alloc.lotNumber });
      if (row.quantityRemaining < alloc.quantity) {
        throw new HttpError(409, "Lot {{lot}} has only {{quantity}} left", { lot: alloc.lotNumber, quantity: row.quantityRemaining });
      }
      return { row, quantity: alloc.quantity };
    });
  } else if (args.autoPick) {
    const available = roundQuantity(lots.reduce((s, l) => s + l.quantityRemaining, 0));
    if (available < quantity) {
      throw new HttpError(409, 'Only {{quantity}} of "{{item}}" is left across its lots', { quantity: available, item: args.item.name });
    }
    allocations = [];
    let left = quantity;
    for (const row of fefoSort(lots)) {
      if (left <= 0) break;
      const take = roundQuantity(Math.min(left, row.quantityRemaining));
      allocations.push({ row, quantity: take });
      left = roundQuantity(left - take);
    }
  } else {
    throw new HttpError(400, '"{{item}}" is lot-tracked: allocate {{quantity}} across its lots', { item: args.item.name, quantity });
  }
  for (const alloc of allocations) {
    db.update(inventoryLots)
      .set({
        quantityRemaining: roundQuantity(alloc.row.quantityRemaining - alloc.quantity),
        version: NEXT_VERSION, updatedAt: now,
      })
      .where(eq(inventoryLots.id, alloc.row.id))
      .run();
  }
  return {
    lots: allocations.map((a) => ({ lotNumber: a.row.lotNumber, quantity: a.quantity, expiryDate: a.row.expiryDate })),
  };
}

/** Invert a previously recorded allocation (reversals): consumed detail goes
 *  back into stock, or intake detail is taken back out. */
export function invertTrackedDetail(
  db: LocalDb,
  args: {
    item: TrackedItem;
    detail: TrackingDetail;
    direction: "restock" | "unreceive";
    refType?: string | null;
    refId?: string | null;
  },
): void {
  const mode = itemTrackingMode(args.item);
  if (!mode) return;
  const quantity =
    mode === "serial"
      ? (args.detail.serials ?? []).length
      : roundQuantity((args.detail.lots ?? []).reduce((s, l) => s + l.quantity, 0));
  if (quantity <= 0) return;
  if (args.direction === "restock") {
    applyTrackedIncrease(db, {
      item: args.item,
      quantity,
      detail: args.detail,
      sourceType: "reversal",
      sourceId: args.refId ?? null,
      comingBack: true,
    });
  } else {
    applyTrackedDecrease(db, {
      item: args.item,
      quantity,
      detail: args.detail,
      autoPick: false,
      consumeStatus: "removed",
      refType: args.refType ?? "reversal",
      refId: args.refId ?? null,
    });
  }
}

/** Move register entries to a sibling item (inter-location transfers). */
export function transferTracked(
  db: LocalDb,
  args: {
    sourceItem: TrackedItem;
    destItem: TrackedItem;
    quantity: number;
    detail: TrackingDetail | undefined;
    refId?: string | null;
  },
): TrackingDetail {
  if (!itemTrackingMode(args.sourceItem)) return {};
  // Consume at the source with the explicit detail (strict), then register the
  // exact same units at the destination.
  const consumed = applyTrackedDecrease(db, {
    item: args.sourceItem,
    quantity: args.quantity,
    detail: args.detail,
    autoPick: false,
    consumeStatus: "removed",
    refType: "transfer",
    refId: args.refId ?? null,
  });
  applyTrackedIncrease(db, {
    item: args.destItem,
    quantity: args.quantity,
    detail: consumed,
    sourceType: "transfer",
    sourceId: args.refId ?? null,
  });
  return consumed;
}
