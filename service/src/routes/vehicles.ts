// Vehicles on the business file (ADR-0002). A vehicle change writes the
// vehicle alone: never a repair order, appointment, sale, rental or stock
// movement.

import type { RpcParsedArgs } from "../../../src/shared/rpc-schemas";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { customers, vehicles, createStamp } from "../local/schema";
import { optionalLocation, resolveLocation } from "./locations";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, softDelete, updateVersioned, withId, recordNotFound, type HistoryCtx } from "../local/entity-store";

type Vehicle = typeof vehicles.$inferSelect;

async function resolveCustomer(db: Db, customerId?: string | null) {
  if (!customerId) return null;
  const c = await findLive(db, customers, customerId);
  if (!c) throw recordNotFound("customer");
  return c.publicId;
}

function buildPayload(args: RpcParsedArgs<"vehicles.upsertVehicle">, ownership: Vehicle["ownership"], customerId: string | null) {
  const { make, model } = args;
  return {
    ownership,
    customerId,
    vin: toOptionalString(args.vin),
    licensePlate: toOptionalString(args.licensePlate),
    make,
    model,
    year: args.year ?? null,
    trim: toOptionalString(args.trim),
    bodyType: toOptionalString(args.bodyType),
    fuelType: args.fuelType ?? null,
    transmission: args.transmission ?? null,
    color: toOptionalString(args.color),
    engineSizeCc: args.engineSizeCc ?? null,
    enginePowerKw: args.enginePowerKw ?? null,
    driveType: toOptionalString(args.driveType),
    mileage: args.mileage ?? null,
    firstRegistrationDate: toOptionalString(args.firstRegistrationDate),
    nextServiceDueDate: toOptionalString(args.nextServiceDueDate),
    nextServiceDueMileage: args.nextServiceDueMileage ?? null,
    inspectionDueDate: toOptionalString(args.inspectionDueDate),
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
    // Ownership left out keeps the stored one (a new vehicle is a customer's), and a
    // customer's vehicle keeps its customer unless the save names one or clears it (null).
    const ownership = args.ownership ?? existing?.ownership ?? "customer";
    const customerId = ownership !== "customer" ? null
      : args.customerId !== undefined ? await resolveCustomer(tx, args.customerId)
      : existing?.ownership === "customer" ? existing.customerId : null;
    const providedLocationId = await optionalLocation(tx, args.locationId);
    const payload = buildPayload(args, ownership, customerId);
    const now = Date.now();
    let saved: Vehicle;
    if (existing) {
      saved = await updateVersioned(tx, vehicles, existing, expectedVersion, {
        ...payload,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
      });
    } else {
      const publicId = args.id ? normalizePublicId(args.id) : allocatePublicId(tx, "vehicles");
      saved = (await tx.insert(vehicles).values({
publicId, locationId: providedLocationId ?? await resolveLocation(tx, undefined),
        ...createStamp(now), ...payload,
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
    await softDelete({ db: tx, session, args }, vehicles, { id: args.id, expectedVersion, entityType: "vehicle" });
    return { result: { success: true } };
  }));

/**
 * Changes a vehicle as a side effect of another record (a rental return sets its
 * mileage, a listing sale its owner) and lists the change in the vehicle's own
 * History. Not undone on its own: a returned rental and a sold listing are final,
 * so a wrong mileage or owner is corrected on the vehicle.
 */
export async function updateVehicleFrom(ctx: HistoryCtx, vehicle: Vehicle, patch: Partial<Pick<Vehicle, "mileage" | "ownership" | "customerId">>): Promise<Vehicle> {
  const updated = await updateVersioned(ctx.db, vehicles, vehicle, undefined, patch);
  await logEntityActivity(ctx, { action: "update", entityType: "vehicle", before: vehicle, after: updated, reversible: false });
  return updated;
}

export const vehicleHandlers = {
  "vehicles.listVehicles": listVehicles,
  "vehicles.getVehicle": getVehicle,
  "vehicles.upsertVehicle": upsertVehicle,
  "vehicles.deleteVehicle": deleteVehicle,
} satisfies RpcTable<RpcHandler>;
