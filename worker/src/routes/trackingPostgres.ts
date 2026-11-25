// shortcut: the web-era serial and lot register helpers on Postgres, kept for
// the modules still there (purchase-order receiving, customer sales, repair
// orders and the schedules' expiring-lots digest). The registers and their
// RPCs run on the business file (./tracking.ts); each caller moves to that
// module's helpers when it is ported, and the last one deletes this file.
import { and, eq, isNull } from "drizzle-orm";
import { type Db } from "../db/client";
import {
  inventoryItems,
  inventoryLots,
  inventorySerials,
  type InventoryLot,
  type InventorySerial,
} from "../db/schema";
import { allocatePublicId } from "../lib/publicIds";
import { buildCreateSyncFields, buildUpdateSyncFields } from "../lib/sync";
import { HttpError } from "../session";
import { addDays, addMonths, businessToday } from "../lib/zonedDateTime";
import { cleanLots, cleanSerials, fefoSort, itemTrackingMode, qty3, type TrackingDetail } from "./tracking";

export { itemTrackingMode, type TrackingDetail };

interface TrackedItem {
  publicId: string;
  itemName: string;
  trackingMode?: string | null;
  warrantyMonths?: number | null;
}

async function activeSerials(db: Db, orgId: string, itemPublicId: string) {
  return db
    .select()
    .from(inventorySerials)
    .where(
      and(
        eq(inventorySerials.organizationId, orgId),
        eq(inventorySerials.inventoryItemId, itemPublicId),
        isNull(inventorySerials.deletedAt),
      ),
    );
}

async function activeLots(db: Db, orgId: string, itemPublicId: string) {
  return db
    .select()
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.organizationId, orgId),
        eq(inventoryLots.inventoryItemId, itemPublicId),
        isNull(inventoryLots.deletedAt),
      ),
    );
}

// ── stock-increase: register incoming units ──────────────────────────────────

/** Strict intake for a tracked item: the caller must supply detail matching
 *  the quantity exactly. Returns the normalized detail to store on the
 *  movement. `source` labels where the units came from. */
export async function applyTrackedIncrease(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    item: TrackedItem;
    quantity: number;
    detail: TrackingDetail | undefined;
    sourceType: string;
    sourceId?: string | null;
  },
): Promise<TrackingDetail> {
  const mode = itemTrackingMode(args.item);
  if (!mode) return {};
  const now = Date.now();
  const quantity = qty3(Math.abs(args.quantity));

  if (mode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new HttpError(400, `"${args.item.itemName}" is serial-tracked — quantities must be whole units`);
    }
    const serials = cleanSerials(args.detail?.serials);
    if (serials.length !== quantity) {
      throw new HttpError(
        400,
        `"${args.item.itemName}" is serial-tracked — provide exactly ${quantity} serial number(s) (got ${serials.length})`,
      );
    }
    const existing = await activeSerials(db, args.organizationId, args.item.publicId);
    const byNumber = new Map(existing.map((s) => [s.serialNumber, s]));
    for (const serialNumber of serials) {
      const prior = byNumber.get(serialNumber);
      if (prior && prior.status === "in_stock") {
        throw new HttpError(409, `Serial ${serialNumber} is already in stock`);
      }
      if (prior) {
        // Re-entry (e.g. a return or a reversed sale): back to in_stock.
        await db
          .update(inventorySerials)
          .set({
            status: "in_stock",
            soldAt: null,
            soldRefType: null,
            soldRefId: null,
            warrantyUntil: null,
            ...buildUpdateSyncFields({ now, currentVersion: prior.version, userId: args.userId }),
          })
          .where(eq(inventorySerials.id, prior.id));
      } else {
        await db.insert(inventorySerials).values({
          organizationId: args.organizationId,
          publicId: await allocatePublicId("inventorySerials", async () => false),
          inventoryItemId: args.item.publicId,
          serialNumber,
          status: "in_stock",
          receivedAt: now,
          sourceType: args.sourceType,
          sourceId: args.sourceId ?? null,
          warrantyMonths: args.item.warrantyMonths ?? null,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId: args.userId }),
        });
      }
    }
    return { serials };
  }

  // lot mode
  const lots = cleanLots(args.detail?.lots);
  const total = qty3(lots.reduce((s, l) => s + l.quantity, 0));
  if (lots.length === 0 || total !== quantity) {
    throw new HttpError(
      400,
      `"${args.item.itemName}" is lot-tracked — provide lot allocations totalling ${quantity} (got ${total})`,
    );
  }
  const existingLots = await activeLots(db, args.organizationId, args.item.publicId);
  const byNumber = new Map(existingLots.map((l) => [l.lotNumber, l]));
  for (const alloc of lots) {
    const prior = byNumber.get(alloc.lotNumber);
    if (prior) {
      await db
        .update(inventoryLots)
        .set({
          quantityReceived: qty3(Number(prior.quantityReceived) + alloc.quantity),
          quantityRemaining: qty3(Number(prior.quantityRemaining) + alloc.quantity),
          ...(alloc.expiryDate ? { expiryDate: alloc.expiryDate } : {}),
          ...buildUpdateSyncFields({ now, currentVersion: prior.version, userId: args.userId }),
        })
        .where(eq(inventoryLots.id, prior.id));
    } else {
      await db.insert(inventoryLots).values({
        organizationId: args.organizationId,
        publicId: await allocatePublicId("inventoryLots", async () => false),
        inventoryItemId: args.item.publicId,
        lotNumber: alloc.lotNumber,
        expiryDate: alloc.expiryDate ?? null,
        quantityReceived: alloc.quantity,
        quantityRemaining: alloc.quantity,
        receivedAt: now,
        sourceType: args.sourceType,
        sourceId: args.sourceId ?? null,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId: args.userId }),
      });
    }
  }
  return { lots };
}

// ── stock-decrease: consume units ────────────────────────────────────────────

/** Consume units of a tracked item. Explicit detail is validated against the
 *  register; with `autoPick` the server picks FIFO serials / FEFO lots. The
 *  returned detail is what the movement must store. */
export async function applyTrackedDecrease(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    item: TrackedItem;
    quantity: number;
    detail: TrackingDetail | undefined;
    autoPick: boolean;
    consumeStatus: "sold" | "consumed" | "removed";
    refType?: string | null;
    refId?: string | null;
    /** The business date of a sale, which its warranty runs from. */
    today?: string;
  },
): Promise<TrackingDetail> {
  const mode = itemTrackingMode(args.item);
  if (!mode) return {};
  const now = Date.now();
  const quantity = qty3(Math.abs(args.quantity));

  if (mode === "serial") {
    if (!Number.isInteger(quantity)) {
      throw new HttpError(400, `"${args.item.itemName}" is serial-tracked — quantities must be whole units`);
    }
    const inStock = (await activeSerials(db, args.organizationId, args.item.publicId))
      .filter((s) => s.status === "in_stock")
      .sort((a, b) => a.receivedAt - b.receivedAt);
    let picked: InventorySerial[];
    const requested = cleanSerials(args.detail?.serials);
    if (requested.length > 0) {
      if (requested.length !== quantity) {
        throw new HttpError(400, `Provide exactly ${quantity} serial number(s) (got ${requested.length})`);
      }
      const byNumber = new Map(inStock.map((s) => [s.serialNumber, s]));
      picked = requested.map((serialNumber) => {
        const row = byNumber.get(serialNumber);
        if (!row) throw new HttpError(409, `Serial ${serialNumber} is not in stock`);
        return row;
      });
    } else if (args.autoPick) {
      if (inStock.length < quantity) {
        throw new HttpError(409, `Only ${inStock.length} serial(s) of "${args.item.itemName}" are in stock`);
      }
      picked = inStock.slice(0, quantity); // FIFO
    } else {
      throw new HttpError(400, `"${args.item.itemName}" is serial-tracked — pick ${quantity} serial number(s)`);
    }
    for (const row of picked) {
      const months = row.warrantyMonths ?? args.item.warrantyMonths ?? null;
      await db
        .update(inventorySerials)
        .set({
          status: args.consumeStatus,
          soldAt: now,
          soldRefType: args.refType ?? null,
          soldRefId: args.refId ?? null,
          warrantyUntil: args.consumeStatus === "sold" && months ? addMonths(args.today ?? businessToday(args), months) : null,
          ...buildUpdateSyncFields({ now, currentVersion: row.version, userId: args.userId }),
        })
        .where(eq(inventorySerials.id, row.id));
    }
    return { serials: picked.map((s) => s.serialNumber) };
  }

  // lot mode
  const lots = (await activeLots(db, args.organizationId, args.item.publicId)).filter(
    (l) => Number(l.quantityRemaining) > 0,
  );
  let allocations: Array<{ row: InventoryLot; quantity: number }>;
  const requested = cleanLots(args.detail?.lots);
  if (requested.length > 0) {
    const total = qty3(requested.reduce((s, l) => s + l.quantity, 0));
    if (total !== quantity) {
      throw new HttpError(400, `Lot allocations must total ${quantity} (got ${total})`);
    }
    const byNumber = new Map(lots.map((l) => [l.lotNumber, l]));
    allocations = requested.map((alloc) => {
      const row = byNumber.get(alloc.lotNumber);
      if (!row) throw new HttpError(409, `Lot ${alloc.lotNumber} has no remaining stock`);
      if (Number(row.quantityRemaining) < alloc.quantity) {
        throw new HttpError(409, `Lot ${alloc.lotNumber} has only ${row.quantityRemaining} remaining`);
      }
      return { row, quantity: alloc.quantity };
    });
  } else if (args.autoPick) {
    const available = qty3(lots.reduce((s, l) => s + Number(l.quantityRemaining), 0));
    if (available < quantity) {
      throw new HttpError(409, `Only ${available} of "${args.item.itemName}" remains across lots`);
    }
    allocations = [];
    let left = quantity;
    for (const row of fefoSort(lots)) {
      if (left <= 0) break;
      const take = qty3(Math.min(left, Number(row.quantityRemaining)));
      allocations.push({ row, quantity: take });
      left = qty3(left - take);
    }
  } else {
    throw new HttpError(400, `"${args.item.itemName}" is lot-tracked — allocate ${quantity} across lots`);
  }
  const now2 = Date.now();
  for (const alloc of allocations) {
    await db
      .update(inventoryLots)
      .set({
        quantityRemaining: qty3(Number(alloc.row.quantityRemaining) - alloc.quantity),
        ...buildUpdateSyncFields({ now: now2, currentVersion: alloc.row.version, userId: args.userId }),
      })
      .where(eq(inventoryLots.id, alloc.row.id));
  }
  return {
    lots: allocations.map((a) => ({
      lotNumber: a.row.lotNumber,
      quantity: a.quantity,
      expiryDate: a.row.expiryDate,
    })),
  };
}

/** Invert a previously recorded allocation (reversals): consumed detail goes
 *  back into stock, or intake detail is taken back out. */
export async function invertTrackedDetail(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    item: TrackedItem;
    detail: TrackingDetail;
    direction: "restock" | "unreceive";
    refType?: string | null;
    refId?: string | null;
  },
): Promise<void> {
  const mode = itemTrackingMode(args.item);
  if (!mode) return;
  const quantity =
    mode === "serial"
      ? (args.detail.serials ?? []).length
      : qty3((args.detail.lots ?? []).reduce((s, l) => s + l.quantity, 0));
  if (quantity <= 0) return;
  if (args.direction === "restock") {
    await applyTrackedIncrease(db, {
      organizationId: args.organizationId,
      userId: args.userId,
      item: args.item,
      quantity,
      detail: args.detail,
      sourceType: "reversal",
      sourceId: args.refId ?? null,
    });
  } else {
    await applyTrackedDecrease(db, {
      organizationId: args.organizationId,
      userId: args.userId,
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

// ── expiring-lots digest (schedules 'expiring_lots' kind) ───────────────────

export async function listExpiringLots(
  db: Db,
  orgId: string,
  withinDays: number,
  today: string,
): Promise<Array<{ itemName: string; sku: string; lotNumber: string; expiryDate: string; quantityRemaining: number; daysLeft: number }>> {
  const [lots, items] = await Promise.all([
    db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.organizationId, orgId), isNull(inventoryLots.deletedAt))),
    db
      .select({ publicId: inventoryItems.publicId, itemName: inventoryItems.itemName, sku: inventoryItems.sku })
      .from(inventoryItems)
      .where(eq(inventoryItems.organizationId, orgId)),
  ]);
  const itemById = new Map(items.map((i) => [i.publicId, i]));
  const cutoffDate = addDays(today, withinDays);
  return lots
    .filter((l) => l.expiryDate && Number(l.quantityRemaining) > 0 && l.expiryDate <= cutoffDate)
    .map((l) => ({
      itemName: itemById.get(l.inventoryItemId)?.itemName ?? l.inventoryItemId,
      sku: itemById.get(l.inventoryItemId)?.sku ?? "",
      lotNumber: l.lotNumber,
      expiryDate: l.expiryDate!,
      quantityRemaining: Number(l.quantityRemaining),
      daysLeft: Math.floor((new Date(l.expiryDate!).getTime() - new Date(today).getTime()) / 86400000),
    }))
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}
