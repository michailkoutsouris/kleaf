import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  customers,
  customerSaleItems,
  customerSales,
  rentalAgreements,
  vehicles,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  recordVehicleExitForRelated,
  registerVehicleEntryForRelated,
} from "./clientRegistryPostgres";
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

type Rental = typeof rentalAgreements.$inferSelect;
const round = (v: number) => Math.round(v * 100) / 100;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) => allocatePublicId(name, (c) => existsPublicId(db, table, orgId, c));
const buildResponse = (r: Rental) => ({ ...r, id: r.publicId });

function dayCount(pickup: string, expectedReturn: string) {
  const start = new Date(pickup).getTime();
  const end = new Date(expectedReturn).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(1, Math.ceil((end - start) / (24 * 60 * 60 * 1000)));
}

async function getActive<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, orgId: string, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}
async function getRental(db: Db, orgId: string, pid: string): Promise<Rental | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(rentalAgreements)
    .where(and(eq(rentalAgreements.organizationId, orgId), eq(rentalAgreements.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

const listRentalAgreements: RpcHandler = async ({ db, session, args }) => {
  const rows = await db.select().from(rentalAgreements).where(eq(rentalAgreements.organizationId, session.organizationId));
  return rows
    .filter((r) => r.isActive !== false && r.deletedAt == null)
    .filter((r) => (args.agreementStatus ? r.agreementStatus === args.agreementStatus : true))
    .sort((a, b) => b.pickupAt.localeCompare(a.pickupAt))
    .map(buildResponse);
};

const getRentalAgreement: RpcHandler = async ({ db, session, args }) => {
  const r = await getRental(db, session.organizationId, String(args.id));
  if (!r || r.isActive === false || r.deletedAt != null) return null;
  return buildResponse(r);
};

const upsertRentalAgreement: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "rentalAgreements.upsertRentalAgreement",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        ...(requestedPublicId ? [{ table: "rental_agreements", publicId: requestedPublicId }] : []),
        { table: "vehicles", publicId: String(args.vehicleId) },
        { table: "customers", publicId: String(args.customerId) },
      ]);
      const vehicle = await getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, String(args.vehicleId));
      if (!vehicle) throw new HttpError(404, "Vehicle not found");
      if (vehicle.ownership !== "rental_fleet") throw new HttpError(409, "Only rental-fleet vehicles can be rented");
      const customer = await getActive<typeof customers.$inferSelect>(tx, customers, orgId, String(args.customerId));
      if (!customer) throw new HttpError(404, "Customer not found");

      const pickupAt = String(args.pickupAt ?? "");
      const expectedReturnAt = String(args.expectedReturnAt ?? "");
      const dailyRate = Number(args.dailyRate ?? 0);
      const totalAmount = round(dayCount(pickupAt, expectedReturnAt) * dailyRate);
      const now = Date.now();
      const payload = {
        vehicleId: vehicle.publicId,
        vehiclePublicId: vehicle.publicId,
        customerId: customer.publicId,
        customerPublicId: customer.publicId,
        pickupAt,
        expectedReturnAt,
        pickupMileage: args.pickupMileage ?? null,
        dailyRate,
        depositAmount: args.depositAmount ?? null,
        totalAmount,
        paymentStatus: String(args.paymentStatus ?? "unpaid"),
        agreementStatus: String(args.agreementStatus ?? "reserved"),
        pickupLocation: toOptionalString(args.pickupLocation),
        returnLocation: toOptionalString(args.returnLocation),
        damageNotes: toOptionalString(args.damageNotes),
        notes: toOptionalString(args.notes),
        isActive: true as const,
      };
      const existing = requestedPublicId ? await getRental(tx, orgId, requestedPublicId) : null;
      const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, rentalAgreements, "rentalAgreements", orgId);
      let after: Rental;
      if (existing) {
        if (existing.deletedAt == null && existing.agreementStatus === "completed") {
          throw new HttpError(409, "Completed rentals cannot be edited");
        }
        const rows = await tx.update(rentalAgreements).set({
          ...payload,
          ...(args.syncId ? { syncId: args.syncId } : {}),
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(rentalAgreements.version),
        }).where(and(
          eq(rentalAgreements.organizationId, orgId),
          eq(rentalAgreements.publicId, publicId),
          eq(rentalAgreements.version, expectedVersion ?? existing.version),
          isNull(rentalAgreements.deletedAt),
        )).returning();
        after = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? existing.version,
          loadCurrent: () => getRental(tx, orgId, publicId),
          safeCurrent: (record) => ({
            publicId: record.publicId,
            version: record.version,
            agreementStatus: record.agreementStatus,
            deletedAt: record.deletedAt,
          }),
        });
      } else {
        await tx.insert(rentalAgreements).values({
          organizationId: orgId,
          publicId,
          createdByUserId: userId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
          ...payload,
        });
        after = (await getRental(tx, orgId, publicId))!;
        await registerVehicleEntryForRelated(tx, {
          organizationId: orgId,
          userId,
          vehiclePlate: vehicle.licensePlate,
          vehiclePublicId: vehicle.publicId,
          customerPublicId: customer.publicId,
          entryType: "rental",
          relatedEntityType: "rental_agreement",
          relatedPublicId: publicId,
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "rental_agreement", before: existing, after }
          : { action: "create", entityType: "rental_agreement", before: null, after },
      );
      const result = buildResponse(after);
      return {
        result,
        entityKinds: ["rentalAgreements", ...(existing ? [] : ["clientRegistryEntries"])],
        touchedSyncIds: [String(after.syncId ?? args.syncId ?? publicId)],
      };
    },
  );
};

const deleteRentalAgreement: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "rentalAgreements.deleteRentalAgreement",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "rental_agreements", publicId: String(args.id) }]);
      const existing = await getRental(tx, orgId, String(args.id));
      if (!existing) throw new HttpError(404, "Rental agreement not found");
      const result = { success: true };
      if (existing.deletedAt != null || existing.isActive === false) {
        return { result, entityKinds: ["rentalAgreements"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      }
      if (existing.agreementStatus === "completed") throw new HttpError(409, "Completed rentals cannot be deleted");
      const rows = await tx.update(rentalAgreements).set({
        isActive: false,
        deletedAt: Date.now(),
        deletedByUserId: userId,
        updatedAt: Date.now(),
        updatedByUserId: userId,
        version: atomicVersionIncrement(rentalAgreements.version),
      }).where(and(
        eq(rentalAgreements.organizationId, orgId),
        eq(rentalAgreements.publicId, existing.publicId),
        eq(rentalAgreements.version, expectedVersion ?? existing.version),
        isNull(rentalAgreements.deletedAt),
      )).returning();
      await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getRental(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, agreementStatus: record.agreementStatus, deletedAt: record.deletedAt }),
      });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "rental_agreement", before: existing, after: null },
      );
      return { result, entityKinds: ["rentalAgreements"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    },
  );
};

const updateRentalAgreementStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "rentalAgreements.updateRentalAgreementStatus",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "rental_agreements", publicId: String(args.id) }]);
      const existing = await getRental(tx, orgId, String(args.id));
      if (!existing || existing.deletedAt != null) throw new HttpError(404, "Rental agreement not found");
      if (existing.agreementStatus === "completed") throw new HttpError(409, "Completed rentals cannot change status");
      const status = String(args.agreementStatus);
      let updated = existing;
      if (existing.agreementStatus !== status || (expectedVersion !== undefined && expectedVersion !== existing.version)) {
        const rows = await tx.update(rentalAgreements).set({
          agreementStatus: status,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(rentalAgreements.version),
        }).where(and(
          eq(rentalAgreements.organizationId, orgId),
          eq(rentalAgreements.publicId, existing.publicId),
          eq(rentalAgreements.version, expectedVersion ?? existing.version),
          isNull(rentalAgreements.deletedAt),
        )).returning();
        updated = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? existing.version,
          loadCurrent: () => getRental(tx, orgId, existing.publicId),
          safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, agreementStatus: record.agreementStatus, deletedAt: record.deletedAt }),
        });
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "rental_agreement", before: existing, after: updated },
        );
      }
      const result = buildResponse(updated);
      return { result, entityKinds: ["rentalAgreements"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
    },
  );
};

const closeRentalAgreement: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "rentalAgreements.closeRentalAgreement",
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
      const initial = await getRental(tx, orgId, String(args.id));
      if (!initial) throw new HttpError(404, "Rental agreement not found");
      await lockMutationResources(tx, [
        { table: "customers", publicId: String(initial.customerPublicId ?? "") },
        { table: "rental_agreements", publicId: initial.publicId },
        { table: "vehicles", publicId: String(initial.vehicleId ?? "") },
      ]);
      const existing = await getRental(tx, orgId, initial.publicId);
      if (!existing || existing.deletedAt != null) throw new HttpError(404, "Rental agreement not found");
      if (existing.agreementStatus === "completed") {
        return {
          result: buildResponse(existing),
          entityKinds: ["rentalAgreements"],
          touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
        };
      }
      if (!existing.customerPublicId) throw new HttpError(409, "Rental missing customer");
      const customer = await getActive<typeof customers.$inferSelect>(tx, customers, orgId, existing.customerPublicId);
      if (!customer) throw new HttpError(404, "Customer not found");
      const vehicle = existing.vehicleId
        ? await getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, existing.vehicleId)
        : null;
      if (!vehicle) throw new HttpError(404, "Vehicle not found");

      const now = Date.now();
      const actualReturnAt = String(args.actualReturnAt);
      const returnMileage = typeof args.returnMileage === "number" ? args.returnMileage : undefined;
      const totalAmount = round(
        typeof args.finalAmount === "number" ? args.finalAmount
          : existing.totalAmount ?? dayCount(existing.pickupAt, actualReturnAt) * Number(existing.dailyRate ?? 0),
      );

      const salePublicId = await alloc(tx, customerSales, "customerSales", orgId);
      await tx.insert(customerSales).values({
        organizationId: orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
        customerId: customer.publicId, customerPublicId: customer.publicId,
        saleDate: actualReturnAt.split("T")[0] ?? actualReturnAt, amount: totalAmount,
        paymentMethod: String(args.paymentMethod), notes: `Rental ${existing.publicId} (${vehicle.make} ${vehicle.model})`,
      });
      const linePublicId = await alloc(tx, customerSaleItems, "customerSaleItems", orgId);
      await tx.insert(customerSaleItems).values({
        organizationId: orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
        customerSaleId: salePublicId, quantity: 1, unitPrice: totalAmount, discountAmount: 0, lineTotal: totalAmount, vatRate: 0,
        name: `${vehicle.make} ${vehicle.model} rental`, notes: existing.publicId,
      });
      if (returnMileage !== undefined) {
        const vehicleRows = await tx.update(vehicles).set({
          mileage: returnMileage, mileageUpdatedAt: actualReturnAt.split("T")[0],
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
          safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, mileage: record.mileage }),
        });
      }
      const rentalRows = await tx.update(rentalAgreements).set({
        agreementStatus: "completed", paymentStatus: "paid", actualReturnAt,
        returnMileage: returnMileage ?? null, totalAmount,
        damageNotes: toOptionalString(args.damageNotes) ?? existing.damageNotes,
        customerSaleId: salePublicId, customerSalePublicId: salePublicId,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(rentalAgreements.version),
      }).where(and(
        eq(rentalAgreements.organizationId, orgId),
        eq(rentalAgreements.publicId, existing.publicId),
        eq(rentalAgreements.version, expectedVersion ?? existing.version),
        isNull(rentalAgreements.deletedAt),
      )).returning();
      const rental = await resolveConditionalWrite({
        updated: rentalRows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getRental(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({
          publicId: record.publicId,
          version: record.version,
          agreementStatus: record.agreementStatus,
          deletedAt: record.deletedAt,
        }),
      });

      await recordVehicleExitForRelated(tx, {
        organizationId: orgId, userId,
        relatedEntityType: "rental_agreement", relatedPublicId: existing.publicId,
      });

      const result = buildResponse(rental);
      return {
        result,
        entityKinds: ["rentalAgreements", "vehicles", "customerSales", "customerSaleItems"],
        touchedSyncIds: [String(result.syncId ?? existing.publicId), String(vehicle.syncId ?? vehicle.publicId), salePublicId, linePublicId],
      };
    },
  );
};

export const rentalAgreementHandlers: Record<string, RpcHandler> = {
  "rentalAgreements.listRentalAgreements": listRentalAgreements,
  "rentalAgreements.getRentalAgreement": getRentalAgreement,
  "rentalAgreements.upsertRentalAgreement": upsertRentalAgreement,
  "rentalAgreements.deleteRentalAgreement": deleteRentalAgreement,
  "rentalAgreements.updateRentalAgreementStatus": updateRentalAgreementStatus,
  "rentalAgreements.closeRentalAgreement": closeRentalAgreement,
};

export const rentalAgreementMutations = [
  "rentalAgreements.upsertRentalAgreement",
  "rentalAgreements.deleteRentalAgreement",
  "rentalAgreements.updateRentalAgreementStatus",
  "rentalAgreements.closeRentalAgreement",
];
