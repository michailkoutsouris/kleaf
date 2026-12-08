// Personnel hours capture (Tier 2 #5, ΕΡΓΑΝΗ-ready). Worked shifts per person
// with server-computed hours (start→end minus break; end past midnight rolls
// to the next day). Exports feed the accountant (hours CSV in the accountant
// export package) — full payroll is an explicit NON-GOAL. On the business file.
import { and, eq, gte, isNull, lte } from "drizzle-orm";

import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { DATE_RE, TIME_RE, toMin } from "../../../src/shared/schedule";
import { buildCreateSyncFields } from "../lib/sync";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { personnel, workShifts, type WorkShift } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler } from "./types";

/** Worked hours from HH:MM..HH:MM minus break; overnight shifts roll over. */
export function computeShiftHours(startTime: string, endTime: string, breakMinutes: number): number {
  let minutes = toMin(endTime) - toMin(startTime);
  if (minutes <= 0) minutes += 24 * 60; // overnight
  minutes -= Math.max(0, breakMinutes);
  if (minutes <= 0) throw new HttpError(400, "The break can't cover the whole shift");
  return Math.round((minutes / 60) * 100) / 100;
}

export function shiftResponse(row: WorkShift, personName?: string) {
  return {
    id: row.publicId,
    personnelId: row.personnelPublicId,
    personName: personName ?? null,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    breakMinutes: row.breakMinutes ?? 0,
    hours: Number(row.hours),
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

async function findShift(db: Db, publicId: string) {
  const rows = await db
    .select()
    .from(workShifts)
    .where(and(eq(workShifts.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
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
    .map((r) => shiftResponse(r, names.get(r.personnelPublicId)));
}

const listShifts: RpcHandler = async ({ db, session, args }) => {
  const from = String(args.from ?? "").slice(0, 10);
  const to = String(args.to ?? "").slice(0, 10);
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new HttpError(400, "A from/to date range is required");
  const personnelId = safeNormalizePublicId(args.personnelId);
  const rows = await listShiftsInRange(db, from, to);
  return personnelId ? rows.filter((r) => r.personnelId === personnelId) : rows;
};

const upsertShift: RpcHandler = async ({ pool, session, args }) => {

  const personnelId = safeNormalizePublicId(args.personnelId);
  if (!personnelId) throw new HttpError(400, "A person is required");
  const date = String(args.date ?? "").slice(0, 10);
  if (!DATE_RE.test(date)) throw new HttpError(400, "A valid date is required");
  const startTime = String(args.startTime ?? "");
  const endTime = String(args.endTime ?? "");
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
    throw new HttpError(400, "Start and end must be HH:MM times");
  }
  const breakMinutes = Math.min(720, Math.max(0, Math.trunc(Number(args.breakMinutes) || 0)));
  const hours = computeShiftHours(startTime, endTime, breakMinutes);

  const fields = {
    personnelPublicId: personnelId,
    date,
    startTime,
    endTime,
    breakMinutes,
    hours,
    notes: String(args.notes ?? "").trim() || null,
  };

  return await runMutation(
    {
      pool,
      operationName: "shifts.upsertShift",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const [person] = await tx
        .select()
        .from(personnel)
        .where(and(eq(personnel.publicId, personnelId)))
        .limit(1);
      if (!person || person.deletedAt != null) {
        throw new HttpError(404, "Staff member not found");
      }

      const now = Date.now();
      let publicId: string;
      let existing: WorkShift | null = null;
      if (args.id) {
        publicId = normalizePublicId(String(args.id));
        existing = await findShift(tx, publicId);
        if (!existing || existing.deletedAt != null) {
          throw new HttpError(404, "Shift not found");
        }
        const updated = await tx
          .update(workShifts)
          .set({
            ...fields,
            version: atomicVersionIncrement(workShifts.version),
            updatedAt: now,
          })
          .where(
            expectedVersion == null
              ? and(eq(workShifts.id, existing.id), isNull(workShifts.deletedAt))
              : and(
                  eq(workShifts.id, existing.id),
                  eq(workShifts.version, expectedVersion),
                  isNull(workShifts.deletedAt),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findShift(tx, publicId),
            safeCurrent: (row) => ({
              ...shiftResponse(row, person.fullName),
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
      } else {
        publicId = await allocatePublicId("workShifts", async (candidate) =>
          Boolean(await findShift(tx, candidate)),
        );
        await tx.insert(workShifts).values({
          publicId,
          ...fields,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
        });
      }
      const saved = (await findShift(tx, publicId))!;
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
};

const deleteShift: RpcHandler = async ({ pool, session, args }) => {
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A shift is required");
  return await runMutation(
    {
      pool,
      operationName: "shifts.deleteShift",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const existing = await findShift(tx, id);
      if (existing && existing.deletedAt == null) {
        const updated = await tx
          .update(workShifts)
          .set({
            deletedAt: Date.now(),
            version: atomicVersionIncrement(workShifts.version),
            updatedAt: Date.now(),
          })
          .where(
            expectedVersion == null
              ? and(eq(workShifts.id, existing.id), isNull(workShifts.deletedAt))
              : and(
                  eq(workShifts.id, existing.id),
                  eq(workShifts.version, expectedVersion),
                  isNull(workShifts.deletedAt),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findShift(tx, id),
            safeCurrent: (row) => ({
              id: row.publicId,
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "work_shift", before: existing, after: null });
      } else if (existing && expectedVersion != null) {
        await resolveConditionalWrite({
          updated: [],
          expectedVersion,
          loadCurrent: async () => existing,
          safeCurrent: (row) => ({
            id: row.publicId,
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
      }
      return {
        result: { success: true },
      };
    },
  );
};

export const shiftHandlers: Record<string, RpcHandler> = {
  "shifts.listShifts": listShifts,
  "shifts.upsertShift": upsertShift,
  "shifts.deleteShift": deleteShift,
};

export const shiftMutations = ["shifts.upsertShift", "shifts.deleteShift"];
