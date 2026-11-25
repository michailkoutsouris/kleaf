import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  customers,
  customerSaleItems,
  customerSales,
  vehicles,
  vehicleSalesListings,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";
import { businessToday } from "../lib/zonedDateTime";

type Listing = typeof vehicleSalesListings.$inferSelect;
const money = (v: unknown, f = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : Math.round(f * 100) / 100; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) => allocatePublicId(name, (c) => existsPublicId(db, table, orgId, c));
const buildResponse = (r: Listing) => ({ ...r, id: r.publicId });

async function getActive<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, orgId: string, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}
async function getListing(db: Db, orgId: string, pid: string): Promise<Listing | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(vehicleSalesListings)
    .where(and(eq(vehicleSalesListings.organizationId, orgId), eq(vehicleSalesListings.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

const listVehicleSalesListings: RpcHandler = async ({ db, session, args }) => {
  const rows = await db.select().from(vehicleSalesListings).where(eq(vehicleSalesListings.organizationId, session.organizationId));
  return rows
    .filter((r) => r.isActive !== false && r.deletedAt == null)
    .filter((r) => (args.listingStatus ? r.listingStatus === args.listingStatus : true))
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
    .map(buildResponse);
};

const getVehicleSalesListing: RpcHandler = async ({ db, session, args }) => {
  const r = await getListing(db, session.organizationId, String(args.id));
  if (!r || r.isActive === false || r.deletedAt != null) return null;
  return buildResponse(r);
};

const upsertVehicleSalesListing: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "vehicleSalesListings.upsertVehicleSalesListing",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        ...(requestedPublicId ? [{ table: "vehicle_sales_listings", publicId: requestedPublicId }] : []),
        { table: "vehicles", publicId: String(args.vehicleId) },
      ]);
      const vehicle = await getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, String(args.vehicleId));
      if (!vehicle) throw new HttpError(404, "Vehicle not found");
      if (vehicle.ownership !== "dealer_stock") throw new HttpError(409, "Only dealer-stock vehicles can have sales listings");

      const now = Date.now();
      const listingStatus = String(args.listingStatus ?? "draft");
      const existing = requestedPublicId ? await getListing(tx, orgId, requestedPublicId) : null;
      const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, vehicleSalesListings, "vehicleSalesListings", orgId);
      const payload = {
        vehicleId: vehicle.publicId,
        vehiclePublicId: vehicle.publicId,
        acquisitionCost: args.acquisitionCost ?? null,
        acquisitionDate: toOptionalString(args.acquisitionDate),
        acquisitionSource: toOptionalString(args.acquisitionSource),
        askingPrice: args.askingPrice ?? null,
        minimumPrice: args.minimumPrice ?? null,
        listingStatus,
        listedAt: existing?.listedAt ?? (listingStatus === "available" ? businessToday(session) : undefined),
        description: toOptionalString(args.description),
        featurePoints: Array.isArray(args.featurePoints) ? args.featurePoints.map(String) : undefined,
        isActive: true as const,
      };
      let saved: Listing;
      if (existing) {
        const rows = await tx.update(vehicleSalesListings).set({
          ...payload,
          ...(args.syncId ? { syncId: args.syncId } : {}),
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(vehicleSalesListings.version),
        }).where(and(
          eq(vehicleSalesListings.organizationId, orgId),
          eq(vehicleSalesListings.publicId, publicId),
          eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
          isNull(vehicleSalesListings.deletedAt),
        )).returning();
        saved = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? existing.version,
          loadCurrent: () => getListing(tx, orgId, publicId),
          safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, listingStatus: record.listingStatus, deletedAt: record.deletedAt }),
        });
      } else {
        await tx.insert(vehicleSalesListings).values({
          organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
        });
        saved = (await getListing(tx, orgId, publicId))!;
      }
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "vehicle_sales_listing", before: existing, after: saved }
          : { action: "create", entityType: "vehicle_sales_listing", before: null, after: saved },
      );
      const result = buildResponse(saved);
      return { result, entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(saved.syncId ?? args.syncId ?? publicId)] };
    },
  );
};

const deleteVehicleSalesListing: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "vehicleSalesListings.deleteVehicleSalesListing",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "vehicle_sales_listings", publicId: String(args.id) }]);
      const existing = await getListing(tx, orgId, String(args.id));
      if (!existing) throw new HttpError(404, "Listing not found");
      const result = { success: true };
      if (existing.deletedAt != null || existing.isActive === false) {
        return { result, entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      }
      if (existing.listingStatus === "sold") throw new HttpError(409, "Sold listings cannot be deleted");
      const now = Date.now();
      const rows = await tx.update(vehicleSalesListings).set({
        isActive: false,
        deletedAt: now,
        deletedByUserId: userId,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(vehicleSalesListings.version),
      }).where(and(
        eq(vehicleSalesListings.organizationId, orgId),
        eq(vehicleSalesListings.publicId, existing.publicId),
        eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
        isNull(vehicleSalesListings.deletedAt),
      )).returning();
      await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getListing(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, listingStatus: record.listingStatus, deletedAt: record.deletedAt }),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "vehicle_sales_listing", before: existing, after: null });
      return { result, entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    },
  );
};

const updateVehicleSalesListingStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "vehicleSalesListings.updateVehicleSalesListingStatus",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "vehicle_sales_listings", publicId: String(args.id) }]);
      const existing = await getListing(tx, orgId, String(args.id));
      if (!existing || existing.deletedAt != null) throw new HttpError(404, "Listing not found");
      if (existing.listingStatus === "sold") throw new HttpError(409, "Sold listings cannot change status");
      const status = String(args.listingStatus);
      let updated = existing;
      if (existing.listingStatus !== status || (expectedVersion !== undefined && expectedVersion !== existing.version)) {
        const rows = await tx.update(vehicleSalesListings).set({
          listingStatus: status,
          listedAt: status === "available" && !existing.listedAt ? businessToday(session) : existing.listedAt,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(vehicleSalesListings.version),
        }).where(and(
          eq(vehicleSalesListings.organizationId, orgId),
          eq(vehicleSalesListings.publicId, existing.publicId),
          eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
          isNull(vehicleSalesListings.deletedAt),
        )).returning();
        updated = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? existing.version,
          loadCurrent: () => getListing(tx, orgId, existing.publicId),
          safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, listingStatus: record.listingStatus, deletedAt: record.deletedAt }),
        });
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: updated });
      }
      const result = buildResponse(updated);
      return { result, entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
    },
  );
};

const markVehicleSalesListingSold: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "vehicleSalesListings.markVehicleSalesListingSold",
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
      const initial = await getListing(tx, orgId, String(args.id));
      if (!initial) throw new HttpError(404, "Listing not found");
      await lockMutationResources(tx, [
        { table: "customers", publicId: String(args.soldToCustomerId) },
        { table: "vehicle_sales_listings", publicId: initial.publicId },
        { table: "vehicles", publicId: String(initial.vehicleId ?? "") },
      ]);
      const existing = await getListing(tx, orgId, initial.publicId);
      if (!existing || existing.deletedAt != null) throw new HttpError(404, "Listing not found");
      if (existing.listingStatus === "sold") {
        return {
          result: buildResponse(existing),
          entityKinds: ["vehicleSalesListings"],
          touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
        };
      }
      const customer = await getActive<typeof customers.$inferSelect>(
        tx,
        customers,
        orgId,
        String(args.soldToCustomerId),
      );
      if (!customer) throw new HttpError(404, "Customer not found");
      const vehicle = existing.vehicleId
        ? await getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, existing.vehicleId)
        : null;
      if (!vehicle) throw new HttpError(404, "Vehicle not found");

      const now = Date.now();
      const soldPrice = money(args.soldPrice, 0);
      const soldAt = String(args.soldAt);
      const salePublicId = await alloc(tx, customerSales, "customerSales", orgId);
      await tx.insert(customerSales).values({
        organizationId: orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
        customerId: customer.publicId, customerPublicId: customer.publicId, saleDate: soldAt, amount: soldPrice,
        paymentMethod: String(args.paymentMethod), notes: `Vehicle sale ${vehicle.publicId} (${vehicle.make} ${vehicle.model})`,
      });
      const linePublicId = await alloc(tx, customerSaleItems, "customerSaleItems", orgId);
      await tx.insert(customerSaleItems).values({
        organizationId: orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
        customerSaleId: salePublicId, quantity: 1, unitPrice: soldPrice, discountAmount: 0, lineTotal: soldPrice, vatRate: 0,
        name: `${vehicle.make} ${vehicle.model}${vehicle.year ? ` ${vehicle.year}` : ""}`,
        notes: vehicle.vin ? `VIN: ${vehicle.vin}` : undefined,
      });
      const listingRows = await tx.update(vehicleSalesListings).set({
        listingStatus: "sold", soldAt, soldPrice,
        soldToCustomerId: customer.publicId, soldToCustomerPublicId: customer.publicId,
        customerSaleId: salePublicId, customerSalePublicId: salePublicId,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(vehicleSalesListings.version),
      }).where(and(
        eq(vehicleSalesListings.organizationId, orgId),
        eq(vehicleSalesListings.publicId, existing.publicId),
        eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
        isNull(vehicleSalesListings.deletedAt),
      )).returning();
      const listing = await resolveConditionalWrite({
        updated: listingRows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getListing(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({
          publicId: record.publicId,
          version: record.version,
          listingStatus: record.listingStatus,
          deletedAt: record.deletedAt,
        }),
      });
      const vehicleRows = await tx.update(vehicles).set({
        ownership: "customer", customerId: customer.publicId, customerPublicId: customer.publicId,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(vehicles.version),
      }).where(and(
        eq(vehicles.organizationId, orgId),
        eq(vehicles.publicId, vehicle.publicId),
        eq(vehicles.version, vehicle.version),
        isNull(vehicles.deletedAt),
      )).returning();
      await resolveConditionalWrite({
        updated: vehicleRows,
        expectedVersion: vehicle.version,
        loadCurrent: () => getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, vehicle.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, ownership: record.ownership }),
      });

      const result = buildResponse(listing);
      return {
        result,
        entityKinds: ["vehicleSalesListings", "vehicles", "customerSales", "customerSaleItems"],
        touchedSyncIds: [String(result.syncId ?? existing.publicId), String(vehicle.syncId ?? vehicle.publicId), salePublicId, linePublicId],
      };
    },
  );
};

export const vehicleSalesListingHandlers: Record<string, RpcHandler> = {
  "vehicleSalesListings.listVehicleSalesListings": listVehicleSalesListings,
  "vehicleSalesListings.getVehicleSalesListing": getVehicleSalesListing,
  "vehicleSalesListings.upsertVehicleSalesListing": upsertVehicleSalesListing,
  "vehicleSalesListings.deleteVehicleSalesListing": deleteVehicleSalesListing,
  "vehicleSalesListings.updateVehicleSalesListingStatus": updateVehicleSalesListingStatus,
  "vehicleSalesListings.markVehicleSalesListingSold": markVehicleSalesListingSold,
};

export const vehicleSalesListingMutations = [
  "vehicleSalesListings.upsertVehicleSalesListing",
  "vehicleSalesListings.deleteVehicleSalesListing",
  "vehicleSalesListings.updateVehicleSalesListingStatus",
  "vehicleSalesListings.markVehicleSalesListingSold",
];
