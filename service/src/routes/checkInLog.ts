// The vehicle check-in log on the business file: a vehicle's arrival and
// departure. With the automatic-entries setting on (settings.data
// vehicleCheckInLog, seeded by the country preset), a repair order or a rental
// keeps an entry open while it holds the vehicle (followCheckIn); walk-ins are
// added by hand. It never transmits anything.
import { and, desc, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { vehicleCheckIns, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, requireRecord, softDelete, updateVersioned, withId } from "../local/entity-store";
import { readSettings } from "../local/business-settings";
import { holdsVehicle, settleCheckIn, type CheckInRelated } from "../local/checkIns";

/** Whether records open check-in entries on their own, as the business country's preset seeded it. */
async function autoEntriesOn(db: Db) {
  return (await readSettings(db)).vehicleCheckInLog.autoEntries === true;
}

async function insertEntry(db: Db, values: Omit<typeof vehicleCheckIns.$inferInsert, "publicId" | "createdAt" | "updatedAt"> & { publicId?: string }) {
  const now = Date.now();
  const publicId = values.publicId ?? allocatePublicId(db, "vehicleCheckIns");
  await db.insert(vehicleCheckIns).values({
    ...values,
    publicId,
    ...createStamp(now),
    vehiclePlate: values.vehiclePlate.trim().toUpperCase(),
  });
  return (await findByPublicId(db, vehicleCheckIns, publicId))!;
}

/**
 * Brings a repair order's or rental's automatic entry in line with its status
 * (local/checkIns.ts): closed once the record lets the vehicle go, reopened if
 * it holds it again, and opened when it first holds it while the setting is
 * on and the vehicle has a plate. One live entry per record; the record's own
 * History entry covers it. Every status write of both records runs it.
 */
export async function followCheckIn(
  db: Db,
  record: CheckInRelated & {
    status: string;
    vehicle: { publicId: string; licensePlate: string | null } | null;
    customerId: string | null;
  },
) {
  const holds = holdsVehicle(record.relatedEntityType, record.status);
  const related = { relatedEntityType: record.relatedEntityType, relatedId: record.relatedId };
  if (settleCheckIn(db, related, holds) || !holds) return;
  const plate = record.vehicle?.licensePlate?.trim();
  if (!plate || !(await autoEntriesOn(db))) return;
  await insertEntry(db, {
    vehiclePlate: plate,
    vehicleId: record.vehicle!.publicId,
    customerId: record.customerId,
    entryType: record.relatedEntityType === "repair_order" ? "service" : "rental",
    checkedInAt: Date.now(),
    ...related,
  });
}


const listEntries = defineHandler("checkInLog.listEntries", async ({ db, args }) => {
  const rows = await db.select().from(vehicleCheckIns)
    .where(and(isNull(vehicleCheckIns.deletedAt)))
    .orderBy(desc(vehicleCheckIns.checkedInAt));
  // A register: every entry unless the caller asks for fewer.
  return rows.slice(0, args.limit).map(withId);
});

/** A walk-in (a wash, parking, anything else) or a missed automatic entry. */
const addEntry = defineHandler("checkInLog.addEntry", async ({ pool, session, args }) => {
  const plate: string = args.vehiclePlate;
  const notes = typeof args.notes === "string" && args.notes.trim() ? args.notes.trim() : null;
  return runMutation({ pool, args }, async ({ tx }) => {
    const requestedId = args.id ? normalizePublicId(args.id) : null;
    const existing = await findByPublicId(tx, vehicleCheckIns, requestedId);
    if (existing) {
      if (existing.deletedAt != null || existing.vehiclePlate !== plate.toUpperCase() || existing.entryType !== args.entryType || (existing.notes ?? null) !== notes) {
        throw new HttpError(409, "This check-in entry ID already belongs to different data");
      }
      return { result: withId(existing) };
    }
    const created = await insertEntry(tx, {
      publicId: requestedId ?? undefined,
      vehiclePlate: plate,
      entryType: args.entryType,
      checkedInAt: typeof args.checkedInAt === "number" ? args.checkedInAt : Date.now(),
      notes,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "vehicle_check_in", before: null, after: created });
    return { result: withId(created) };
  });
});

/** Records the vehicle's departure; an entry already closed keeps its time. */
const closeEntry = defineHandler("checkInLog.closeEntry", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const entry = await requireRecord(tx, vehicleCheckIns, args.id, "vehicle_check_in", expectedVersion);
    if (entry.checkedOutAt != null) return { result: withId(entry) };
    const closed = await updateVersioned(tx, vehicleCheckIns, entry, expectedVersion, { checkedOutAt: Date.now() });
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle_check_in", before: entry, after: closed });
    return { result: withId(closed) };
  }));

const deleteEntry = defineHandler("checkInLog.deleteEntry", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, vehicleCheckIns, {
      id: args.id,
      expectedVersion,
      entityType: "vehicle_check_in",
    });
    return { result: { success: true } };
  }));

export const checkInLogHandlers = {
  "checkInLog.listEntries": listEntries,
  "checkInLog.addEntry": addEntry,
  "checkInLog.closeEntry": closeEntry,
  "checkInLog.deleteEntry": deleteEntry,
} satisfies RpcTable<RpcHandler>;
