// Vehicles on the business file (ADR-0002). A vehicle change writes the
// vehicle alone: never a repair order, appointment, sale, rental or stock
// movement.
import { and, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { addDays, businessToday, startOfDayInTimeZone } from "../../../src/shared/business-dates";
import { ON_RENT_STATUSES, OPEN_REPAIR_ORDER_STATUSES, UPCOMING_APPOINTMENT_STATUSES } from "../../../src/shared/vocabularies";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { guardDelete } from "../local/deleteGuard";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { customers, vehicles } from "../local/schema";
import { HttpError } from "../session";
import { catalogHandlers } from "./catalog";
import { customerHandlers } from "./customers";
import { inventoryHandlers } from "./inventory";
import { requireLocation, resolveRequiredLocation } from "./locations";
import { mapCustomer } from "./customers";
import { rentalAgreementHandlers } from "./rentalAgreements";
import { repairOrderHandlers } from "./repairOrders";
import { serviceAppointmentHandlers } from "./serviceAppointments";
import type { LocalRpcCtx, LocalRpcHandler as RpcHandler } from "./types";
import { vehicleSalesListingHandlers } from "./vehicleSalesListings";

type Vehicle = typeof vehicles.$inferSelect;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);

function buildVehicleResponse(v: Vehicle) {
  return { ...v, id: v.publicId };
}

async function getVehicleRow(db: Db, orgId: string, pid: string): Promise<Vehicle | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(vehicles)
    .where(and(eq(vehicles.organizationId, orgId), eq(vehicles.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

async function resolveCustomer(db: Db, orgId: string, customerPublicId?: string | null) {
  if (!customerPublicId) return null;
  const norm = safeNormalizePublicId(customerPublicId);
  const rows = norm
    ? await db.select().from(customers).where(and(eq(customers.organizationId, orgId), eq(customers.publicId, norm))).limit(1)
    : [];
  const c = rows[0];
  if (!c || c.deletedAt != null) throw new HttpError(404, "Customer not found");
  return c.publicId;
}

function buildPayload(args: Record<string, any>, customerPublicId: string | null, today: string) {
  const make = String(args.make ?? "").trim();
  const model = String(args.model ?? "").trim();
  if (!make || !model) throw new HttpError(400, "Make and model are required");
  const mileage = args.mileage ?? null;
  return {
    ownership: String(args.ownership ?? "customer"),
    customerId: customerPublicId,
    customerPublicId,
    vin: toOptionalString(args.vin),
    licensePlate: toOptionalString(args.licensePlate),
    make,
    model,
    year: args.year ?? null,
    trim: toOptionalString(args.trim),
    bodyType: toOptionalString(args.bodyType),
    fuelType: toOptionalString(args.fuelType),
    transmission: toOptionalString(args.transmission),
    color: toOptionalString(args.color),
    engineSizeCc: args.engineSizeCc ?? null,
    enginePowerKw: args.enginePowerKw ?? null,
    driveType: toOptionalString(args.driveType),
    mileage,
    mileageUpdatedAt: typeof mileage === "number" ? today : undefined,
    firstRegistrationDate: toOptionalString(args.firstRegistrationDate),
    nextServiceDueDate: toOptionalString(args.nextServiceDueDate),
    nextServiceDueMileage: args.nextServiceDueMileage ?? null,
    motDueDate: toOptionalString(args.motDueDate),
    insuranceExpiryDate: toOptionalString(args.insuranceExpiryDate),
    notes: toOptionalString(args.notes),
    isActive: true as const,
  };
}

const listVehicles: RpcHandler = async ({ db, session, args }) => {
  const rows = await db.select().from(vehicles).where(eq(vehicles.organizationId, session.organizationId));
  return rows
    .filter((v) => v.isActive !== false && v.deletedAt == null)
    .filter((v) => (args.ownership ? v.ownership === args.ownership : true))
    .sort((l, r) => `${l.make} ${l.model}`.toLowerCase().localeCompare(`${r.make} ${r.model}`.toLowerCase()))
    .map(buildVehicleResponse);
};

const getVehicle: RpcHandler = async ({ db, session, args }) => {
  const v = await getVehicleRow(db, session.organizationId, String(args.id));
  if (!v || v.isActive === false || v.deletedAt != null) return null;
  return buildVehicleResponse(v);
};

const upsertVehicle: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation({
    pool, organizationId: orgId, operationName: "vehicles.upsertVehicle",
    clientMutationId: String(args.clientMutationId ?? ""), request: args,
    expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [{
      table: "vehicles",
      publicId: args.id
        ? normalizePublicId(String(args.id))
        : String(args.syncId ?? args.clientMutationId),
    }]);
    const existing = args.id ? await getVehicleRow(tx, orgId, String(args.id)) : null;
    if (existing?.deletedAt != null) throw new HttpError(409, "Vehicle was deleted");
    // A vehicle saved with no ownership is a customer's (buildPayload), so it keeps its customer.
    const customerPublicId = (args.ownership ?? "customer") === "customer" ? await resolveCustomer(tx, orgId, args.customerId) : null;
    const providedLocationId = args.locationId != null && String(args.locationId).trim() !== ""
      ? await requireLocation(tx, orgId, args.locationId)
      : undefined;
    const payload = buildPayload(args, customerPublicId, businessToday(session));
    const now = Date.now();
    let saved: Vehicle;
    if (existing) {
      const updated = await tx.update(vehicles).set({
        ...payload,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
        ...(args.syncId ? { syncId: args.syncId } : {}),
        version: atomicVersionIncrement(vehicles.version), updatedAt: now, updatedByUserId: userId,
      }).where(and(
        eq(vehicles.organizationId, orgId), eq(vehicles.publicId, existing.publicId), isNull(vehicles.deletedAt),
        ...(expectedVersion == null ? [] : [eq(vehicles.version, expectedVersion)]),
      )).returning();
      saved = expectedVersion == null ? updated[0]! : await resolveConditionalWrite({
        updated, expectedVersion, loadCurrent: () => getVehicleRow(tx, orgId, existing.publicId),
        safeCurrent: (row) => ({ id: row.publicId, make: row.make, model: row.model, mileage: row.mileage, version: row.version, deletedAt: row.deletedAt }),
      });
    } else {
      const publicId = args.id ? normalizePublicId(String(args.id)) : await allocatePublicId("vehicles", (candidate) => existsPublicId(tx, vehicles, orgId, candidate));
      saved = (await tx.insert(vehicles).values({
        organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
        locationId: providedLocationId ?? await resolveRequiredLocation(tx, orgId, undefined),
        ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
      }).returning())[0]!;
    }
    await logEntityActivity({ db: tx, session, args }, existing
      ? { action: "update", entityType: "vehicle", before: existing, after: saved }
      : { action: "create", entityType: "vehicle", before: null, after: saved });
    return { result: buildVehicleResponse(saved), entityKinds: ["vehicles"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
  });
};

const deleteVehicle: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation({
    pool,
    organizationId: orgId,
    operationName: "vehicles.deleteVehicle",
    clientMutationId: String(args.clientMutationId ?? ""),
    request: args,
    expectedVersion: args.expectedVersion,
    deviceId: args.deviceId,
    actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const publicId = normalizePublicId(String(args.id));
    await lockMutationResources(tx, [{ table: "vehicles", publicId }]);
    const existing = await getVehicleRow(tx, orgId, publicId);
    if (!existing) throw new HttpError(404, "Vehicle not found");
    const result = { success: true };
    if (existing.isActive === false || existing.deletedAt != null) {
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: [],
          expectedVersion,
          loadCurrent: () => getVehicleRow(tx, orgId, publicId),
          safeCurrent: (row) => ({
            id: row.publicId,
            make: row.make,
            model: row.model,
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
      }
      return {
        result,
        entityKinds: ["vehicles"],
        touchedSyncIds: [String(existing.syncId ?? args.syncId ?? publicId)],
      };
    }

    const now = Date.now();
    guardDelete(
      tx,
      orgId,
      "vehicle",
      publicId,
      args.cascade === true,
      { userId },
      now,
    );
    const updated = await tx.update(vehicles).set({
      isActive: false,
      deletedAt: now,
      deletedByUserId: userId,
      version: atomicVersionIncrement(vehicles.version),
      updatedAt: now,
      updatedByUserId: userId,
    }).where(and(
      eq(vehicles.organizationId, orgId),
      eq(vehicles.publicId, publicId),
      isNull(vehicles.deletedAt),
      ...(expectedVersion == null ? [] : [eq(vehicles.version, expectedVersion)]),
    )).returning();
    if (expectedVersion != null) {
      await resolveConditionalWrite({
        updated,
        expectedVersion,
        loadCurrent: () => getVehicleRow(tx, orgId, publicId),
        safeCurrent: (row) => ({
          id: row.publicId,
          make: row.make,
          model: row.model,
          version: row.version,
          deletedAt: row.deletedAt,
        }),
      });
    }
    await logEntityActivity(
      { db: tx, session, args },
      { action: "delete", entityType: "vehicle", before: existing, after: null },
    );
    return {
      result,
      entityKinds: ["vehicles"],
      touchedSyncIds: [String(existing.syncId ?? args.syncId ?? publicId)],
    };
  });
};

const updateVehicleMileage: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const mileage = Number(args.mileage);
  if (!Number.isFinite(mileage) || mileage < 0 || mileage > 99999999) {
    throw new HttpError(400, "Invalid mileage");
  }
  return runOrgMutation({
    pool, organizationId: orgId, operationName: "vehicles.updateVehicleMileage",
    clientMutationId: String(args.clientMutationId ?? ""), request: args,
    expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
    policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const publicId = normalizePublicId(String(args.id));
    const existing = await getVehicleRow(tx, orgId, publicId);
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Vehicle not found");
    const updatedRows = await tx.update(vehicles).set({
      mileage, mileageUpdatedAt: businessToday(session), version: atomicVersionIncrement(vehicles.version),
      updatedAt: Date.now(), updatedByUserId: userId,
    }).where(and(
      eq(vehicles.organizationId, orgId), eq(vehicles.publicId, publicId), isNull(vehicles.deletedAt),
      ...(expectedVersion == null ? [] : [eq(vehicles.version, expectedVersion)]),
    )).returning();
    const updated = expectedVersion == null ? updatedRows[0]! : await resolveConditionalWrite({
      updated: updatedRows, expectedVersion, loadCurrent: () => getVehicleRow(tx, orgId, publicId),
      safeCurrent: (row) => ({ id: row.publicId, mileage: row.mileage, version: row.version, deletedAt: row.deletedAt }),
    });
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle", before: existing, after: updated });
    return { result: buildVehicleResponse(updated), entityKinds: ["vehicles"], touchedSyncIds: [String(existing.syncId ?? publicId)] };
  });
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function calculateVehiclesMetrics(a: { vehicles: any[]; repairOrders: any[]; appointments: any[]; listings: any[]; rentals: any[] }, timeZone: string, today: string) {
  // This week, Sunday to Sunday, from midnight to midnight in the business time zone.
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const startOfWeek = startOfDayInTimeZone(sunday, timeZone);
  const endOfWeek = startOfDayInTimeZone(addDays(sunday, 7), timeZone);
  return {
    totalVehicles: a.vehicles.length,
    customerVehicles: a.vehicles.filter((v) => v.ownership === "customer").length,
    dealerStock: a.vehicles.filter((v) => v.ownership === "dealer_stock").length,
    rentalFleet: a.vehicles.filter((v) => v.ownership === "rental_fleet").length,
    openRepairOrders: a.repairOrders.filter((o) => OPEN_REPAIR_ORDER_STATUSES.includes(o.status)).length,
    upcomingThisWeek: a.appointments.filter((ap) => {
      if (ap.source === "closure" || !ap.scheduledStartUtc) return false;
      const ts = Date.parse(ap.scheduledStartUtc);
      return ts >= startOfWeek && ts < endOfWeek && UPCOMING_APPOINTMENT_STATUSES.includes(ap.status);
    }).length,
    listingsAvailable: a.listings.filter((l) => l.listingStatus === "available").length,
    activeRentals: a.rentals.filter((r) => ON_RENT_STATUSES.includes(r.agreementStatus)).length,
  };
}

/**
 * The Vehicles page's read: vehicles, repair orders, appointments, sales
 * listings, rentals, the customers, catalog and inventory items its dialogs
 * pick from, and the metrics.
 */
const getVehiclesPageData: RpcHandler = async (ctx: LocalRpcCtx) => {
  const run = (handler: RpcHandler, args: Record<string, unknown> = {}) => handler({ ...ctx, args }) as Promise<any[]>;
  const [vehicleRows, repairOrders, appointments, listings, rentals, customerRows, productsServices, inventoryItems] = await Promise.all([
    run(listVehicles),
    run(repairOrderHandlers["repairOrders.listRepairOrders"]),
    run(serviceAppointmentHandlers["serviceAppointments.listServiceAppointments"]),
    run(vehicleSalesListingHandlers["vehicleSalesListings.listVehicleSalesListings"]),
    run(rentalAgreementHandlers["rentalAgreements.listRentalAgreements"]),
    run(customerHandlers["customers.listCustomers"]),
    run(catalogHandlers["catalog.listCatalogItems"]),
    run(inventoryHandlers["inventory.listInventoryItems"]),
  ]);
  return {
    vehicles: vehicleRows, repairOrders, appointments, listings, rentals,
    customers: customerRows.map(mapCustomer),
    // The repair order dialog keys catalog items by publicId.
    productsServices: productsServices.map((item) => ({ ...item, publicId: item.id })),
    inventoryItems,
    metrics: calculateVehiclesMetrics(
      { vehicles: vehicleRows, repairOrders, appointments, listings, rentals },
      ctx.session.timeZone,
      businessToday(ctx.session),
    ),
  };
};

export const vehicleHandlers: Record<string, RpcHandler> = {
  "pageData.getVehiclesPageData": getVehiclesPageData,
  "vehicles.listVehicles": listVehicles,
  "vehicles.getVehicle": getVehicle,
  "vehicles.upsertVehicle": upsertVehicle,
  "vehicles.deleteVehicle": deleteVehicle,
  "vehicles.updateVehicleMileage": updateVehicleMileage,
};

export const vehicleMutations = [
  "vehicles.upsertVehicle",
  "vehicles.deleteVehicle",
  "vehicles.updateVehicleMileage",
];
