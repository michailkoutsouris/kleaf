// Appointments on the business file's internal schedule: the owner books
// customers into staff members' free slots (no public booking page). A staff
// member cannot be double-booked: a check inside the write transaction here
// refuses it, and their time off (staffAvailability.*) blocks the schedule
// too. An appointment becomes a repair order only through its explicit conversion.
import { assertStatusChange } from "../lib/status-change";
import { and, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { toOptionalPhone, toOptionalString } from "../lib/normalize";
import { HttpError, RpcError } from "../lib/rpc-error";
import {
  APPOINTMENT_MINUTES,
  appointmentMinutes,
  closedBetween,
  DEFAULT_APPOINTMENT_MINUTES,
  DAY_MINUTES,
  slotIsFree,
  slotStarts,
  staffOffersTopic,
  roundedServiceDuration,
  staffDay,
  toHHMM,
  toMin,
  topicForStaff,
  TIME_RE,
  type Booking,
  type ScheduleSettings,
} from "../../../src/shared/schedule";
import { addDays, appointmentUtcRange, DATE_RE, dateTimeInTimeZone, MINUTE_MS, zonedDateTimeToUtc } from "../../../src/shared/business-dates";
import { roundMoney } from "../../../src/shared/rounding";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { assertStaffSlotFree } from "../local/staffSlots";
import {
  APPOINTMENT_MACHINE,
  DEFAULT_APPOINTMENT_STATUS,
  DEFAULT_REPAIR_ORDER_STATUS,
  FREEING_APPOINTMENT_STATUSES,
  UPCOMING_APPOINTMENT_STATUSES,
  type AppointmentStatus,
} from "../../../src/shared/vocabularies";
import { customers, personnel, productsServices, serviceAppointments, vehicles, createStamp } from "../local/schema";
import { optionalLocation, resolveLocation } from "./locations";
import { createRepairOrder } from "./repairOrders";
import { listAvailability } from "./staffAvailability";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, recordNotFound } from "../local/entity-store";

type Appointment = typeof serviceAppointments.$inferSelect;


// The UTC instants as ISO text, as they cross the wire (and as a replayed receipt returns them).
const buildResponse = (r: Appointment) => ({
  ...r,
  id: r.publicId,
  scheduledStartUtc: r.scheduledStartUtc?.toISOString() ?? null,
  scheduledEndUtc: r.scheduledEndUtc?.toISOString() ?? null,
});

const minutesBetween = (start: Date, end: Date) => Math.round((end.getTime() - start.getTime()) / MINUTE_MS);

const getPersonnel = (db: Db, pid: string) => findLive(db, personnel, pid);
async function getService(db: Db, pid: string) {
  const row = await findLive(db, productsServices, pid);
  return row?.isActive !== false ? row : null;
}
const readSchedule = async (db: Db): Promise<ScheduleSettings> => (await readSettings(db)).schedule;

/** A staff member's live appointments; cancelled, no-show and deleted ones free their time. */
async function staffAppointments(db: Db, personnelId: string) {
  const rows = await db.select().from(serviceAppointments).where(and(
    eq(serviceAppointments.personnelId, personnelId),
    isNull(serviceAppointments.deletedAt),
  ));
  return rows.filter((row) => !FREEING_APPOINTMENT_STATUSES.includes(row.status));
}

/** Refuses an appointment inside the staff member's time off. */
async function assertStaffNotClosed(
  db: Db,
  schedule: ScheduleSettings,
  appointment: { person: typeof personnel.$inferSelect | null; status: string; scheduledStart: string; durationMinutes: number },
) {
  const { person } = appointment;
  if (!person || FREEING_APPOINTMENT_STATUSES.includes(appointment.status)) return;
  const date = appointment.scheduledStart.slice(0, 10);
  const time = appointment.scheduledStart.slice(11, 16);
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) return;
  const start = toMin(time);
  const { closed } = staffDay({ date, schedule, weekly: person.workingHours, entries: await listAvailability(db, person.publicId) });
  // shortcut: an appointment running past midnight is checked against its start day only; split it per day if overnight appointments appear.
  const off = closedBetween(closed, start, start + appointment.durationMinutes);
  if (off) {
    throw new RpcError({
      status: 409,
      code: "STAFF_CLOSED",
      message: "This staff member is off at that time.",
      details: { availability: off.entry.id ?? null, notes: off.entry.notes ?? null },
    });
  }
}

export const listServiceAppointments = defineHandler("serviceAppointments.listServiceAppointments", async ({ db, args }) => {
  const rows = await db.select().from(serviceAppointments);
  return rows
    .filter((r) => r.deletedAt == null)
    .filter((r) => (args.status ? r.status === args.status : true))
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
    .map(buildResponse);
});

const getServiceAppointment = defineHandler("serviceAppointments.getServiceAppointment", async ({ db, args }) => {
  const r = await findByPublicId(db, serviceAppointments, String(args.id));
  if (!r || r.deletedAt != null) return null;
  return buildResponse(r);
});

/** The longest period one search for free times covers: a quarter. */
const SLOT_DAYS_MAX = 92;

/**
 * A staff member's free slots on the internal schedule, day by day from
 * `from` (today by default) through `to`: their working hours (on the
 * business's hours as fallback) on the slot grid, minus business closures,
 * their time off (staffAvailability), breaks and live appointments, and minus slots already
 * past in the business time zone. The duration is the topic's (with the
 * staff member's override, rounded as the schedule says), or `durationMinutes`.
 */
const getAvailableSlots = defineHandler("serviceAppointments.getAvailableSlots", async ({ db, session, args }) => {
  const schedule = await readSchedule(db);
  const staff = await getPersonnel(db, args.staffId);
  if (!staff) throw recordNotFound("personnel");
  let duration: number | undefined = args.durationMinutes ?? undefined;
  if (args.serviceId) {
    const topic = await getService(db, args.serviceId);
    if (!topic) throw recordNotFound("product_service");
    if (!staffOffersTopic(staff, topic.publicId)) throw new HttpError(409, "This staff member cannot perform the appointment topic.");
    if (topic.locationId && staff.locationId && topic.locationId !== staff.locationId) {
      throw new HttpError(409, "This staff member works at another location than this service");
    }
    duration ??= topicForStaff({ id: topic.publicId, appointmentDurationMinutes: topic.appointmentDurationMinutes }, staff).durationMinutes;
  }
  const durationMinutes = roundedServiceDuration(duration ?? schedule.slotMinutes, schedule);
  const from = typeof args.from === "string" ? args.from : session.today;
  const last = typeof args.to === "string" ? args.to : addDays(from, 13);
  if (last < from) throw new HttpError(400, "End date must be on or after the start date");
  if (last > addDays(from, SLOT_DAYS_MAX)) throw new HttpError(400, "Free times are given for at most {{days}} days at once", { days: SLOT_DAYS_MAX });
  const existing = (await staffAppointments(db, staff.publicId)).filter(
    (appointment) =>
      appointment.publicId !== args.excludeAppointmentId &&
      appointment.scheduledStart >= from &&
      appointment.scheduledStart <= `${last}T23:59`,
  );
  const entries = await listAvailability(db, staff.publicId);
  const notBeforeMs = Date.now();
  const days: Array<{ date: string; slots: string[] }> = [];
  for (let date = from; date <= last; date = addDays(date, 1)) {
    const day = staffDay({ date, schedule, weekly: staff.workingHours, entries });
    const bookings: Booking[] = existing.flatMap((appointment) => {
      const startTime = appointment.scheduledStart.slice(11, 16);
      if (!appointment.scheduledStart.startsWith(date) || !TIME_RE.test(startTime)) return [];
      const start = toMin(startTime);
      // Saved without an end (an agent booking, say), it lasts its duration, as the schedule grid draws it.
      if (!appointment.scheduledEnd) {
        return [{ start, end: Math.min(start + (appointment.durationMinutes ?? DEFAULT_APPOINTMENT_MINUTES), DAY_MINUTES) }];
      }
      const endTime = appointment.scheduledEnd.startsWith(date) ? appointment.scheduledEnd.slice(11, 16) : "";
      // An appointment running past midnight holds the rest of its start day.
      return [{ start, end: TIME_RE.test(endTime) && toMin(endTime) > start ? toMin(endTime) : DAY_MINUTES }];
    });
    const slots = slotStarts({
      hours: { open: day.hours.open, from: toMin(day.hours.from), to: toMin(day.hours.to) },
      durationMinutes,
      schedule,
      bookings,
      blocked: [...day.closed, ...(day.breakTime ? [day.breakTime] : [])],
    })
      .filter((start) => slotIsFree(start, start + durationMinutes, bookings, schedule.bufferMinutes))
      .map(toHHMM)
      .filter((time) => (zonedDateTimeToUtc(`${date}T${time}`, session.timeZone)?.getTime() ?? Number.NaN) >= notBeforeMs);
    if (slots.length > 0) days.push({ date, slots });
  }
  return { durationMinutes, days };
});

const upsertServiceAppointment = defineHandler("serviceAppointments.upsertServiceAppointment", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const db = tx;

      const existing = args.id ? await findForUpsert(db, serviceAppointments, args.id, expectedVersion) : null;
      const vehicleWasProvided = args.vehicleId !== undefined;
      const vehicle = args.vehicleId ? await findLive(db, vehicles, args.vehicleId) : null;
      if (args.vehicleId && !vehicle) throw recordNotFound("vehicle");
      const assignedPerson = args.personnelId ? await getPersonnel(db, args.personnelId) : null;
      if (args.personnelId && !assignedPerson) throw recordNotFound("personnel");
      const service = args.serviceId ? await getService(db, args.serviceId) : null;
      if (args.serviceId && !service) throw recordNotFound("product_service");
      let customerId: string | null = null;
      let selectedCustomer: typeof customers.$inferSelect | null = null;
      if (args.customerId) {
        const c = await findLive(db, customers, args.customerId);
        if (!c) throw recordNotFound("customer");
        selectedCustomer = c;
        customerId = c.publicId;
      } else if (vehicle?.customerId) {
        customerId = vehicle.customerId;
      }

      // The service as this staff member does it, with their own length and price: what the free times were found for.
      // One with no length of its own leaves the appointment the length it had.
      const topic = service
        ? topicForStaff(
            { id: service.publicId, appointmentDurationMinutes: service.appointmentDurationMinutes ?? existing?.durationMinutes, defaultPrice: service.defaultPrice },
            assignedPerson ?? undefined,
          )
        : null;
      const scheduledStart: string = args.scheduledStart;
      const sentEnd = toOptionalString(args.scheduledEnd);
      // With the same service an edit that sends no length keeps the one it had.
      const hadMinutes = existing?.scheduledStartUtc && existing.scheduledEndUtc && existing.serviceId === (service?.publicId ?? null)
        ? minutesBetween(existing.scheduledStartUtc, existing.scheduledEndUtc)
        : undefined;
      // Appointment times are wall-clock times in the one business time zone. An end that is sent decides the length.
      const utcRange = appointmentUtcRange({
        scheduledStart,
        scheduledEnd: sentEnd,
        durationMinutes:
          args.durationMinutes ?? hadMinutes ?? topic?.durationMinutes ?? existing?.durationMinutes ?? DEFAULT_APPOINTMENT_MINUTES,
        timeZone: session.timeZone,
      });
      if (!utcRange) throw new HttpError(400, "Invalid appointment date/time");
      const lengthMinutes = minutesBetween(utcRange.start, utcRange.end);
      // Where the clocks go back, one hour's times come twice and are read as one of the two. An end in the other
      // one is not written down, for it would move with the next edit: the minutes say it.
      const workedOutEnd = dateTimeInTimeZone(session.timeZone, utcRange.end);
      const endReadsBack = zonedDateTimeToUtc(workedOutEnd, session.timeZone)?.getTime() === utcRange.end.getTime();
      const publicId = existing
        ? existing.publicId
        : args.id
          ? normalizePublicId(args.id)
          : allocatePublicId(db, "serviceAppointments");
      const status = args.status ?? existing?.status ?? DEFAULT_APPOINTMENT_STATUS;
      assertStatusChange(APPOINTMENT_MACHINE, existing?.status ?? null, status, "appointment");
      const source = toOptionalString(args.source) ?? existing?.source ?? "internal";
      // An edit that keeps its staff member and time keeps the slot it already holds, also under time off recorded over it since.
      const keepsSlot =
        existing != null &&
        !FREEING_APPOINTMENT_STATUSES.includes(existing.status) &&
        existing.personnelId === (assignedPerson?.publicId ?? null) &&
        existing.scheduledStartUtc?.getTime() === utcRange.start.getTime() &&
        existing.scheduledEndUtc?.getTime() === utcRange.end.getTime();
      if (!keepsSlot) {
        await assertStaffNotClosed(db, await readSchedule(db), {
          person: assignedPerson,
          status,
          scheduledStart,
          durationMinutes: lengthMinutes,
        });
        assertStaffSlotFree(db, {
          publicId,
          personnelId: assignedPerson?.publicId ?? null,
          status,
          startMs: utcRange.start.getTime(),
          endMs: utcRange.end.getTime(),
        });
      }
      const now = Date.now();
      const providedLocationId =
        await optionalLocation(db, args.locationId);
      const { currency } = await readSettings(db);
      const rawTotalPrice = args.totalPrice ?? topic?.price ?? null;
      const payload = {
        vehicleId: vehicleWasProvided ? vehicle?.publicId ?? null : existing?.vehicleId ?? null,
        customerId,
        customerName: selectedCustomer ? customerDisplayName(selectedCustomer) : toOptionalString(args.customerName),
        customerPhone: selectedCustomer?.phone ?? toOptionalPhone(args.customerPhone, { businessCountry: session.businessCountry }),
        customerEmail: selectedCustomer?.email ?? toOptionalString(args.customerEmail),
        personnelId: assignedPerson?.publicId ?? null,
        serviceId: service?.publicId ?? null,
        durationMinutes: appointmentMinutes(lengthMinutes) ?? APPOINTMENT_MINUTES.min,
        totalPrice: rawTotalPrice == null ? null : roundMoney(rawTotalPrice, currency),
        source,
        scheduledStart,
        scheduledEnd: sentEnd ?? (endReadsBack ? workedOutEnd : null),
        scheduledStartUtc: utcRange.start,
        scheduledEndUtc: utcRange.end,
        bayLabel: toOptionalString(args.bayLabel),
        status,
        // Left out, an edit keeps the type it had.
        appointmentType: args.appointmentType ?? existing?.appointmentType ?? "service",
        notes: toOptionalString(args.notes),
      };
      if (existing) {
        await updateVersioned(db, serviceAppointments, existing, expectedVersion, {
          ...payload,
          ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
        });
      } else {
        await db.insert(serviceAppointments).values({
publicId, // New appointments follow the assigned staff member's schedule and use their location.
          locationId: providedLocationId ?? (await resolveLocation(db, undefined, assignedPerson?.locationId, vehicle?.locationId)),
          ...createStamp(now), ...payload,
        });
      }
      const saved = (await findByPublicId(db, serviceAppointments, publicId))!;
      await logEntityActivity(
        { db, session, args },
        { action: existing ? "update" : "create", entityType: "service_appointment", before: existing, after: saved },
      );
      return {
        result: buildResponse(saved),
      };
    },
  );
});

const deleteServiceAppointment = defineHandler("serviceAppointments.deleteServiceAppointment", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, serviceAppointments, { id: args.id, expectedVersion, entityType: "service_appointment" });
    return { result: { success: true } };
  }));

const updateServiceAppointmentStatus = defineHandler("serviceAppointments.updateServiceAppointmentStatus", async ({ pool, session, args }) => {
  const id = normalizePublicId(args.id);
  const status = args.status;
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = await requireRecord(tx, serviceAppointments, id, "service_appointment", expectedVersion);
      assertVersion(existing, expectedVersion);
      if (existing.status === status) {
        return {
          result: buildResponse(existing),
        };
      }
      assertStatusChange(APPOINTMENT_MACHINE, existing.status, status, "appointment");
      // Reopening a cancelled or no-show appointment takes its slot back, if it is still free and staff are not closed.
      // Any other change keeps a slot it already holds, also under time off recorded over it since.
      if (FREEING_APPOINTMENT_STATUSES.includes(existing.status) && existing.scheduledStartUtc && existing.scheduledEndUtc) {
        const assignedPerson = existing.personnelId ? await findLive(tx, personnel, existing.personnelId) : null;
        await assertStaffNotClosed(tx, await readSchedule(tx), {
          person: assignedPerson,
          status,
          scheduledStart: existing.scheduledStart,
          durationMinutes: minutesBetween(existing.scheduledStartUtc, existing.scheduledEndUtc),
        });
        assertStaffSlotFree(tx, {
          publicId: existing.publicId,
          personnelId: existing.personnelId,
          status,
          startMs: existing.scheduledStartUtc.getTime(),
          endMs: existing.scheduledEndUtc.getTime(),
        });
      }
      const updated = await updateVersioned(tx, serviceAppointments, existing, expectedVersion, { status });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "service_appointment", before: existing, after: updated },
      );
      return {
        result: buildResponse(updated),
      };
    },
  );
});

/**
 * The one way an appointment becomes a repair order: a draft order for its
 * vehicle and customer, at the appointment's location (else the vehicle's),
 * with the appointment's notes as the complaint, opening its check-in entry as
 * any new order does, and the appointment moves to in progress. Repeating it
 * returns that same order.
 */
const convertAppointmentToRepairOrder = defineHandler("serviceAppointments.convertAppointmentToRepairOrder", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = await requireRecord(tx, serviceAppointments, args.id, "service_appointment", expectedVersion);
      assertVersion(existing, expectedVersion);
      if (existing.repairOrderId) {
        return {
          result: { repairOrderPublicId: existing.repairOrderId },
        };
      }
      if (!existing.vehicleId) throw new HttpError(409, "Appointment vehicle missing");
      // A cancelled, missed or finished visit has no work left to open an order for.
      if (!UPCOMING_APPOINTMENT_STATUSES.includes(existing.status as AppointmentStatus)) {
        throw new HttpError(409, "Only an upcoming appointment can be converted to a repair order");
      }
      const vehicle = await findLive(tx, vehicles, existing.vehicleId);
      const repairOrderPublicId = allocatePublicId(tx, "repairOrders");
      await createRepairOrder({ db: tx, session, args }, {
        publicId: repairOrderPublicId,
        vehicle,
        customer: existing.customerId ? await findLive(tx, customers, existing.customerId) : null,
        locationId: await resolveLocation(tx, undefined, existing.locationId, vehicle?.locationId),
        header: {
          vehicleId: existing.vehicleId,
          customerId: existing.customerId,
          status: DEFAULT_REPAIR_ORDER_STATUS,
          openedAt: session.today,
          mileageAtService: vehicle?.mileage ?? null,
          complaint: existing.notes,
          technicianId: existing.personnelId,
        },
      });
      const updated = await updateVersioned(tx, serviceAppointments, existing, undefined, { repairOrderId: repairOrderPublicId, status: "in_progress" });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "service_appointment", before: existing, after: updated },
      );
      return {
        result: { repairOrderPublicId },
      };
    },
  );
});

export const serviceAppointmentHandlers = {
  "serviceAppointments.listServiceAppointments": listServiceAppointments,
  "serviceAppointments.getServiceAppointment": getServiceAppointment,
  "serviceAppointments.getAvailableSlots": getAvailableSlots,
  "serviceAppointments.upsertServiceAppointment": upsertServiceAppointment,
  "serviceAppointments.deleteServiceAppointment": deleteServiceAppointment,
  "serviceAppointments.updateServiceAppointmentStatus": updateServiceAppointmentStatus,
  "serviceAppointments.convertAppointmentToRepairOrder": convertAppointmentToRepairOrder,
} satisfies RpcTable<RpcHandler>;
