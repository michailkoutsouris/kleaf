// Worked shifts on the business file, with their hours computed on save
// (start to end minus the break; an end past midnight rolls to the next day).
// They feed the accountant export's staff hours; full payroll is a non-goal.
import { roundTo } from "../../../src/shared/rounding";
import { and, gte, isNull, lte } from "drizzle-orm";

import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { DATE_RE } from "../../../src/shared/business-dates";
import { SHIFT_BREAK_MINUTES, toMin } from "../../../src/shared/schedule";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { personnel, workShifts, type WorkShift, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, softDelete, updateVersioned, recordNotFound } from "../local/entity-store";

/** Worked hours from HH:MM..HH:MM minus break; overnight shifts roll over. */
export function computeShiftHours(startTime: string, endTime: string, breakMinutes: number): number {
  let minutes = toMin(endTime) - toMin(startTime);
  if (minutes <= 0) minutes += 24 * 60; // overnight
  minutes -= Math.max(0, breakMinutes);
  if (minutes <= 0) throw new HttpError(400, "The break can't cover the whole shift");
  return roundTo(minutes / 60, 2);
}

function shiftResponse(row: WorkShift, personName?: string) {
  return {
    id: row.publicId,
    personnelId: row.personnelId,
    personName: personName ?? null,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    breakMinutes: row.breakMinutes ?? 0,
    hours: row.hours,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

async function personNames(db: Db): Promise<Map<string, string>> {
  const rows = await db
    .select({ publicId: personnel.publicId, fullName: personnel.fullName })
    .from(personnel);
  return new Map(rows.map((r) => [r.publicId, r.fullName]));
}

/** Shifts in a date range (exported for the accountant hours CSV). */
export async function listShiftsInRange(db: Db, from: string, to: string) {
  const [rows, names] = await Promise.all([
    db
      .select()
      .from(workShifts)
      .where(
        and(
          isNull(workShifts.deletedAt),
          gte(workShifts.date, from),
          lte(workShifts.date, to),
        ),
      ),
    personNames(db),
  ]);
  return rows
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
    .map((r) => shiftResponse(r, names.get(r.personnelId)));
}

const listShifts = defineHandler("shifts.listShifts", async ({ db, args }) => {
  const from = (args.from ?? "").slice(0, 10);
  const to = (args.to ?? "").slice(0, 10);
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new HttpError(400, "A from/to date range is required");
  const personnelId = safeNormalizePublicId(args.personnelId);
  const rows = await listShiftsInRange(db, from, to);
  return personnelId ? rows.filter((r) => r.personnelId === personnelId) : rows;
});

const upsertShift = defineHandler("shifts.upsertShift", async ({ pool, session, args }) => {
  const personnelId = safeNormalizePublicId(args.personnelId);
  if (!personnelId) throw args.personnelId.trim() ? recordNotFound("personnel", args.personnelId) : new HttpError(400, "A person is required");
  const date = (args.date ?? "").slice(0, 10);
  if (!DATE_RE.test(date)) throw new HttpError(400, "A valid date is required");
  const startTime: string = args.startTime;
  const endTime: string = args.endTime;
  const notes = (args.notes ?? "").trim() || null;

  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const person = await findLive(tx, personnel, personnelId);
      if (!person) throw recordNotFound("personnel");

      const now = Date.now();
      const existing = args.id ? await findForUpsert(tx, workShifts, args.id, expectedVersion) : null;
      // An omitted break keeps the shift's own, so an edit that leaves it out does not reset it.
      const breakMinutes = args.breakMinutes ?? existing?.breakMinutes ?? SHIFT_BREAK_MINUTES.default;
      const hours = computeShiftHours(startTime, endTime, breakMinutes);
      const fields = { personnelId, date, startTime, endTime, breakMinutes, hours, notes };
      const publicId = existing?.publicId ?? (args.id ? normalizePublicId(args.id) : allocatePublicId(tx, "workShifts"));
      if (existing) {
        await updateVersioned(tx, workShifts, existing, expectedVersion, fields);
      } else {
        await tx.insert(workShifts).values({
          publicId,
          ...fields,
          ...createStamp(now),
        });
      }
      const saved = (await findByPublicId(tx, workShifts, publicId))!;
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "work_shift", before: existing, after: saved }
          : { action: "create", entityType: "work_shift", before: null, after: saved },
      );
      return {
        result: shiftResponse(saved, person.fullName),
      };
    },
  );
});

const deleteShift = defineHandler("shifts.deleteShift", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, workShifts, { id: args.id, expectedVersion, entityType: "work_shift" });
    return { result: { success: true } };
  }));

export const shiftHandlers = {
  "shifts.listShifts": listShifts,
  "shifts.upsertShift": upsertShift,
  "shifts.deleteShift": deleteShift,
} satisfies RpcTable<RpcHandler>;
