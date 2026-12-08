// The vehicle check-in log on the business file: a vehicle's arrival and
// departure. With the automatic-entries setting on (settings.data
// vehicleCheckInLog, seeded by the country preset), creating a repair order or
// a rental opens an entry and completing it closes it; walk-ins are added by hand. It
// replaces the web-era digital client registry and never transmits anything.
import { and, desc, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { settings, vehicleCheckIns } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler, LocalSession } from "./types";

type Entry = typeof vehicleCheckIns.$inferSelect;
type RelatedRecord = { relatedEntityType: "repair_order" | "rental_agreement"; relatedPublicId: string };

const entryResponse = (row: Entry) => ({ ...row, id: row.publicId });

async function findEntry(db: Db, id: unknown): Promise<Entry | null> {
  const publicId = safeNormalizePublicId(id);
  if (!publicId) return null;
  const [row] = await db.select().from(vehicleCheckIns)
    .where(and(eq(vehicleCheckIns.publicId, publicId))).limit(1);
  return row ?? null;
}

async function findLiveRelated(db: Db, related: RelatedRecord) {
  const [row] = await db.select().from(vehicleCheckIns).where(and(
    eq(vehicleCheckIns.relatedEntityType, related.relatedEntityType),
    eq(vehicleCheckIns.relatedPublicId, related.relatedPublicId),
    isNull(vehicleCheckIns.deletedAt),
  )).limit(1);
  return row ?? null;
}

/** Whether records open check-in entries on their own (off in a business file from before the setting). */
async function autoEntriesOn(db: Db) {
  const [row] = await db.select({ data: settings.data }).from(settings).limit(1);
  return (row?.data as { vehicleCheckInLog?: { autoEntries?: unknown } } | null)?.vehicleCheckInLog?.autoEntries === true;
}

async function insertEntry(db: Db, values: Omit<typeof vehicleCheckIns.$inferInsert, "publicId" | "createdAt"> & { publicId?: string }) {
  const now = Date.now();
  const publicId = values.publicId ?? await allocatePublicId("vehicleCheckIns", async (c) => (await findEntry(db, c)) != null);
  await db.insert(vehicleCheckIns).values({
    ...values,
    publicId,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
    vehiclePlate: values.vehiclePlate.trim().toUpperCase(),
  });
  return (await findEntry(db, publicId))!;
}

/**
 * Opens the automatic entry of a business record (a repair order's or rental's create),
 * while the setting is on and the vehicle has a plate. One live entry per
 * record. The record's own History entry covers it.
 */
export async function openCheckInFor(
  db: Db,
  session: LocalSession,
  args: RelatedRecord & { vehiclePlate: string | null | undefined; vehiclePublicId: string; customerPublicId: string | null; entryType: "service" | "rental" },
) {
  const plate = args.vehiclePlate?.trim();
  if (!plate || !(await autoEntriesOn(db))) return;
  if (await findLiveRelated(db, args)) return;
  await insertEntry(db, {
    vehiclePlate: plate,
    vehiclePublicId: args.vehiclePublicId,
    customerPublicId: args.customerPublicId,
    entryType: args.entryType,
    checkedInAt: Date.now(),
    relatedEntityType: args.relatedEntityType,
    relatedPublicId: args.relatedPublicId,
  });
}

/** Closes the open entry of a business record (a repair order's or rental's completion), whatever the setting is now. */
export async function closeCheckInFor(db: Db, session: LocalSession, related: RelatedRecord) {
  const entry = await findLiveRelated(db, related);
  if (!entry || entry.checkedOutAt != null) return;
  const now = Date.now();
  await db.update(vehicleCheckIns).set({
    checkedOutAt: now,
    updatedAt: now,
    version: atomicVersionIncrement(vehicleCheckIns.version),
  }).where(and(eq(vehicleCheckIns.id, entry.id), isNull(vehicleCheckIns.checkedOutAt)));
}

const mutation = (operationName: string, args: Record<string, any>) => ({
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  versionPolicy: "optional" as const,
});


/** A version-checked change of one live entry, logged to History. */
async function updateEntry(db: Db, session: LocalSession, args: Record<string, any>, entry: Entry, expectedVersion: number | undefined, set: Partial<Entry>) {
  const rows = await db.update(vehicleCheckIns).set({
    ...set,
    updatedAt: Date.now(),
    version: atomicVersionIncrement(vehicleCheckIns.version),
  }).where(and(
    eq(vehicleCheckIns.id, entry.id),
    isNull(vehicleCheckIns.deletedAt),
    ...(expectedVersion == null ? [] : [eq(vehicleCheckIns.version, expectedVersion)]),
  )).returning();
  const updated = expectedVersion == null ? rows[0]! : await resolveConditionalWrite({
    updated: rows,
    expectedVersion,
    loadCurrent: () => findEntry(db, entry.publicId),
    safeCurrent: entryResponse,
  });
  await logEntityActivity({ db, session, args }, { action: set.deletedAt ? "delete" : "update", entityType: "vehicle_check_in", before: entry, after: set.deletedAt ? null : updated });
  return updated;
}

const listEntries: RpcHandler = async ({ db, session, args }) => {
  const rows = await db.select().from(vehicleCheckIns)
    .where(and(isNull(vehicleCheckIns.deletedAt)))
    .orderBy(desc(vehicleCheckIns.checkedInAt))
    .limit(Math.min(Number(args.limit ?? 500), 1000));
  return rows.map(entryResponse);
};

/** A walk-in (a wash, parking, anything else) or a missed automatic entry. */
const addEntry: RpcHandler = async ({ pool, session, args }) => {
  const plate = String(args.vehiclePlate ?? "").trim();
  if (!plate) throw new HttpError(400, "Vehicle plate is required");
  const notes = typeof args.notes === "string" && args.notes.trim() ? args.notes.trim() : null;
  return runMutation({ pool, ...mutation("checkInLog.addEntry", args) }, async ({ tx }) => {
    const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
    const existing = requestedId ? await findEntry(tx, requestedId) : null;
    if (existing) {
      if (existing.deletedAt != null || existing.vehiclePlate !== plate.toUpperCase() || existing.entryType !== args.entryType || (existing.notes ?? null) !== notes) {
        throw new HttpError(409, "This check-in entry ID already belongs to different data");
      }
      return { result: entryResponse(existing) };
    }
    const created = await insertEntry(tx, {
      publicId: requestedId ?? undefined,
      vehiclePlate: plate,
      entryType: String(args.entryType),
      checkedInAt: typeof args.checkedInAt === "number" ? args.checkedInAt : Date.now(),
      notes,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "vehicle_check_in", before: null, after: created });
    return { result: entryResponse(created) };
  });
};

/** Records the vehicle's departure; an entry already closed keeps its time. */
const closeEntry: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("checkInLog.closeEntry", args) }, async ({ tx, expectedVersion }) => {
    const entry = await findEntry(tx, args.id);
    if (!entry || entry.deletedAt != null) throw new HttpError(404, "Check-in entry not found");
    const closed = entry.checkedOutAt != null
      ? entry
      : await updateEntry(tx, session, args, entry, expectedVersion, { checkedOutAt: Date.now() });
    return { result: entryResponse(closed) };
  });

const deleteEntry: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("checkInLog.deleteEntry", args) }, async ({ tx, expectedVersion }) => {
    const entry = await findEntry(tx, args.id);
    if (!entry) throw new HttpError(404, "Check-in entry not found");
    if (entry.deletedAt == null) {
      await updateEntry(tx, session, args, entry, expectedVersion, { deletedAt: Date.now() });
    }
    return { result: { success: true } };
  });

export const checkInLogHandlers: Record<string, RpcHandler> = {
  "checkInLog.listEntries": listEntries,
  "checkInLog.addEntry": addEntry,
  "checkInLog.closeEntry": closeEntry,
  "checkInLog.deleteEntry": deleteEntry,
};

export const checkInLogMutations = ["checkInLog.addEntry", "checkInLog.closeEntry", "checkInLog.deleteEntry"];
