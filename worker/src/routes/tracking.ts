// Unit tracking (Tier 1, full scope): per-unit SERIALS (with warranty) and
// LOT/batch registers (with expiry + FEFO) for inventory items flagged with
// trackingMode = 'serial' | 'lot'.
//
// Enforcement model (strict, chosen explicitly):
//  - trackingMode is settable only while the item's stock is 0 — tracked
//    stock can only ENTER through movements that carry detail.
//  - DIRECT stock operations (manual movements, PO receiving, transfers)
//    REQUIRE explicit serial/lot detail — the server rejects them without it.
//  - INDIRECT consumption (customer-sale stock impacts, repair orders) is
//    auto-picked deterministically — FIFO for serials (oldest received),
//    FEFO for lots (earliest expiry, then oldest) — so the counter flow is
//    never blocked while the registers stay exact. Every movement records
//    the allocation it carried (inventory_stock_movements.trackingDetail),
//    and reversals invert exactly that recorded detail.
//  - Stock counts cannot adjust tracked items — the register is the truth.
import { and, asc, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  inventoryItems,
  inventoryLots,
  inventorySerials,
  type InventoryLot,
  type InventorySerial,
} from "../db/schema";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
  buildUpdateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";
import { addDays, addMonths, businessToday } from "../lib/zonedDateTime";

export type TrackingMode = "serial" | "lot";

/** Serial/lot allocation carried by one stock movement (stored verbatim on
 *  inventory_stock_movements.trackingDetail so reversals can invert it). */
export interface TrackingDetail {
  serials?: string[];
  lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
}

interface TrackedItem {
  publicId: string;
  itemName: string;
  trackingMode?: string | null;
  warrantyMonths?: number | null;
}

const qty3 = (v: number) => Math.round(v * 1000) / 1000;

export function itemTrackingMode(item: { trackingMode?: string | null }): TrackingMode | null {
  return item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : null;
}

function cleanSerials(raw: unknown): string[] {
  const list = (Array.isArray(raw) ? raw : [])
    .map((s) => String(s ?? "").trim())
    .filter(Boolean);
  const unique = [...new Set(list)];
  if (unique.length !== list.length) throw new HttpError(400, "Duplicate serial numbers in the request");
  for (const s of unique) {
    if (s.length > 120) throw new HttpError(400, "Serial numbers must be at most 120 characters");
  }
  return unique;
}

function cleanLots(raw: unknown): Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }> {
  const list = (Array.isArray(raw) ? raw : []).map((l: any) => ({
    lotNumber: String(l?.lotNumber ?? "").trim(),
    quantity: qty3(Math.abs(Number(l?.quantity ?? 0))),
    expiryDate: typeof l?.expiryDate === "string" && l.expiryDate ? l.expiryDate.slice(0, 10) : null,
  }));
  const seen = new Set<string>();
  for (const l of list) {
    if (!l.lotNumber) throw new HttpError(400, "Every lot allocation needs a lot number");
    if (!(l.quantity > 0)) throw new HttpError(400, "Every lot allocation needs a positive quantity");
    if (seen.has(l.lotNumber)) throw new HttpError(400, `Duplicate lot in the request: ${l.lotNumber}`);
    seen.add(l.lotNumber);
  }
  return list;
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

/** FEFO order: earliest expiry first (null expiry last), then oldest receipt. */
export function fefoSort<T extends { expiryDate: string | null; receivedAt: number }>(lots: T[]): T[] {
  return [...lots].sort((a, b) => {
    if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate) || a.receivedAt - b.receivedAt;
    if (a.expiryDate) return -1;
    if (b.expiryDate) return 1;
    return a.receivedAt - b.receivedAt;
  });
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

/** Move register entries to a sibling item (inter-location transfers). */
export async function transferTracked(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    sourceItem: TrackedItem;
    destItem: TrackedItem;
    quantity: number;
    detail: TrackingDetail | undefined;
    refId?: string | null;
  },
): Promise<TrackingDetail> {
  const mode = itemTrackingMode(args.sourceItem);
  if (!mode) return {};
  // Consume at the source with the explicit detail (strict), then register the
  // exact same units at the destination.
  const consumed = await applyTrackedDecrease(db, {
    organizationId: args.organizationId,
    userId: args.userId,
    item: args.sourceItem,
    quantity: args.quantity,
    detail: args.detail,
    autoPick: false,
    consumeStatus: "removed",
    refType: "transfer",
    refId: args.refId ?? null,
  });
  await applyTrackedIncrease(db, {
    organizationId: args.organizationId,
    userId: args.userId,
    item: args.destItem,
    quantity: args.quantity,
    detail: consumed,
    sourceType: "transfer",
    sourceId: args.refId ?? null,
  });
  return consumed;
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

// ── RPC handlers ─────────────────────────────────────────────────────────────

function serialResponse(row: InventorySerial, today: string) {
  return {
    id: row.publicId,
    itemId: row.inventoryItemId,
    serialNumber: row.serialNumber,
    status: row.status,
    receivedAt: row.receivedAt,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    soldAt: row.soldAt,
    soldRefType: row.soldRefType,
    soldRefId: row.soldRefId,
    warrantyMonths: row.warrantyMonths,
    warrantyUntil: row.warrantyUntil,
    warrantyActive: row.warrantyUntil ? row.warrantyUntil >= today : null,
    notes: row.notes,
  };
}

function lotResponse(row: InventoryLot) {
  return {
    id: row.publicId,
    itemId: row.inventoryItemId,
    lotNumber: row.lotNumber,
    expiryDate: row.expiryDate,
    quantityReceived: Number(row.quantityReceived),
    quantityRemaining: Number(row.quantityRemaining),
    receivedAt: row.receivedAt,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    notes: row.notes,
  };
}

const listSerials: RpcHandler = async ({ db, session, args }) => {
  const itemId = safeNormalizePublicId(args.itemId);
  if (!itemId) throw new HttpError(400, "An item is required");
  const rows = await activeSerials(db, session.organizationId, itemId);
  const status = typeof args.status === "string" && args.status ? String(args.status) : null;
  return rows
    .filter((r) => !status || r.status === status)
    .sort((a, b) => b.receivedAt - a.receivedAt)
    .map((row) => serialResponse(row, businessToday(session)));
};

const listLots: RpcHandler = async ({ db, session, args }) => {
  const itemId = safeNormalizePublicId(args.itemId);
  if (!itemId) throw new HttpError(400, "An item is required");
  const rows = await activeLots(db, session.organizationId, itemId);
  const includeEmpty = args.includeEmpty === true;
  return fefoSort(rows.filter((r) => includeEmpty || Number(r.quantityRemaining) > 0)).map(lotResponse);
};

/** Org-wide serial search — the warranty lookup ("customer walks in with a
 *  unit: is it under warranty?"). */
const lookupSerial: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const search = String(args.serialNumber ?? "").trim();
  if (!search) throw new HttpError(400, "A serial number is required");
  const rows = await db
    .select()
    .from(inventorySerials)
    .where(
      and(
        eq(inventorySerials.organizationId, orgId),
        eq(inventorySerials.serialNumber, search),
        isNull(inventorySerials.deletedAt),
      ),
    );
  if (rows.length === 0) return { found: false, matches: [] };
  const itemRows = await db
    .select({ publicId: inventoryItems.publicId, itemName: inventoryItems.itemName, sku: inventoryItems.sku })
    .from(inventoryItems)
    .where(eq(inventoryItems.organizationId, orgId));
  const itemById = new Map(itemRows.map((i) => [i.publicId, i]));
  return {
    found: true,
    matches: rows.map((r) => ({
      ...serialResponse(r, businessToday(session)),
      itemName: itemById.get(r.inventoryItemId)?.itemName ?? r.inventoryItemId,
      sku: itemById.get(r.inventoryItemId)?.sku ?? "",
    })),
  };
};

/** Edit a serial's warranty/notes, or mark a lost/scrapped unit removed
 *  (editor+; removal also decrements the item's stock via a movement created
 *  by the CLIENT calling inventory.createStockMovement with the serial —
 *  this handler only edits metadata and never changes stock). */
const updateSerial: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A serial is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "tracking.updateSerial",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "inventory_serials", publicId: id },
        ]);
        const loadCurrent = async () =>
          (
            await tx
              .select()
              .from(inventorySerials)
              .where(
                and(
                  eq(inventorySerials.organizationId, orgId),
                  eq(inventorySerials.publicId, id),
                ),
              )
              .limit(1)
          )[0] ?? null;
        const existing = await loadCurrent();
        if (!existing || existing.deletedAt != null) {
          throw new HttpError(404, "Serial not found");
        }
        const updated = await tx
          .update(inventorySerials)
          .set({
            ...(args.warrantyMonths !== undefined
              ? {
                  warrantyMonths:
                    args.warrantyMonths == null
                      ? null
                      : Math.max(0, Math.trunc(Number(args.warrantyMonths))),
                }
              : {}),
            ...(args.warrantyUntil !== undefined
              ? {
                  warrantyUntil: args.warrantyUntil
                    ? String(args.warrantyUntil).slice(0, 10)
                    : null,
                }
              : {}),
            ...(args.notes !== undefined
              ? { notes: String(args.notes ?? "").trim() || null }
              : {}),
            version: atomicVersionIncrement(inventorySerials.version),
            updatedAt: Date.now(),
            updatedByUserId: userId,
          })
          .where(
            expectedVersion == null
              ? and(
                  eq(inventorySerials.id, existing.id),
                  eq(inventorySerials.organizationId, orgId),
                  isNull(inventorySerials.deletedAt),
                )
              : and(
                  eq(inventorySerials.id, existing.id),
                  eq(inventorySerials.organizationId, orgId),
                  eq(inventorySerials.version, expectedVersion),
                  isNull(inventorySerials.deletedAt),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent,
            safeCurrent: (row) => ({
              ...serialResponse(row, businessToday(session)),
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        const current = (await loadCurrent())!;
        return {
          result: serialResponse(current, businessToday(session)),
          entityKinds: ["inventorySerials"],
          touchedSyncIds: [String(current.syncId ?? current.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const trackingHandlers: Record<string, RpcHandler> = {
  "tracking.listSerials": listSerials,
  "tracking.listLots": listLots,
  "tracking.lookupSerial": lookupSerial,
  "tracking.updateSerial": updateSerial,
};

export const trackingMutations = ["tracking.updateSerial"];
