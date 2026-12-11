// A staff member's availability on the internal schedule: time off (once or
// repeating) and working hours that replace their usual ones on some dates.
// The slot engine and the double-booking check read them through staffDay
// (src/shared/schedule.ts), as the schedule view does.
import { and, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { toOptionalString } from "../lib/normalize";
import { normalizeRecurrence } from "../../../src/shared/recurrence";
import { DATE_RE, TIME_RE, type StaffAvailability } from "../../../src/shared/schedule";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { personnel, staffAvailability, type StaffAvailabilityRow } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, softDelete, updateVersioned } from "../local/entity-store";

/** An entry as every read and save returns it: the publicId is its id. */
export function staffAvailabilityResponse(row: StaffAvailabilityRow) {
  return {
    id: row.publicId,
    personnelId: row.personnelPublicId,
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

/** The live entries, one staff member's when `personnelId` is given. */
export async function listAvailability(db: Db, personnelId?: string) {
  const rows = await db
    .select()
    .from(staffAvailability)
    .where(and(isNull(staffAvailability.deletedAt), personnelId ? eq(staffAvailability.personnelPublicId, personnelId) : undefined));
  return rows.sort((a, b) => a.startDate.localeCompare(b.startDate)).map(staffAvailabilityResponse);
}

const listStaffAvailability = defineHandler(async ({ db, args }) =>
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

const upsertStaffAvailability = defineHandler(async ({ pool, session, args }) => {
  const fields = entryFields(args);
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const person = await findLive(tx, personnel, String(args.personnelId));
    if (!person) throw new HttpError(404, "Staff member not found");
    const existing = args.id ? await findForUpsert(tx, staffAvailability, args.id, expectedVersion) : null;
    const payload = { ...fields, personnelPublicId: person.publicId };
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

const deleteStaffAvailability = defineHandler(async ({ pool, session, args }) =>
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
} satisfies RpcTable<RpcHandler>;
