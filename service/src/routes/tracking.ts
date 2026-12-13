// The serial and lot registers' RPCs (ADR-0002). The register engine they read
// and every stock writer moves (FIFO serials, FEFO lots, the recorded detail a
// reversal inverts) is in ../local/stock.ts.
import { and, eq, isNull } from "drizzle-orm";

import { safeNormalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import { runMutation } from "../local/mutations";
import { inventoryItems, inventorySerials, type InventoryLot, type InventorySerial } from "../local/schema";
import { activeLots, activeSerials, fefoSort, isLotExpired } from "../local/stock";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { requireRecord, updateVersioned } from "../local/entity-store";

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
    version: row.version,
  };
}

function lotResponse(row: InventoryLot, today: string) {
  return {
    id: row.publicId,
    itemId: row.inventoryItemId,
    lotNumber: row.lotNumber,
    expiryDate: row.expiryDate,
    expired: isLotExpired(row, today),
    quantityReceived: row.quantityReceived,
    quantityRemaining: row.quantityRemaining,
    receivedAt: row.receivedAt,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    notes: row.notes,
  };
}

const listSerials = defineHandler("tracking.listSerials", async ({ db, session, args }) => {
  const itemId = safeNormalizePublicId(args.itemId);
  if (!itemId) throw new HttpError(400, "An item is required");
  const status = typeof args.status === "string" && args.status ? args.status : null;
  const today = session.today;
  return activeSerials(db, itemId)
    .filter((r) => !status || r.status === status)
    .sort((a, b) => b.receivedAt - a.receivedAt)
    .map((row) => serialResponse(row, today));
});

const listLots = defineHandler("tracking.listLots", async ({ db, session, args }) => {
  const itemId = safeNormalizePublicId(args.itemId);
  if (!itemId) throw new HttpError(400, "An item is required");
  const rows = activeLots(db, itemId);
  return fefoSort(rows.filter((r) => args.includeEmpty === true || r.quantityRemaining > 0)).map((row) => lotResponse(row, session.today));
});

/** Serial search across every item — the warranty lookup ("customer walks in
 *  with a unit: is it under warranty?"). A read, though not named list/get. */
const lookupSerial = defineHandler("tracking.lookupSerial", async ({ db, session, args }) => {
  const search = (args.serialNumber ?? "").trim();
  if (!search) throw new HttpError(400, "A serial number is required");
  const rows = db
    .select()
    .from(inventorySerials)
    .where(
      and(
        eq(inventorySerials.serialNumber, search),
        isNull(inventorySerials.deletedAt),
      ),
    )
    .all();
  if (rows.length === 0) return { found: false, matches: [] };
  const items = db
    .select({ publicId: inventoryItems.publicId, itemName: inventoryItems.name, sku: inventoryItems.sku })
    .from(inventoryItems)
    .all();
  const itemById = new Map(items.map((i) => [i.publicId, i]));
  const today = session.today;
  return {
    found: true,
    matches: rows.map((r) => ({
      ...serialResponse(r, today),
      itemName: itemById.get(r.inventoryItemId)?.itemName ?? r.inventoryItemId,
      sku: itemById.get(r.inventoryItemId)?.sku ?? "",
    })),
  };
});

/** Edit a serial's warranty or notes. It never changes stock: a lost or
 *  scrapped unit leaves through a stock movement carrying its serial. */
const updateSerial = defineHandler("tracking.updateSerial", async ({ pool, session, args }) => {
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A serial is required");
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = await requireRecord(tx, inventorySerials, id, "inventory_serial", expectedVersion);
      const current = await updateVersioned(tx, inventorySerials, existing, expectedVersion, {
        ...(args.warrantyMonths !== undefined
          ? { warrantyMonths: args.warrantyMonths }
          : {}),
        ...(args.warrantyUntil !== undefined
          ? { warrantyUntil: args.warrantyUntil ? args.warrantyUntil.slice(0, 10) : null }
          : {}),
        ...(args.notes !== undefined ? { notes: (args.notes ?? "").trim() || null } : {}),
      });
      const today = session.today;
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "inventory_serial", before: existing, after: current });
      return {
        result: serialResponse(current, today),
      };
    },
  );
});

export const trackingHandlers = {
  "tracking.listSerials": listSerials,
  "tracking.listLots": listLots,
  "tracking.lookupSerial": lookupSerial,
  "tracking.updateSerial": updateSerial,
} satisfies RpcTable<RpcHandler>;
