// Staff availability on the internal schedule: time off (once or repeating)
// and working hours that replace the usual ones on some dates, each entry for
// some staff members or everyone. The slot engine and the double-booking
// check read them through staffDay (src/shared/schedule.ts), as the schedule
// view does.
import { and, inArray, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { toOptionalString } from "../lib/normalize";
import { normalizeRecurrence } from "../../../src/shared/recurrence";
import { availabilityFor, availabilityOn, DATE_RE, DEFAULT_APPOINTMENT_MINUTES, TIME_RE, toMin, type StaffAvailability } from "../../../src/shared/schedule";
import { UPCOMING_APPOINTMENT_STATUSES } from "../../../src/shared/vocabularies";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { personnel, serviceAppointments, staffAvailability, type StaffAvailabilityRow } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, softDelete, updateVersioned } from "../local/entity-store";

/** An entry as every read and save returns it: the publicId is its id. */
function staffAvailabilityResponse(row: StaffAvailabilityRow) {
  return {
    id: row.publicId,
    personnelIds: row.personnelPublicIds,
    everyone: row.everyone === true,
    kind: row.kind as StaffAvailability["kind"],
    startDate: row.startDate,
    endDate: row.endDate,
    allDay: row.allDay === true,
    startTime: row.startTime,
    endTime: row.endTime,
    recurrence: row.recurrence ?? null,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

/** The live entries, those for one staff member (theirs, shared or everyone's) when `personnelId` is given. */
export async function listAvailability(db: Db, personnelId?: string) {
  const rows = await db.select().from(staffAvailability).where(isNull(staffAvailability.deletedAt));
  return rows
    .map(staffAvailabilityResponse)
    .filter((entry) => !personnelId || availabilityFor(entry, personnelId))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

const listStaffAvailability = defineHandler("staffAvailability.listStaffAvailability", async ({ db, args }) =>
  listAvailability(db, args.personnelId ? normalizePublicId(String(args.personnelId)) : undefined));

/** The fields of a save, checked: times for anything not all day, an end after the start, a one-day repeat. */
function entryFields(args: Record<string, any>) {
  const kind = String(args.kind) as StaffAvailability["kind"];
  const recurrence = normalizeRecurrence(args.recurrence) ?? null;
  const startDate = String(args.startDate);
  // A repeat lasts one day; once, an entry may run over several.
  const endDate = recurrence ? startDate : String(args.endDate ?? startDate);
  // Working hours always have hours; time off may take the whole day.
  const allDay = kind === "off" && args.allDay === true;
  const startTime = allDay ? null : toOptionalString(args.startTime) ?? null;
  const endTime = allDay ? null : toOptionalString(args.endTime) ?? null;
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) throw new HttpError(400, "A valid date is required");
  if (endDate < startDate) throw new HttpError(400, "End date must be on or after the start date");
  if (recurrence?.until && recurrence.until < startDate) throw new HttpError(400, "Repeat end date must be after start date");
  if (!allDay) {
    if (!TIME_RE.test(startTime ?? "") || !TIME_RE.test(endTime ?? "")) throw new HttpError(400, "Start and end must be HH:MM times");
    const spans = kind === "off" && !recurrence && endDate > startDate;
    if (!spans && endTime! <= startTime!) throw new HttpError(400, "End time must be after start time");
  }
  return {
    kind,
    startDate,
    endDate,
    allDay,
    startTime,
    endTime,
    recurrence,
    notes: toOptionalString(args.notes) ?? null,
  };
}

/**
 * The staff an entry is for, none when it is for everyone. Each must be a live
 * staff member, except one the entry already names: deleting a staff member
 * leaves a shared entry naming them (undoing the delete brings them back), and
 * the entry must stay editable.
 */
async function entryStaff(db: Db, args: Record<string, any>, named: readonly string[] = []): Promise<{ personnelPublicIds: string[]; everyone: boolean }> {
  if (args.everyone === true) return { personnelPublicIds: [], everyone: true };
  const ids = [...new Set(((args.personnelIds ?? []) as unknown[]).map((id) => normalizePublicId(String(id))))];
  if (ids.length === 0) throw new HttpError(400, "Choose a staff member, or everyone");
  const added = ids.filter((id) => !named.includes(id));
  const live = await db
    .select({ publicId: personnel.publicId })
    .from(personnel)
    .where(and(inArray(personnel.publicId, added), isNull(personnel.deletedAt)));
  if (live.length !== added.length) throw new HttpError(404, "Staff member not found");
  return { personnelPublicIds: ids, everyone: false };
}

const upsertStaffAvailability = defineHandler("staffAvailability.upsertStaffAvailability", async ({ pool, session, args }) => {
  const fields = entryFields(args);
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = args.id ? await findForUpsert(tx, staffAvailability, args.id, expectedVersion) : null;
    const payload = { ...fields, ...(await entryStaff(tx, args, existing?.personnelPublicIds)) };
    let saved: StaffAvailabilityRow;
    if (existing) {
      saved = await updateVersioned(tx, staffAvailability, existing, expectedVersion, payload);
    } else {
      const now = Date.now();
      const publicId = args.id ? normalizePublicId(String(args.id)) : allocatePublicId(tx, "staffAvailability");
      await tx.insert(staffAvailability).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload });
      saved = (await findByPublicId(tx, staffAvailability, publicId))!;
    }
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "staff_availability", before: existing, after: saved }
        : { action: "create", entityType: "staff_availability", before: null, after: saved },
    );
    return { result: staffAvailabilityResponse(saved) };
  });
});

/**
 * The appointments still to come that some time off would fall on (the
 * staff it is for, on the minutes it covers), before it is saved: the
 * dialog lists them as a warning and saving still goes ahead.
 */
const listOverlappingAppointments = defineHandler("staffAvailability.listOverlappingAppointments", async ({ db, session, args }) => {
  const fields = entryFields(args);
  if (fields.kind !== "off") return [];
  const entry: StaffAvailability = {
    ...fields,
    everyone: args.everyone === true,
    personnelIds: ((args.personnelIds ?? []) as unknown[]).map((id) => normalizePublicId(String(id))),
  };
  const rows = await db.select().from(serviceAppointments).where(isNull(serviceAppointments.deletedAt));
  return rows
    .filter((row) => {
      if (!row.personnelPublicId || !availabilityFor(entry, row.personnelPublicId)) return false;
      if (!UPCOMING_APPOINTMENT_STATUSES.includes(row.status as (typeof UPCOMING_APPOINTMENT_STATUSES)[number])) return false;
      const date = row.scheduledStart.slice(0, 10);
      // A past appointment never marked done is not a clash worth warning about.
      if (date < session.today) return false;
      const covered = availabilityOn(entry, date);
      const time = row.scheduledStart.slice(11, 16);
      if (!covered || !TIME_RE.test(time)) return false;
      // shortcut: an appointment running past midnight is checked against its start day only, as the time-off check on booking does.
      const start = toMin(time);
      const endTime = row.scheduledEnd?.slice(11, 16) ?? "";
      const end = !row.scheduledEnd
        ? start + (row.durationMinutes ?? DEFAULT_APPOINTMENT_MINUTES)
        : row.scheduledEnd.slice(0, 10) > date || !TIME_RE.test(endTime) ? 24 * 60 : toMin(endTime);
      return covered.from < end && covered.to > start;
    })
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
    .map((row) => ({
      id: row.publicId,
      personnelId: row.personnelPublicId,
      customerName: row.customerName,
      scheduledStart: row.scheduledStart,
      scheduledEnd: row.scheduledEnd,
    }));
});

const deleteStaffAvailability = defineHandler("staffAvailability.deleteStaffAvailability", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, staffAvailability, {
      id: args.id,
      expectedVersion,
      what: "Closure",
      entityType: "staff_availability",
    });
    return { result: { success: true } };
  }));

export const staffAvailabilityHandlers = {
  "staffAvailability.listStaffAvailability": listStaffAvailability,
  "staffAvailability.upsertStaffAvailability": upsertStaffAvailability,
  "staffAvailability.deleteStaffAvailability": deleteStaffAvailability,
  "staffAvailability.listOverlappingAppointments": listOverlappingAppointments,
} satisfies RpcTable<RpcHandler>;
