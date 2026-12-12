// The one rule for a repair order's or rental's automatic check-in entry: it is
// open while the record holds the vehicle (an open repair order, a rental on
// rent) and closed otherwise. Every status write runs it (routes/checkInLog.ts
// followCheckIn), and so does History undo, synchronously, through the
// descriptors' recheck.
import { and, eq, isNull, sql } from "drizzle-orm";

import { ON_RENT_STATUSES, OPEN_REPAIR_ORDER_STATUSES } from "../../../src/shared/vocabularies";
import type { LocalDb } from "./database";
import { vehicleCheckIns } from "./schema";

export type CheckInRelated = { relatedEntityType: "repair_order" | "rental_agreement"; relatedId: string };

/** Whether a record in `status` holds its vehicle: a repair order still worked on, a rental whose vehicle is out. */
export const holdsVehicle = (type: CheckInRelated["relatedEntityType"], status: string): boolean =>
  (type === "repair_order" ? OPEN_REPAIR_ORDER_STATUSES : ON_RENT_STATUSES).some((open) => open === status);

export const findCheckInFor = (db: LocalDb, related: CheckInRelated) =>
  db.select().from(vehicleCheckIns).where(and(
    eq(vehicleCheckIns.relatedEntityType, related.relatedEntityType),
    eq(vehicleCheckIns.relatedId, related.relatedId),
    isNull(vehicleCheckIns.deletedAt),
  )).limit(1).get() ?? null;

/**
 * Closes the record's live entry when it no longer holds the vehicle, reopens
 * it when it does again. Returns false when the record has no live entry.
 */
export function settleCheckIn(db: LocalDb, related: CheckInRelated, holds: boolean): boolean {
  const entry = findCheckInFor(db, related);
  if (!entry) return false;
  if (holds === (entry.checkedOutAt == null)) return true;
  const now = Date.now();
  db.update(vehicleCheckIns)
    .set({ checkedOutAt: holds ? null : now, updatedAt: now, version: sql`${vehicleCheckIns.version} + 1` })
    .where(eq(vehicleCheckIns.id, entry.id))
    .run();
  return true;
}
