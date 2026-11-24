// Personnel hours capture (Tier 2 #5, ΕΡΓΑΝΗ-ready). Worked shifts per person
// with server-computed hours (start→end minus break; end past midnight rolls
// to the next day). Exports feed the accountant (hours CSV in the accountant
// export package) — full payroll is an explicit NON-GOAL.
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { personnel, workShifts, type WorkShift } from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Worked hours from HH:MM..HH:MM minus break; overnight shifts roll over. */
export function computeShiftHours(startTime: string, endTime: string, breakMinutes: number): number {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  let minutes = eh * 60 + em - (sh * 60 + sm);
  if (minutes <= 0) minutes += 24 * 60; // overnight
  minutes -= Math.max(0, breakMinutes);
  if (minutes <= 0) throw new HttpError(400, "The break can't cover the whole shift");
  return Math.round((minutes / 60) * 100) / 100;
}

function shiftResponse(row: WorkShift, personName?: string) {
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
  };
}

async function findShift(db: Db, orgId: string, publicId: string) {
  const rows = await db
    .select()
    .from(workShifts)
    .where(and(eq(workShifts.organizationId, orgId), eq(workShifts.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

async function personNames(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ publicId: personnel.publicId, fullName: personnel.fullName })
    .from(personnel)
    .where(eq(personnel.organizationId, orgId));
  return new Map(rows.map((r) => [r.publicId, r.fullName]));
}

/** Shifts in a date range (exported for the accountant hours CSV). */
export async function listShiftsInRange(db: Db, orgId: string, from: string, to: string) {
  const [rows, names] = await Promise.all([
    db
      .select()
      .from(workShifts)
      .where(
        and(
          eq(workShifts.organizationId, orgId),
          isNull(workShifts.deletedAt),
          gte(workShifts.date, from),
          lte(workShifts.date, to),
        ),
      ),
    personNames(db, orgId),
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
  const rows = await listShiftsInRange(db, session.organizationId, from, to);
  return personnelId ? rows.filter((r) => r.personnelId === personnelId) : rows;
};

const upsertShift: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;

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

  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "shifts.upsertShift",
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
        const lockId = args.id
          ? normalizePublicId(String(args.id))
          : String(args.syncId ?? args.clientMutationId);
        await lockMutationResources(tx, [
          { table: "personnel", publicId: personnelId },
          { table: "work_shifts", publicId: lockId },
        ]);
        const [person] = await tx
          .select()
          .from(personnel)
          .where(
            and(
              eq(personnel.organizationId, orgId),
              eq(personnel.publicId, personnelId),
            ),
          )
          .limit(1);
        if (!person || person.deletedAt != null) {
          throw new HttpError(404, "Person not found");
        }

        const now = Date.now();
        let publicId: string;
        if (args.id) {
          publicId = normalizePublicId(String(args.id));
          const existing = await findShift(tx, orgId, publicId);
          if (!existing || existing.deletedAt != null) {
            throw new HttpError(404, "Shift not found");
          }
          const updated = await tx
            .update(workShifts)
            .set({
              ...fields,
              version: atomicVersionIncrement(workShifts.version),
              updatedAt: now,
              updatedByUserId: userId,
            })
            .where(
              expectedVersion == null
                ? and(
                    eq(workShifts.id, existing.id),
                    eq(workShifts.organizationId, orgId),
                    isNull(workShifts.deletedAt),
                  )
                : and(
                    eq(workShifts.id, existing.id),
                    eq(workShifts.organizationId, orgId),
                    eq(workShifts.version, expectedVersion),
                    isNull(workShifts.deletedAt),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findShift(tx, orgId, publicId),
              safeCurrent: (row) => ({
                ...shiftResponse(row, person.fullName),
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
          }
        } else {
          publicId = await allocatePublicId(
            "workShifts",
            async (candidate) => Boolean(await findShift(tx, orgId, candidate)),
          );
          await tx.insert(workShifts).values({
            organizationId: orgId,
            publicId,
            ...fields,
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
          });
        }
        const saved = (await findShift(tx, orgId, publicId))!;
        return {
          result: shiftResponse(saved, person.fullName),
          entityKinds: ["work_shifts"],
          touchedSyncIds: [String(saved.syncId ?? publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteShift: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A shift is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "shifts.deleteShift",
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
          { table: "work_shifts", publicId: id },
        ]);
        const existing = await findShift(tx, orgId, id);
        if (existing && existing.deletedAt == null) {
          const updated = await tx
            .update(workShifts)
            .set({
              deletedAt: Date.now(),
              deletedByUserId: userId,
              version: atomicVersionIncrement(workShifts.version),
              updatedAt: Date.now(),
              updatedByUserId: userId,
            })
            .where(
              expectedVersion == null
                ? and(
                    eq(workShifts.id, existing.id),
                    eq(workShifts.organizationId, orgId),
                    isNull(workShifts.deletedAt),
                  )
                : and(
                    eq(workShifts.id, existing.id),
                    eq(workShifts.organizationId, orgId),
                    eq(workShifts.version, expectedVersion),
                    isNull(workShifts.deletedAt),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findShift(tx, orgId, id),
              safeCurrent: (row) => ({
                id: row.publicId,
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
          }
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
          entityKinds: ["work_shifts"],
          touchedSyncIds: [String(existing?.syncId ?? id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const shiftHandlers: Record<string, RpcHandler> = {
  "shifts.listShifts": listShifts,
  "shifts.upsertShift": upsertShift,
  "shifts.deleteShift": deleteShift,
};

export const shiftMutations = ["shifts.upsertShift", "shifts.deleteShift"];
