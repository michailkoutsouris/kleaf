// Appointments on the business file's internal schedule: the owner books
// customers into staff members' free slots (no public booking page). A staff
// member cannot be double-booked: a check inside the write transaction here
// refuses it, and staff
// closure rules (settings.data.schedule) block the schedule too. An
// appointment becomes a repair order only through its explicit conversion.
import { and, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { toOptionalString } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { RpcError } from "../lib/rpc-error";
import {
  DATE_RE,
  blockingStaffClosure,
  computeDaySlots,
  isoWeekday,
  readScheduleSettings,
  APPOINTMENT_MINUTES,
  DEFAULT_APPOINTMENT_MINUTES,
  DEFAULT_OPENING_HOURS,
  appointmentMinutes,
  roundedServiceDuration,
  staffServiceDuration,
  staffClosureApplies,
  staffDayHours,
  toMin,
  TIME_RE,
  type ExistingAppointment,
  type ScheduleSettings,
} from "../../../src/shared/schedule";
import { addDays, appointmentUtcRange, businessToday } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { assertStaffSlotFree } from "../local/staffSlots";
import { FREEING_APPOINTMENT_STATUSES, UPCOMING_APPOINTMENT_STATUSES, type AppointmentStatus } from "../../../src/shared/vocabularies";
import { customers, personnel, productsServices, repairOrders, serviceAppointments, settings, vehicles } from "../local/schema";
import { HttpError } from "../session";
import { openCheckInFor } from "./checkInLog";
import { customerHandlers } from "./customers";
import { requireLocation, resolveRequiredLocation } from "./locations";
import { mapCustomer } from "./customers";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcCtx, LocalRpcHandler as RpcHandler } from "./types";

type Appointment = typeof serviceAppointments.$inferSelect;


function versionConflict(expectedVersion: number, current: Appointment | null): never {
  throw new RpcError({
    status: 409,
    code: "VERSION_CONFLICT",
    message: "This appointment changed elsewhere. Review the current values before saving again.",
    retryable: false,
    details: {
      expectedVersion,
      currentVersion: current?.version ?? null,
      tombstone: !current || current.deletedAt != null || current.isActive === false,
      current: current ? buildResponse(current) : null,
    },
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);
// The UTC instants as ISO text, as they cross the wire (and as a replayed receipt returns them).
const buildResponse = (r: Appointment) => ({
  ...r,
  id: r.publicId,
  scheduledStartUtc: r.scheduledStartUtc?.toISOString() ?? null,
  scheduledEndUtc: r.scheduledEndUtc?.toISOString() ?? null,
});

async function getRow(db: Db, orgId: string, pid: string): Promise<Appointment | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(serviceAppointments)
    .where(and(eq(serviceAppointments.organizationId, orgId), eq(serviceAppointments.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getVehicle(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(vehicles)
    .where(and(eq(vehicles.organizationId, orgId), eq(vehicles.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getCustomer(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(customers)
    .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getPersonnel(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(personnel)
    .where(and(eq(personnel.organizationId, orgId), eq(personnel.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null && rows[0].isActive !== false ? rows[0] : null;
}
async function getService(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null && rows[0].isActive !== false ? rows[0] : null;
}
async function readSchedule(db: Db, orgId: string): Promise<ScheduleSettings> {
  const rows = await db.select({ data: settings.data }).from(settings).where(eq(settings.organizationId, orgId)).limit(1);
  return readScheduleSettings(rows[0] ?? null);
}

/** A staff member's live appointments (closures included); cancelled, no-show and deleted ones free their time. */
async function staffAppointments(db: Db, orgId: string, personnelPublicId: string) {
  const rows = await db.select().from(serviceAppointments).where(and(
    eq(serviceAppointments.organizationId, orgId),
    eq(serviceAppointments.personnelPublicId, personnelPublicId),
    isNull(serviceAppointments.deletedAt),
  ));
  return rows.filter((row) => row.isActive !== false && !FREEING_APPOINTMENT_STATUSES.includes(row.status));
}

/** Refuses an appointment inside one of the staff member's closure rules (time off, recurring days off). */
function assertStaffNotClosed(
  schedule: ScheduleSettings,
  appointment: { personnelPublicId: string | null; source: string; status: string; scheduledStart: string; durationMinutes: number },
) {
  if (!appointment.personnelPublicId || appointment.source === "closure" || FREEING_APPOINTMENT_STATUSES.includes(appointment.status)) return;
  const date = appointment.scheduledStart.slice(0, 10);
  const time = appointment.scheduledStart.slice(11, 16);
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) return;
  const start = toMin(time);
  // shortcut: an appointment running past midnight is checked against its start day only; split it per day if overnight appointments appear.
  const rule = blockingStaffClosure(schedule.staffClosures, appointment.personnelPublicId, date, start, start + appointment.durationMinutes);
  if (rule) {
    throw new RpcError({
      status: 409,
      code: "STAFF_CLOSED",
      message: "This staff member is off at that time.",
      details: { rule: rule.id, label: rule.label ?? null },
      retryable: false,
    });
  }
}

const listServiceAppointments: RpcHandler = async ({ db, session, args }) => {
  const rows = await db.select().from(serviceAppointments).where(eq(serviceAppointments.organizationId, session.organizationId));
  return rows
    .filter((r) => r.isActive !== false && r.deletedAt == null)
    .filter((r) => (args.status ? r.status === args.status : true))
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
    .map(buildResponse);
};

const getServiceAppointment: RpcHandler = async ({ db, session, args }) => {
  const r = await getRow(db, session.organizationId, String(args.id));
  if (!r || r.isActive === false || r.deletedAt != null) return null;
  return buildResponse(r);
};

/** The appointments page's read: every appointment and closure, the customers to book, and this week's count. */
const getAppointmentsPageData: RpcHandler = async (ctx: LocalRpcCtx) => {
  const [appointments, customerRows] = await Promise.all([
    listServiceAppointments({ ...ctx, args: {} }) as Promise<Array<ReturnType<typeof buildResponse>>>,
    customerHandlers["customers.listCustomers"]({ ...ctx, args: {} }) as Promise<unknown[]>,
  ]);
  const now = Date.now();
  const weekEnd = now + 7 * 86_400_000;

  return {
    appointments,
    customers: customerRows.map(mapCustomer),
    metrics: {
      upcomingThisWeek: appointments.filter((appointment) => {
        if (appointment.source === "closure") return false;
        const start = Date.parse(appointment.scheduledStartUtc ?? "");
        return start >= now && start < weekEnd && UPCOMING_APPOINTMENT_STATUSES.includes((appointment.status ?? "scheduled") as AppointmentStatus);
      }).length,
    },
  };
};

/**
 * A staff member's free slots on the internal schedule, day by day from
 * `from` (today by default) through `to`: their working hours (on the
 * business's hours as fallback) on the slot grid, minus business closures,
 * their closure rules, breaks and live appointments, and minus slots already
 * past in the business time zone. The duration is the topic's (with the
 * staff member's override, rounded as the schedule says), or `durationMinutes`.
 */
const getAvailableSlots: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const schedule = await readSchedule(db, orgId);
  const staff = await getPersonnel(db, orgId, String(args.staffId));
  if (!staff) throw new HttpError(404, "Staff member not found");
  let duration = appointmentMinutes(args.durationMinutes);
  if (args.serviceId) {
    const topic = await getService(db, orgId, String(args.serviceId));
    if (!topic) throw new HttpError(404, "Appointment topic not found");
    const offered = staff.bookableServiceIds ?? [];
    if (
      (offered.length > 0 && !offered.includes(topic.publicId)) ||
      (topic.locationId && staff.locationId && topic.locationId !== staff.locationId)
    ) {
      return { durationMinutes: null, days: [] };
    }
    duration ??= staffServiceDuration(
      topic.publicId,
      Math.max(APPOINTMENT_MINUTES.min, topic.appointmentDurationMinutes ?? DEFAULT_APPOINTMENT_MINUTES),
      staff.bookableServiceOverrides ?? undefined,
    );
  }
  const durationMinutes = roundedServiceDuration(duration ?? schedule.slotMinutes, schedule);
  const from = typeof args.from === "string" ? args.from : businessToday(session);
  const to = typeof args.to === "string" && args.to >= from ? args.to : addDays(from, 13);
  const last = to < addDays(from, 92) ? to : addDays(from, 92); // at most a quarter at once
  const existing: ExistingAppointment[] = (await staffAppointments(db, orgId, staff.publicId)).filter(
    (appointment) =>
      appointment.publicId !== args.excludeAppointmentId &&
      appointment.scheduledStart >= from &&
      appointment.scheduledStart <= `${last}T23:59`,
  );
  const staffHours = (staff.workingHours ?? {}) as Record<string, Record<string, unknown>>;
  const notBeforeMs = Date.now();
  const days: Array<{ date: string; slots: string[] }> = [];
  for (let date = from; date <= last; date = addDays(date, 1)) {
    const closures = schedule.staffClosures.filter((rule) => staffClosureApplies(rule, date, staff.publicId));
    if (
      schedule.closures.includes(date) ||
      schedule.recurringClosures.some((closure) => closure.monthDay === date.slice(5)) ||
      closures.some((closure) => closure.allDay)
    ) {
      continue;
    }
    const dayKey = String(isoWeekday(date));
    const fallback = schedule.specialHours[date] ?? schedule.hours[dayKey] ?? DEFAULT_OPENING_HOURS[dayKey];
    const rawDay = staffHours[`date:${date}`] ?? staffHours[dayKey];
    const busy: ExistingAppointment[] = [...existing];
    for (const closure of closures) {
      if (TIME_RE.test(closure.start) && TIME_RE.test(closure.end)) {
        busy.push({ scheduledStart: `${date}T${closure.start}`, scheduledEnd: `${date}T${closure.end}` });
      }
    }
    if (rawDay && typeof rawDay.breakStart === "string" && typeof rawDay.breakEnd === "string" && TIME_RE.test(rawDay.breakStart) && TIME_RE.test(rawDay.breakEnd)) {
      busy.push({ scheduledStart: `${date}T${rawDay.breakStart}`, scheduledEnd: `${date}T${rawDay.breakEnd}` });
    }
    const slots = computeDaySlots({
      date,
      day: staffDayHours(rawDay, fallback),
      slotMinutes: schedule.slotMinutes,
      durationMinutes,
      bufferMinutes: schedule.bufferMinutes,
      capacity: 1,
      appointments: busy,
      notBeforeMs,
      timeZone: session.timeZone,
      anchorMode: schedule.anchorMode,
      backToBack: schedule.backToBack,
    });
    if (slots.length > 0) days.push({ date, slots });
  }
  return { durationMinutes, days };
};

const upsertServiceAppointment: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool,
      organizationId: orgId,
      operationName: "serviceAppointments.upsertServiceAppointment",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const db = tx;
      const appointmentLockId = args.id ? normalizePublicId(String(args.id)) : String(args.syncId ?? args.clientMutationId);
      await lockMutationResources(tx, [
        { table: "service_appointments", publicId: appointmentLockId },
        ...(args.personnelId ? [{ table: "personnel", publicId: String(args.personnelId) }] : []),
      ]);

      const existing = args.id ? await getRow(db, orgId, String(args.id)) : null;
      const vehicleWasProvided = args.vehicleId !== undefined;
      const vehicle = args.vehicleId ? await getVehicle(db, orgId, String(args.vehicleId)) : null;
      if (args.vehicleId && !vehicle) throw new HttpError(404, "Vehicle not found");
      const assignedPerson = args.personnelId ? await getPersonnel(db, orgId, String(args.personnelId)) : null;
      if (args.personnelId && !assignedPerson) throw new HttpError(404, "Staff member not found");
      const service = args.serviceId ? await getService(db, orgId, String(args.serviceId)) : null;
      if (args.serviceId && !service) throw new HttpError(404, "Appointment topic not found");
      let customerPublicId: string | null = null;
      let selectedCustomer: Awaited<ReturnType<typeof getCustomer>> = null;
      if (args.customerId) {
        const c = await getCustomer(db, orgId, String(args.customerId));
        if (!c) throw new HttpError(404, "Customer not found");
        selectedCustomer = c;
        customerPublicId = c.publicId;
      } else if (vehicle?.customerPublicId) {
        customerPublicId = vehicle.customerPublicId;
      }

      const scheduledStart = String(args.scheduledStart ?? "").trim();
      if (!scheduledStart) throw new HttpError(400, "Scheduled start is required");
      const durationMinutes =
        appointmentMinutes(args.durationMinutes) ??
        service?.appointmentDurationMinutes ??
        existing?.durationMinutes ??
        DEFAULT_APPOINTMENT_MINUTES;
      // Appointment times are wall-clock times in the one business time zone.
      const utcRange = appointmentUtcRange({
        scheduledStart,
        scheduledEnd: toOptionalString(args.scheduledEnd),
        durationMinutes,
        timeZone: session.timeZone,
      });
      if (!utcRange) throw new HttpError(400, "Invalid appointment date/time");
      const publicId = existing
        ? existing.publicId
        : args.id
          ? normalizePublicId(String(args.id))
          : await allocatePublicId("serviceAppointments", (c) => existsPublicId(db, serviceAppointments, orgId, c));
      const status = String(args.status ?? "scheduled");
      const source = toOptionalString(args.source) ?? "internal";
      assertStaffNotClosed(await readSchedule(db, orgId), {
        personnelPublicId: assignedPerson?.publicId ?? null,
        source,
        status,
        scheduledStart,
        durationMinutes: Math.round((utcRange.end.getTime() - utcRange.start.getTime()) / 60_000),
      });
      assertStaffSlotFree(db, {
        organizationId: orgId,
        publicId,
        personnelPublicId: assignedPerson?.publicId ?? null,
        status,
        startMs: utcRange.start.getTime(),
        endMs: utcRange.end.getTime(),
      });
      const now = Date.now();
      const providedLocationId =
        args.locationId != null && String(args.locationId).trim() !== ""
          ? await requireLocation(db, orgId, args.locationId)
          : undefined;
      const payload = {
        vehicleId: vehicleWasProvided ? vehicle?.publicId ?? null : existing?.vehicleId ?? null,
        vehiclePublicId: vehicleWasProvided ? vehicle?.publicId ?? null : existing?.vehiclePublicId ?? null,
        customerId: customerPublicId,
        customerPublicId,
        customerName: selectedCustomer ? customerDisplayName(selectedCustomer) : toOptionalString(args.customerName),
        customerPhone: selectedCustomer?.phone ?? toOptionalString(args.customerPhone),
        customerEmail: selectedCustomer?.email ?? toOptionalString(args.customerEmail),
        personnelPublicId: assignedPerson?.publicId ?? null,
        servicePublicId: service?.publicId ?? null,
        durationMinutes,
        totalPrice:
          args.totalPrice !== undefined && args.totalPrice !== null
            ? Number(args.totalPrice)
            : service?.defaultPrice ?? null,
        source,
        scheduledStart,
        scheduledEnd: toOptionalString(args.scheduledEnd),
        scheduledStartUtc: utcRange.start,
        scheduledEndUtc: utcRange.end,
        bayLabel: toOptionalString(args.bayLabel),
        assignedTechnicianName: assignedPerson?.fullName ?? toOptionalString(args.assignedTechnicianName),
        status,
        // Left out, an edit keeps the type it had.
        appointmentType: String(args.appointmentType ?? existing?.appointmentType ?? "service"),
        notes: toOptionalString(args.notes),
        isActive: true as const,
      };
      if (existing) {
        const updated = await db.update(serviceAppointments).set({
          ...payload,
          ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
          ...(args.syncId ? { syncId: args.syncId } : {}),
          version: atomicVersionIncrement(serviceAppointments.version),
          updatedAt: now,
          updatedByUserId: userId,
        }).where(and(
          eq(serviceAppointments.id, existing.id),
          eq(serviceAppointments.organizationId, orgId),
          isNull(serviceAppointments.deletedAt),
          ...(expectedVersion == null ? [] : [eq(serviceAppointments.version, expectedVersion)]),
        )).returning({ id: serviceAppointments.id });
        if (updated.length === 0) {
          versionConflict(expectedVersion ?? existing.version, await getRow(db, orgId, existing.publicId));
        }
      } else {
        await db.insert(serviceAppointments).values({
          organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
          // New appointments follow the assigned staff member's schedule and use their location.
          locationId:
            providedLocationId ??
            assignedPerson?.locationId ??
            vehicle?.locationId ??
            (await resolveRequiredLocation(db, orgId, undefined)),
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
        });
      }
      const saved = (await getRow(db, orgId, publicId))!;
      await logEntityActivity(
        { db, session, args },
        { action: existing ? "update" : "create", entityType: "service_appointment", before: existing, after: saved },
      );
      return {
        result: buildResponse(saved),
        entityKinds: ["serviceAppointments"],
        touchedSyncIds: [String(saved.syncId ?? args.syncId ?? saved.publicId)],
      };
    },
  );
};

const deleteServiceAppointment: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = normalizePublicId(String(args.id));
  return runOrgMutation(
    {
      pool,
      organizationId: orgId,
      operationName: "serviceAppointments.deleteServiceAppointment",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "service_appointments", publicId: id }]);
      const existing = await getRow(tx, orgId, id);
      if (!existing) throw new HttpError(404, "Appointment not found");
      if (existing.isActive === false || existing.deletedAt != null) {
        if (expectedVersion != null) versionConflict(expectedVersion, existing);
        return {
          result: { success: true },
          entityKinds: ["serviceAppointments"],
          touchedSyncIds: [String(existing.syncId ?? args.syncId ?? id)],
        };
      }
      const now = Date.now();
      const deleted = await tx
        .update(serviceAppointments)
        .set({
          isActive: false,
          deletedAt: now,
          deletedByUserId: userId,
          version: atomicVersionIncrement(serviceAppointments.version),
          updatedAt: now,
          updatedByUserId: userId,
        })
        .where(and(
          eq(serviceAppointments.id, existing.id),
          eq(serviceAppointments.organizationId, orgId),
          isNull(serviceAppointments.deletedAt),
          ...(expectedVersion == null ? [] : [eq(serviceAppointments.version, expectedVersion)]),
        ))
        .returning({ id: serviceAppointments.id });
      if (deleted.length === 0) {
        versionConflict(expectedVersion ?? existing.version, await getRow(tx, orgId, existing.publicId));
      }
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "service_appointment", before: existing, after: null },
      );
      return {
        result: { success: true },
        entityKinds: ["serviceAppointments"],
        touchedSyncIds: [String(existing.syncId ?? args.syncId ?? existing.publicId)],
      };
    },
  );
};

const updateServiceAppointmentStatus: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = normalizePublicId(String(args.id));
  const status = String(args.status);
  return runOrgMutation(
    {
      pool,
      organizationId: orgId,
      operationName: "serviceAppointments.updateServiceAppointmentStatus",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "service_appointments", publicId: id }]);
      const existing = await getRow(tx, orgId, id);
      if (!existing || existing.deletedAt != null || existing.isActive === false) {
        throw new HttpError(404, "Appointment not found");
      }
      if (expectedVersion != null && existing.version !== expectedVersion) {
        versionConflict(expectedVersion, existing);
      }
      if (existing.status === status) {
        return {
          result: buildResponse(existing),
          entityKinds: ["serviceAppointments"],
          touchedSyncIds: [String(existing.syncId ?? args.syncId ?? existing.publicId)],
        };
      }
      // Reopening a cancelled or no-show appointment takes its slot back, if it is still free.
      if (existing.scheduledStartUtc && existing.scheduledEndUtc) {
        assertStaffSlotFree(tx, {
          organizationId: orgId,
          publicId: existing.publicId,
          personnelPublicId: existing.personnelPublicId,
          status,
          startMs: existing.scheduledStartUtc.getTime(),
          endMs: existing.scheduledEndUtc.getTime(),
        });
      }
      const now = Date.now();
      const updatedRows = await tx
        .update(serviceAppointments)
        .set({
          status,
          version: atomicVersionIncrement(serviceAppointments.version),
          updatedAt: now,
          updatedByUserId: userId,
        })
        .where(and(
          eq(serviceAppointments.id, existing.id),
          eq(serviceAppointments.organizationId, orgId),
          isNull(serviceAppointments.deletedAt),
          ...(expectedVersion == null ? [] : [eq(serviceAppointments.version, expectedVersion)]),
        ))
        .returning({ id: serviceAppointments.id });
      if (updatedRows.length === 0) {
        versionConflict(expectedVersion ?? existing.version, await getRow(tx, orgId, existing.publicId));
      }
      const updated = (await getRow(tx, orgId, existing.publicId))!;
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "service_appointment", before: existing, after: updated },
      );
      return {
        result: buildResponse(updated),
        entityKinds: ["serviceAppointments"],
        touchedSyncIds: [String(updated.syncId ?? args.syncId ?? updated.publicId)],
      };
    },
  );
};

/**
 * The one way an appointment becomes a repair order: a draft order for its
 * vehicle and customer, at the appointment's location (else the vehicle's),
 * with the appointment's notes as the complaint, opening its check-in entry as
 * any new order does, and the appointment moves to in progress. Repeating it
 * returns that same order.
 */
const convertAppointmentToRepairOrder: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId } = session;
  return runOrgMutation(
    {
      pool,
      organizationId: orgId,
      operationName: "serviceAppointments.convertAppointmentToRepairOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const existing = await getRow(tx, orgId, String(args.id));
      if (!existing || existing.deletedAt != null || existing.isActive === false) {
        throw new HttpError(404, "Appointment not found");
      }
      if (expectedVersion != null && existing.version !== expectedVersion) versionConflict(expectedVersion, existing);
      const kinds = ["serviceAppointments", "repairOrders", "vehicleCheckIns"];
      if (existing.repairOrderId) {
        return {
          result: { repairOrderPublicId: existing.repairOrderId },
          entityKinds: kinds,
          touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
        };
      }
      if (!existing.vehicleId) throw new HttpError(409, "Appointment vehicle missing");
      const vehicle = await getVehicle(tx, orgId, existing.vehicleId);
      const now = Date.now();
      // The window proposes the new order's id; a taken one gets a fresh id instead.
      const proposed = safeNormalizePublicId(args.repairOrderId);
      const repairOrderPublicId = proposed && !(await existsPublicId(tx, repairOrders, orgId, proposed))
        ? proposed
        : await allocatePublicId("repairOrders", (c) => existsPublicId(tx, repairOrders, orgId, c));
      await tx.insert(repairOrders).values({
        organizationId: orgId,
        publicId: repairOrderPublicId,
        currency: await readBusinessCurrency(tx, orgId),
        createdAt: now,
        ...buildCreateSyncFields({ now, syncId: args.syncId ?? repairOrderPublicId }),
        vehicleId: existing.vehicleId,
        vehiclePublicId: vehicle?.publicId ?? existing.vehiclePublicId,
        customerId: existing.customerId,
        customerPublicId: existing.customerPublicId,
        locationId: existing.locationId ?? vehicle?.locationId ?? (await resolveRequiredLocation(tx, orgId, undefined)),
        status: "draft",
        openedAt: businessToday(session),
        mileageAtService: vehicle?.mileage ?? null,
        complaint: existing.notes,
        technicianName: existing.assignedTechnicianName,
        isActive: true,
        subtotalAmount: 0,
        vatAmount: 0,
        discountAmount: 0,
        totalAmount: 0,
      });
      const updated = await tx.update(serviceAppointments).set({
        repairOrderId: repairOrderPublicId,
        repairOrderPublicId,
        status: "in_progress",
        version: atomicVersionIncrement(serviceAppointments.version),
        updatedAt: now,
      }).where(and(
        eq(serviceAppointments.id, existing.id),
        eq(serviceAppointments.version, existing.version),
        isNull(serviceAppointments.deletedAt),
      )).returning({ id: serviceAppointments.id });
      if (updated.length === 0) versionConflict(existing.version, await getRow(tx, orgId, existing.publicId));
      if (vehicle) {
        await openCheckInFor(tx, session, {
          vehiclePlate: vehicle.licensePlate,
          vehiclePublicId: vehicle.publicId,
          customerPublicId: existing.customerPublicId,
          entryType: "service",
          relatedEntityType: "repair_order",
          relatedPublicId: repairOrderPublicId,
        });
      }
      const repairOrder = (await tx.select().from(repairOrders)
        .where(and(eq(repairOrders.organizationId, orgId), eq(repairOrders.publicId, repairOrderPublicId))).limit(1))[0]!;
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "repair_order", before: null, after: { ...repairOrder, items: [] } });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "service_appointment", before: existing, after: (await getRow(tx, orgId, existing.publicId))! },
      );
      return {
        result: { repairOrderPublicId },
        entityKinds: kinds,
        touchedSyncIds: [String(existing.syncId ?? existing.publicId), String(repairOrder.syncId ?? repairOrderPublicId)],
      };
    },
  );
};

export const serviceAppointmentHandlers: Record<string, RpcHandler> = {
  "pageData.getAppointmentsPageData": getAppointmentsPageData,
  "serviceAppointments.listServiceAppointments": listServiceAppointments,
  "serviceAppointments.getServiceAppointment": getServiceAppointment,
  "serviceAppointments.getAvailableSlots": getAvailableSlots,
  "serviceAppointments.upsertServiceAppointment": upsertServiceAppointment,
  "serviceAppointments.deleteServiceAppointment": deleteServiceAppointment,
  "serviceAppointments.updateServiceAppointmentStatus": updateServiceAppointmentStatus,
  "serviceAppointments.convertAppointmentToRepairOrder": convertAppointmentToRepairOrder,
};

export const serviceAppointmentMutations = [
  "serviceAppointments.upsertServiceAppointment",
  "serviceAppointments.deleteServiceAppointment",
  "serviceAppointments.updateServiceAppointmentStatus",
  "serviceAppointments.convertAppointmentToRepairOrder",
];
