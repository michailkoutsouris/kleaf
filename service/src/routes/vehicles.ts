// Vehicles on the business file (ADR-0002). A vehicle change writes the
// vehicle alone: never a repair order, appointment, sale, rental or stock
// movement.

import type { RpcParsedArgs } from "../validation";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { dueThisWeek } from "../../../src/shared/schedule";
import { ON_RENT_STATUSES, OPEN_REPAIR_ORDER_STATUSES } from "../../../src/shared/vocabularies";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { customers, vehicles } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { optionalLocation, resolveLocation } from "./locations";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, withId } from "../local/entity-store";

type Vehicle = typeof vehicles.$inferSelect;

/** A vehicle's make, model and year, as documents and sales name it. */
export const vehicleHeadline = (v: Pick<Vehicle, "make" | "model" | "year"> | null | undefined) =>
  v ? [v.make, v.model, v.year ? String(v.year) : ""].filter(Boolean).join(" ") : "Vehicle";

async function resolveCustomer(db: Db, customerPublicId?: string | null) {
  if (!customerPublicId) return null;
  const c = await findLive(db, customers, customerPublicId);
  if (!c) throw new HttpError(404, "Customer not found");
  return c.publicId;
}

function buildPayload(args: RpcParsedArgs<"vehicles.upsertVehicle">, customerPublicId: string | null, today: string) {
  const { make, model } = args;
  const mileage = args.mileage ?? null;
  return {
    ownership: args.ownership ?? "customer",
    customerId: customerPublicId,
    customerPublicId,
    vin: toOptionalString(args.vin),
    licensePlate: toOptionalString(args.licensePlate),
    make,
    model,
    year: args.year ?? null,
    trim: toOptionalString(args.trim),
    bodyType: toOptionalString(args.bodyType),
    fuelType: args.fuelType ?? undefined,
    transmission: args.transmission ?? undefined,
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
  };
}

export const listVehicles = defineHandler("vehicles.listVehicles", async ({ db, args }) => {
  const rows = await db.select().from(vehicles);
  return rows
    .filter((v) => v.deletedAt == null)
    .filter((v) => (args.ownership ? v.ownership === args.ownership : true))
    .sort((l, r) => `${l.make} ${l.model}`.toLowerCase().localeCompare(`${r.make} ${r.model}`.toLowerCase()))
    .map(withId);
});

const getVehicle = defineHandler("vehicles.getVehicle", async ({ db, args }) => {
  const v = await findByPublicId(db, vehicles, String(args.id));
  if (!v || v.deletedAt != null) return null;
  return withId(v);
});

const upsertVehicle = defineHandler("vehicles.upsertVehicle", async ({ pool, session, args }) => {
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = args.id ? await findForUpsert(tx, vehicles, args.id, expectedVersion) : null;
    // A vehicle saved with no ownership is a customer's (buildPayload), so it keeps its customer.
    const customerPublicId = (args.ownership ?? "customer") === "customer" ? await resolveCustomer(tx, args.customerId) : null;
    const providedLocationId = await optionalLocation(tx, args.locationId);
    const payload = buildPayload(args, customerPublicId, session.today);
    const now = Date.now();
    let saved: Vehicle;
    if (existing) {
      saved = await updateVersioned(tx, vehicles, existing, expectedVersion, {
        ...payload,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
      });
    } else {
      const publicId = args.id ? normalizePublicId(String(args.id)) : allocatePublicId(tx, "vehicles");
      saved = (await tx.insert(vehicles).values({
publicId, createdAt: now,
        locationId: providedLocationId ?? await resolveLocation(tx, undefined),
        ...buildCreateSyncFields({ now }), ...payload,
      }).returning())[0]!;
    }
    await logEntityActivity({ db: tx, session, args }, existing
      ? { action: "update", entityType: "vehicle", before: existing, after: saved }
      : { action: "create", entityType: "vehicle", before: null, after: saved });
    return { result: withId(saved)};
  });
});

const deleteVehicle = defineHandler("vehicles.deleteVehicle", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, vehicles, { id: args.id, expectedVersion, what: "Vehicle", entityType: "vehicle" });
    return { result: { success: true } };
  }));

const updateVehicleMileage = defineHandler("vehicles.updateVehicleMileage", async ({ pool, session, args }) => {
  const mileage: number = args.mileage;
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await requireRecord(tx, vehicles, args.id, "Vehicle", expectedVersion);
    const updated = await updateVersioned(tx, vehicles, existing, expectedVersion, { mileage, mileageUpdatedAt: session.today });
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle", before: existing, after: updated });
    return { result: withId(updated)};
  });
});

export function calculateVehiclesMetrics(a: { vehicles: any[]; repairOrders: any[]; appointments: any[]; listings: any[]; rentals: any[] }, today: string, weekStartsOn: number) {
  return {
    totalVehicles: a.vehicles.length,
    customerVehicles: a.vehicles.filter((v) => v.ownership === "customer").length,
    dealerStock: a.vehicles.filter((v) => v.ownership === "dealer_stock").length,
    rentalFleet: a.vehicles.filter((v) => v.ownership === "rental_fleet").length,
    openRepairOrders: a.repairOrders.filter((o) => OPEN_REPAIR_ORDER_STATUSES.includes(o.status)).length,
    upcomingThisWeek: dueThisWeek(a.appointments, today, weekStartsOn).length,
    listingsAvailable: a.listings.filter((l) => l.listingStatus === "available").length,
    activeRentals: a.rentals.filter((r) => ON_RENT_STATUSES.includes(r.agreementStatus)).length,
  };
}

export const vehicleHandlers = {
  "vehicles.listVehicles": listVehicles,
  "vehicles.getVehicle": getVehicle,
  "vehicles.upsertVehicle": upsertVehicle,
  "vehicles.deleteVehicle": deleteVehicle,
  "vehicles.updateVehicleMileage": updateVehicleMileage,
} satisfies RpcTable<RpcHandler>;
