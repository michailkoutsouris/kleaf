// Job hours (JHR-): what each staff member worked on a repair order, day by day. They say what a job took,
// never what it costs: no price, tax or stock follows them, and they are not shifts, so neither the
// accountant's hours nor the profit read them.
import { and, desc, eq, gte, isNull, lte } from "drizzle-orm";

import { JOB_HOURS } from "../../../src/shared/field-limits";
import { roundTo } from "../../../src/shared/rounding";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { HttpError } from "../lib/rpc-error";
import { logEntityActivity } from "../local/activity";
import { findForUpsert, findLive, recordNotFound, softDelete, updateVersioned } from "../local/entity-store";
import { runMutation } from "../local/mutations";
import { createStamp, jobHours, personnel, repairOrders, type JobHours } from "../local/schema";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";

const jobHoursResponse = (row: JobHours, personName: string | null, vehicleId: string | null) => ({
  id: row.publicId,
  repairOrderId: row.repairOrderId,
  vehicleId,
  personnelId: row.personnelId,
  personName,
  date: row.date,
  hours: row.hours,
  notes: row.notes,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  version: row.version,
});

const listJobHours = defineHandler("repairOrders.listJobHours", async ({ db, args }) => {
  const rows = await db
    .select({ entry: jobHours, personName: personnel.fullName, vehicleId: repairOrders.vehicleId })
    .from(jobHours)
    .leftJoin(personnel, eq(personnel.publicId, jobHours.personnelId))
    .leftJoin(repairOrders, eq(repairOrders.publicId, jobHours.repairOrderId))
    .where(
      and(
        isNull(jobHours.deletedAt),
        args.repairOrderId ? eq(jobHours.repairOrderId, normalizePublicId(args.repairOrderId)) : undefined,
        args.personnelId ? eq(jobHours.personnelId, normalizePublicId(args.personnelId)) : undefined,
        args.from ? gte(jobHours.date, args.from) : undefined,
        args.to ? lte(jobHours.date, args.to) : undefined,
      ),
    )
    .orderBy(desc(jobHours.date), desc(jobHours.createdAt));
  return rows.map(({ entry, personName, vehicleId }) => jobHoursResponse(entry, personName, vehicleId));
});

const upsertJobHours = defineHandler("repairOrders.upsertJobHours", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const order = await findLive(tx, repairOrders, args.repairOrderId);
    if (!order) throw recordNotFound("repair_order", args.repairOrderId);
    if (order.status === "cancelled") throw new HttpError(409, "A cancelled repair order takes no hours: reopen it first");
    const person = await findLive(tx, personnel, args.personnelId);
    if (!person) throw recordNotFound("personnel", args.personnelId);
    const existing = args.id ? await findForUpsert(tx, jobHours, args.id, expectedVersion) : null;
    const fields = {
      repairOrderId: order.publicId,
      personnelId: person.publicId,
      date: args.date,
      hours: roundTo(args.hours, JOB_HOURS.decimals),
      notes: toOptionalString(args.notes),
    };
    const saved = existing
      ? await updateVersioned(tx, jobHours, existing, expectedVersion, fields)
      : (await tx
          .insert(jobHours)
          .values({ publicId: args.id ? normalizePublicId(args.id) : allocatePublicId(tx, "jobHours"), ...fields, ...createStamp(Date.now()) })
          .returning())[0]!;
    await logEntityActivity({ db: tx, session, args }, { action: existing ? "update" : "create", entityType: "job_hours", before: existing, after: saved });
    return { result: jobHoursResponse(saved, person.fullName, order.vehicleId) };
  }));

const deleteJobHours = defineHandler("repairOrders.deleteJobHours", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, jobHours, { id: args.id, expectedVersion, entityType: "job_hours" });
    return { result: { success: true } };
  }));

export const jobHoursHandlers = {
  "repairOrders.listJobHours": listJobHours,
  "repairOrders.upsertJobHours": upsertJobHours,
  "repairOrders.deleteJobHours": deleteJobHours,
} satisfies RpcTable<RpcHandler>;
