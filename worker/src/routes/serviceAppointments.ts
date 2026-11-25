import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { requireLocation, resolveRequiredLocation } from "./locationsPostgres";
import {
  customers,
  locations,
  personnel,
  productsServices,
  repairOrders,
  serviceAppointments,
  settings,
  vehicles,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { RpcError } from "../lib/rpc-error";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
} from "../lib/mutation-races";
import { appointmentUtcRange, businessToday, computerTimeZone } from "../lib/zonedDateTime";
import { sendMailWithIntent } from "../lib/resend-effect";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Appointment = typeof serviceAppointments.$inferSelect;

function isSlotConstraintConflict(error: unknown) {
  const candidate = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  return (
    candidate?.code === "23P01" ||
    candidate?.cause?.code === "23P01" ||
    candidate?.constraint === "service_appointments_active_personnel_slot" ||
    candidate?.cause?.constraint ===
      "service_appointments_active_personnel_slot"
  );
}

function versionConflict(
  expectedVersion: number,
  current: Appointment | null,
): never {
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
const buildResponse = (r: Appointment) => ({ ...r, id: r.publicId });
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"]/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[
        character
      ]!,
  );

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
  const rows = await db
    .select()
    .from(personnel)
    .where(
      and(eq(personnel.organizationId, orgId), eq(personnel.publicId, norm)),
    )
    .limit(1);
  return rows[0] && rows[0].deletedAt == null && rows[0].isActive !== false
    ? rows[0]
    : null;
}

async function getService(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(productsServices)
    .where(
      and(
        eq(productsServices.organizationId, orgId),
        eq(productsServices.publicId, norm),
      ),
    )
    .limit(1);
  return rows[0] && rows[0].deletedAt == null && rows[0].isActive !== false
    ? rows[0]
    : null;
}

async function getAppointmentTimeZone(
  db: Db,
  orgId: string,
  requested: unknown,
) {
  const candidate = typeof requested === "string" ? requested.trim() : "";
  if (candidate) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: candidate }).format();
      return candidate;
    } catch {
      throw new HttpError(400, "Invalid appointment timezone");
    }
  }

  const rows = await db
    .select({ data: settings.data })
    .from(settings)
    .where(eq(settings.organizationId, orgId))
    .limit(1);
  const data = rows[0]?.data as { booking?: { timezone?: unknown } } | null;
  const configured = data?.booking?.timezone;
  if (typeof configured === "string" && configured.trim()) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: configured }).format();
      return configured;
    } catch {
      // Fall through to the computer's zone, as the web-era Worker has no business file.
    }
  }
  return computerTimeZone();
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

const emailServiceAppointmentConfirmation: RpcHandler = async ({
  db,
  env,
  pool,
  session,
  args,
}) => {
  const orgId = session.organizationId;
  const appointment = await getRow(db, orgId, String(args.id));
  if (
    !appointment ||
    appointment.isActive === false ||
    appointment.deletedAt != null
  ) {
    throw new HttpError(404, "Appointment not found");
  }
  if (appointment.source === "closure") {
    throw new HttpError(400, "Closures cannot receive confirmation emails");
  }
  if (!appointment.customerPublicId) {
    throw new HttpError(400, "Anonymous appointments cannot receive confirmation emails");
  }
  const customer = await getCustomer(db, orgId, appointment.customerPublicId);
  const recipient = customer?.email?.trim();
  if (!customer || !recipient) {
    throw new HttpError(400, "The selected customer has no email address");
  }

  const [assignedPerson, service, locationRows, settingRows] = await Promise.all([
    appointment.personnelPublicId
      ? getPersonnel(db, orgId, appointment.personnelPublicId)
      : null,
    appointment.servicePublicId
      ? getService(db, orgId, appointment.servicePublicId)
      : null,
    appointment.locationId
      ? db
          .select({ name: locations.name })
          .from(locations)
          .where(
            and(
              eq(locations.organizationId, orgId),
              eq(locations.publicId, appointment.locationId),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
    db
      .select({ data: settings.data })
      .from(settings)
      .where(eq(settings.organizationId, orgId))
      .limit(1),
  ]);
  const booking = (settingRows[0]?.data as {
    booking?: { defaultLanguage?: unknown; timezone?: unknown };
  } | null)?.booking;
  const language = booking?.defaultLanguage === "en" ? "en" : "el";
  const locale = language === "en" ? "en-GB" : "el-GR";
  const timeZone = await getAppointmentTimeZone(db, orgId, booking?.timezone);
  const scheduledAt = appointment.scheduledStartUtc
    ? new Date(appointment.scheduledStartUtc)
    : new Date(appointment.scheduledStart);
  const formattedDate = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(scheduledAt);
  const formattedTime = new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(scheduledAt);
  const customerName = customer.companyName || customer.fullName;
  const serviceName = service?.customName || (language === "en" ? "Appointment" : "Ραντεβού");
  const staffName = assignedPerson?.fullName;
  const locationName = locationRows[0]?.name;
  const subject =
    language === "en"
      ? `Appointment confirmation · ${formattedDate}`
      : `Επιβεβαίωση ραντεβού · ${formattedDate}`;
  const details = [
    `${language === "en" ? "Topic" : "Θέμα"}: ${serviceName}`,
    `${language === "en" ? "Date" : "Ημερομηνία"}: ${formattedDate}`,
    `${language === "en" ? "Time" : "Ώρα"}: ${formattedTime}`,
    ...(staffName
      ? [`${language === "en" ? "Staff member" : "Μέλος προσωπικού"}: ${staffName}`]
      : []),
    ...(locationName
      ? [`${language === "en" ? "Location" : "Τοποθεσία"}: ${locationName}`]
      : []),
  ];
  const text =
    language === "en"
      ? `Hello ${customerName},\n\nYour appointment is confirmed.\n\n${details.join("\n")}`
      : `Γεια σας ${customerName},\n\nΤο ραντεβού σας επιβεβαιώθηκε.\n\n${details.join("\n")}`;
  const html = `<p>${escapeHtml(
    language === "en" ? `Hello ${customerName},` : `Γεια σας ${customerName},`,
  )}</p><p>${
    language === "en"
      ? "Your appointment is confirmed."
      : "Το ραντεβού σας επιβεβαιώθηκε."
  }</p><ul>${details
    .map((detail) => `<li>${escapeHtml(detail)}</li>`)
    .join("")}</ul>`;

  const activePool = pool ?? createPool(env);
  try {
    const clientMutationId = String(args.clientMutationId ?? "");
    const delivery = await sendMailWithIntent({
      env,
      pool: activePool,
      scopeType: "organization",
      scopeId: orgId,
      operation: "serviceAppointments.emailServiceAppointmentConfirmation",
      clientMutationId,
      providerIdempotencyKey: `appointment-confirmation:${orgId}:${appointment.publicId}:${clientMutationId}`,
      request: {
        appointmentPublicId: appointment.publicId,
        customerPublicId: customer.publicId,
      },
      actorUserId: session.userId,
      mail: { to: recipient, subject, text, html },
    });
    return {
      sent: !delivery.skipped,
      skipped: delivery.skipped,
      to: recipient,
    };
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const upsertServiceAppointment: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "serviceAppointments.upsertServiceAppointment",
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
  const db = tx;
  const appointmentLockId = args.id
    ? normalizePublicId(String(args.id))
    : String(args.syncId ?? args.clientMutationId);
  await lockMutationResources(tx, [
    { table: "service_appointments", publicId: appointmentLockId },
    ...(args.personnelId
      ? [{ table: "personnel", publicId: String(args.personnelId) }]
      : []),
  ]);

  const existing = args.id ? await getRow(db, orgId, String(args.id)) : null;
  const vehicleWasProvided = args.vehicleId !== undefined;
  const vehicle = args.vehicleId
    ? await getVehicle(db, orgId, String(args.vehicleId))
    : null;
  if (args.vehicleId && !vehicle) throw new HttpError(404, "Vehicle not found");
  const assignedPerson = args.personnelId
    ? await getPersonnel(db, orgId, String(args.personnelId))
    : null;
  if (args.personnelId && !assignedPerson) {
    throw new HttpError(404, "Personnel record not found");
  }
  const service = args.serviceId
    ? await getService(db, orgId, String(args.serviceId))
    : null;
  if (args.serviceId && !service) {
    throw new HttpError(404, "Appointment topic not found");
  }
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
    Number(args.durationMinutes) >= 5
      ? Math.min(1440, Math.trunc(Number(args.durationMinutes)))
      : service?.appointmentDurationMinutes ?? existing?.durationMinutes ?? 30;
  const timeZone = await getAppointmentTimeZone(db, orgId, args.timezone);
  const utcRange = appointmentUtcRange({
    scheduledStart,
    scheduledEnd: toOptionalString(args.scheduledEnd),
    durationMinutes,
    timeZone,
  });
  if (!utcRange) {
    throw new HttpError(400, "Invalid appointment date/time");
  }
  if (assignedPerson) {
    const startMs = utcRange.start.getTime();
    const requestedEndMs = utcRange.end.getTime();
    const staffAppointments = await db
      .select()
      .from(serviceAppointments)
      .where(eq(serviceAppointments.organizationId, orgId));
    const conflict = staffAppointments.find((appointment) => {
      if (
        appointment.publicId === existing?.publicId ||
        appointment.deletedAt != null ||
        appointment.isActive === false ||
        appointment.personnelPublicId !== assignedPerson.publicId ||
        ["cancelled", "no_show"].includes(appointment.status)
      ) {
        return false;
      }
      const appointmentStart = appointment.scheduledStartUtc
        ? appointment.scheduledStartUtc.getTime()
        : new Date(appointment.scheduledStart).getTime();
      const appointmentEnd = appointment.scheduledEndUtc
        ? appointment.scheduledEndUtc.getTime()
        : appointment.scheduledEnd
          ? new Date(appointment.scheduledEnd).getTime()
          : appointmentStart + (appointment.durationMinutes ?? 30) * 60_000;
      return startMs < appointmentEnd && requestedEndMs > appointmentStart;
    });
    if (conflict) {
      throw new RpcError({
        status: 409,
        code: "SLOT_TAKEN",
        message: "This staff member already has an appointment at that time.",
        retryable: false,
      });
    }
  }
  const now = Date.now();
  const providedLocationId =
    args.locationId != null && String(args.locationId).trim() !== ""
      ? await requireLocation(db, orgId, args.locationId)
      : undefined;
  const payload = {
    vehicleId: vehicleWasProvided
      ? vehicle?.publicId ?? null
      : existing?.vehicleId ?? null,
    vehiclePublicId: vehicleWasProvided
      ? vehicle?.publicId ?? null
      : existing?.vehiclePublicId ?? null,
    customerId: customerPublicId,
    customerPublicId,
    customerName:
      selectedCustomer?.fullName ?? toOptionalString(args.customerName),
    customerPhone:
      selectedCustomer?.phone ?? toOptionalString(args.customerPhone),
    customerEmail:
      selectedCustomer?.email ?? toOptionalString(args.customerEmail),
    personnelPublicId: assignedPerson?.publicId ?? null,
    servicePublicId: service?.publicId ?? null,
    durationMinutes,
    totalPrice:
      args.totalPrice !== undefined && args.totalPrice !== null
        ? Number(args.totalPrice)
        : service?.defaultPrice ?? null,
    source: toOptionalString(args.source) ?? "internal",
    scheduledStart,
    scheduledEnd: toOptionalString(args.scheduledEnd),
    scheduledStartUtc: utcRange.start,
    scheduledEndUtc: utcRange.end,
    bayLabel: toOptionalString(args.bayLabel),
    assignedTechnicianName:
      assignedPerson?.fullName ?? toOptionalString(args.assignedTechnicianName),
    status: String(args.status ?? "scheduled"),
    appointmentType: String(args.appointmentType ?? "service"),
    notes: toOptionalString(args.notes),
    isActive: true as const,
  };
  const publicId = existing ? existing.publicId : args.id ? normalizePublicId(String(args.id)) : await allocatePublicId("serviceAppointments", (c) => existsPublicId(db, serviceAppointments, orgId, c));
  if (existing) {
    const updated = await db.update(serviceAppointments).set({
      ...payload,
      publicManageToken: existing.publicManageToken,
      ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
      ...(args.syncId ? { syncId: args.syncId } : {}),
      version: atomicVersionIncrement(serviceAppointments.version),
      updatedAt: now,
      updatedByUserId: userId,
    }).where(and(
      eq(serviceAppointments.id, existing.id),
      eq(serviceAppointments.organizationId, orgId),
      isNull(serviceAppointments.deletedAt),
      ...(expectedVersion == null
        ? []
        : [eq(serviceAppointments.version, expectedVersion)]),
    )).returning({ id: serviceAppointments.id });
    if (updated.length === 0) {
      versionConflict(
        expectedVersion ?? existing.version,
        await getRow(db, orgId, existing.publicId),
      );
    }
  } else {
    await db.insert(serviceAppointments).values({
      organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
      // New appointments follow the assigned staff member's schedule and use
      // their location when the organization still requires location routing.
      locationId:
        providedLocationId ??
        assignedPerson?.locationId ??
        vehicle?.locationId ??
        (await resolveRequiredLocation(db, orgId, undefined)),
      publicManageToken:
        toOptionalString(args.publicManageToken) ?? crypto.randomUUID(),
      ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
    });
  }
  const saved = (await getRow(db, orgId, publicId))!;
  if (existing) {
    await logEntityActivity({ db, session, args }, { action: "update", entityType: "service_appointment", before: existing, after: saved });
  } else {
    await logEntityActivity({ db, session, args }, { action: "create", entityType: "service_appointment", before: null, after: saved });
  }
  return {
    result: buildResponse(saved),
    entityKinds: ["serviceAppointments"],
    touchedSyncIds: [String(saved.syncId ?? args.syncId ?? saved.publicId)],
  };
      },
    );
  } catch (error) {
    if (isSlotConstraintConflict(error)) {
      throw new RpcError({
        status: 409,
        code: "SLOT_TAKEN",
        message: "That staff member is already reserved for this time.",
        retryable: false,
      });
    }
    throw error;
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteServiceAppointment: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = normalizePublicId(String(args.id));
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "serviceAppointments.deleteServiceAppointment",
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
          { table: "service_appointments", publicId: id },
        ]);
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
          .where(
            and(
              eq(serviceAppointments.id, existing.id),
              eq(serviceAppointments.organizationId, orgId),
              isNull(serviceAppointments.deletedAt),
              ...(expectedVersion == null
                ? []
                : [eq(serviceAppointments.version, expectedVersion)]),
            ),
          )
          .returning({ id: serviceAppointments.id });
        if (deleted.length === 0) {
          versionConflict(
            expectedVersion ?? existing.version,
            await getRow(tx, orgId, existing.publicId),
          );
        }
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "delete",
            entityType: "service_appointment",
            before: existing,
            after: null,
          },
        );
        return {
          result: { success: true },
          entityKinds: ["serviceAppointments"],
          touchedSyncIds: [
            String(existing.syncId ?? args.syncId ?? existing.publicId),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const updateServiceAppointmentStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = normalizePublicId(String(args.id));
  const status = String(args.status);
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "serviceAppointments.updateServiceAppointmentStatus",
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
          { table: "service_appointments", publicId: id },
        ]);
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
            touchedSyncIds: [
              String(existing.syncId ?? args.syncId ?? existing.publicId),
            ],
          };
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
          .where(
            and(
              eq(serviceAppointments.id, existing.id),
              eq(serviceAppointments.organizationId, orgId),
              isNull(serviceAppointments.deletedAt),
              ...(expectedVersion == null
                ? []
                : [eq(serviceAppointments.version, expectedVersion)]),
            ),
          )
          .returning({ id: serviceAppointments.id });
        if (updatedRows.length === 0) {
          versionConflict(
            expectedVersion ?? existing.version,
            await getRow(tx, orgId, existing.publicId),
          );
        }
        const updated = (await getRow(tx, orgId, existing.publicId))!;
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "update",
            entityType: "service_appointment",
            before: existing,
            after: updated,
          },
        );
        return {
          result: buildResponse(updated),
          entityKinds: ["serviceAppointments"],
          touchedSyncIds: [
            String(updated.syncId ?? args.syncId ?? updated.publicId),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const convertAppointmentToRepairOrder: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "serviceAppointments.convertAppointmentToRepairOrder",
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
        const appointmentId = String(args.id);
        await lockMutationResources(tx, [
          { table: "service_appointments", publicId: appointmentId },
          ...(args.repairOrderId
            ? [{ table: "repair_orders", publicId: String(args.repairOrderId) }]
            : []),
        ]);
        const existing = await getRow(tx, orgId, appointmentId);
        if (!existing || existing.deletedAt != null || existing.isActive === false) {
          throw new HttpError(404, "Appointment not found");
        }
        if (expectedVersion != null && existing.version !== expectedVersion) {
          versionConflict(expectedVersion, existing);
        }

        if (existing.repairOrderId) {
          return {
            result: { repairOrderPublicId: existing.repairOrderId },
            entityKinds: ["serviceAppointments", "repairOrders"],
            touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
          };
        }

        let repairOrderPublicId: string;
        let repairOrderSyncId: string;
        if (args.repairOrderId) {
          const normalized = safeNormalizePublicId(String(args.repairOrderId));
          const claimed = normalized
            ? (
                await tx
                  .select()
                  .from(repairOrders)
                  .where(
                    and(
                      eq(repairOrders.organizationId, orgId),
                      eq(repairOrders.publicId, normalized),
                      isNull(repairOrders.deletedAt),
                    ),
                  )
                  .limit(1)
              )[0]
            : undefined;
          if (claimed) {
            repairOrderPublicId = claimed.publicId;
            repairOrderSyncId = String(claimed.syncId ?? claimed.publicId);
          } else {
            repairOrderPublicId = normalizePublicId(String(args.repairOrderId));
            repairOrderSyncId = String(args.syncId ?? repairOrderPublicId);
          }
        } else {
          repairOrderPublicId = await allocatePublicId(
            "repairOrders",
            (candidate) => existsPublicId(tx, repairOrders, orgId, candidate),
          );
          repairOrderSyncId = String(args.syncId ?? repairOrderPublicId);
        }

        const existingRepairOrder = (
          await tx
            .select()
            .from(repairOrders)
            .where(
              and(
                eq(repairOrders.organizationId, orgId),
                eq(repairOrders.publicId, repairOrderPublicId),
                isNull(repairOrders.deletedAt),
              ),
            )
            .limit(1)
        )[0];
        if (!existingRepairOrder) {
          if (!existing.vehicleId) {
            throw new HttpError(409, "Appointment vehicle missing");
          }
          const now = Date.now();
          const vehicle = await getVehicle(tx, orgId, existing.vehicleId);
          await tx.insert(repairOrders).values({
            organizationId: orgId,
            publicId: repairOrderPublicId,
            createdAt: now,
            createdByUserId: userId,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
            vehicleId: existing.vehicleId,
            vehiclePublicId: vehicle?.publicId ?? existing.vehiclePublicId,
            customerId: existing.customerId,
            customerPublicId: existing.customerPublicId,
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
        }

        const now = Date.now();
        const updated = await tx
          .update(serviceAppointments)
          .set({
            repairOrderId: repairOrderPublicId,
            repairOrderPublicId,
            status: "in_progress",
            version: atomicVersionIncrement(serviceAppointments.version),
            updatedAt: now,
            updatedByUserId: userId,
          })
          .where(
            and(
              eq(serviceAppointments.id, existing.id),
              eq(serviceAppointments.version, expectedVersion ?? existing.version),
              isNull(serviceAppointments.deletedAt),
            ),
          )
          .returning();
        if (updated.length === 0) {
          versionConflict(
            expectedVersion ?? existing.version,
            await getRow(tx, orgId, existing.publicId),
          );
        }
        return {
          result: { repairOrderPublicId },
          entityKinds: ["serviceAppointments", "repairOrders"],
          touchedSyncIds: [
            String(existing.syncId ?? existing.publicId),
            repairOrderSyncId,
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const serviceAppointmentHandlers: Record<string, RpcHandler> = {
  "serviceAppointments.listServiceAppointments": listServiceAppointments,
  "serviceAppointments.getServiceAppointment": getServiceAppointment,
  "serviceAppointments.emailServiceAppointmentConfirmation": emailServiceAppointmentConfirmation,
  "serviceAppointments.upsertServiceAppointment": upsertServiceAppointment,
  "serviceAppointments.deleteServiceAppointment": deleteServiceAppointment,
  "serviceAppointments.updateServiceAppointmentStatus": updateServiceAppointmentStatus,
  "serviceAppointments.convertAppointmentToRepairOrder": convertAppointmentToRepairOrder,
};

export const serviceAppointmentMutations = [
  "serviceAppointments.upsertServiceAppointment",
  "serviceAppointments.deleteServiceAppointment",
  "serviceAppointments.updateServiceAppointmentStatus",
  "serviceAppointments.emailServiceAppointmentConfirmation",
  "serviceAppointments.convertAppointmentToRepairOrder",
];
