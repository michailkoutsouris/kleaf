// Rental agreements on the business file (ADR-0002): a rental-fleet vehicle
// rented to a customer by the day. Creating a rental opens its vehicle
// check-in entry (./checkInLog.ts) and closing it closes the entry; closing
// records the rental's customer sale and the return mileage, once. The rental
// invoice (./invoices.ts) closes it the same way through returnRental. Rental
// CRUD writes the rental alone: never a repair order, appointment or stock
// movement.
import { and, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { assertStatusChange } from "../lib/status-change";
import { RENTAL_MACHINE } from "../../../src/shared/vocabularies";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { customers, customerSaleItems, customerSales, rentalAgreements, vehicles } from "../local/schema";
import { HttpError } from "../session";
import { closeCheckInFor, openCheckInFor } from "./checkInLog";
import { readBusinessCurrency, readPricesIncludeTax, readTaxSettings, requireTaxGroup, taxLine, type TaxedLine } from "./settings";
import { addSaleToCustomer } from "./customerSales";
import type { LocalRpcHandler as RpcHandler, LocalSession } from "./types";
import { getActive, vehicleHeadline } from "./vehicleSalesListings";
import { roundMoney as round } from "../../../src/shared/tax-engine";
import { zonedDateTimeToUtc } from "../../../src/shared/business-dates";

export type Rental = typeof rentalAgreements.$inferSelect;
type Vehicle = typeof vehicles.$inferSelect;
type Customer = typeof customers.$inferSelect;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r: unknown[]) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) => allocatePublicId(name, (c) => existsPublicId(db, table, orgId, c));
const buildResponse = (r: Rental) => ({ ...r, id: r.publicId });

/** A wall-clock date or date-time as if it were UTC, so a day is always 24 hours (no daylight-saving change in between). */
const wallClockMs = (value: string) =>
  zonedDateTimeToUtc(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value, "UTC")?.getTime() ?? Number.NaN;

/** Days between pickup and return, rounded up; at least 1. */
export function dayCount(pickup: string, expectedReturn: string) {
  const start = wallClockMs(pickup);
  const end = wallClockMs(expectedReturn);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(1, Math.ceil((end - start) / (24 * 60 * 60 * 1000)));
}

export async function getRental(db: Db, orgId: string, pid: string): Promise<Rental | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(rentalAgreements)
    .where(and(eq(rentalAgreements.organizationId, orgId), eq(rentalAgreements.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

const safeRental = (record: Rental) => ({ publicId: record.publicId, version: record.version, agreementStatus: record.agreementStatus, deletedAt: record.deletedAt });

const mutation = (session: LocalSession, operationName: string, args: Record<string, any>, isolation: "serializable" | "read-committed") => ({
  organizationId: session.organizationId,
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  deviceId: args.deviceId,
  actorUserId: session.userId,
  policy: { isolation, versionPolicy: "optional", externalEffects: "none" } as const,
});

/**
 * A rental's taxes on `amount` (its days times the daily rate, or its final
 * amount): its own tax group, else the customer's, else the business default,
 * on the business default for whether prices include tax.
 */
const rentalTaxes = async (db: Db, orgId: string, amount: number, taxGroupId: string | null, customer: Customer) =>
  taxLine(await readTaxSettings(db, orgId), round(amount), await readPricesIncludeTax(db, orgId), taxGroupId, customer.taxGroupId);

/** What the rental keeps: its own tax group (null follows the customer), the gross as its total, and the taxes. */
const rentalTotals = ({ gross, taxGroupId: _used, ...taxed }: TaxedLine, taxGroupId: string | null) => ({ ...taxed, taxGroupId, totalAmount: gross });

/**
 * Closes a rental on its return: records its customer sale (one line, the
 * final amount with the rental's taxes), the vehicle's return mileage, the
 * rental completed and paid, and checks the vehicle out of the check-in log,
 * logged to History. Runs in the caller's write transaction.
 */
export async function returnRental(db: Db, session: LocalSession, args: Record<string, any>, a: {
  rental: Rental; vehicle: Vehicle; customer: Customer; actualReturnAt: string;
  returnMileage?: number; finalAmount?: number; damageNotes?: string; paymentMethod: string; expectedVersion?: number;
}): Promise<Rental> {
  const orgId = session.organizationId;
  const userId = session.userId;
  const { rental: existing, vehicle, customer } = a;
  const now = Date.now();
  const returnDate = a.actualReturnAt.split("T")[0] || a.actualReturnAt;
  const amount = typeof a.finalAmount === "number" ? a.finalAmount
    : dayCount(existing.pickupAt, existing.expectedReturnAt) * Number(existing.dailyRate ?? 0);
  const { gross, ...line } = await rentalTaxes(db, orgId, amount, existing.taxGroupId, customer);

  const salePublicId = await alloc(db, customerSales, "customerSales", orgId);
  await db.insert(customerSales).values({
    organizationId: orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
    customerId: customer.publicId, customerPublicId: customer.publicId,
    saleDate: returnDate, amount: gross, currency: existing.currency ?? (await readBusinessCurrency(db, orgId)),
    paymentMethod: a.paymentMethod, notes: `Rental ${existing.publicId} (${vehicleHeadline(vehicle)})`,
  });
  const linePublicId = await alloc(db, customerSaleItems, "customerSaleItems", orgId);
  await db.insert(customerSaleItems).values({
    organizationId: orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
    customerSaleId: salePublicId, quantity: 1, unitPrice: round(amount), discountAmount: 0, lineTotal: gross, ...line,
    name: `${vehicleHeadline(vehicle)} rental`, notes: existing.publicId,
  });
  await addSaleToCustomer(db, orgId, customer.publicId, gross, returnDate);
  if (typeof a.returnMileage === "number") {
    const vehicleRows = await db.update(vehicles).set({
      mileage: a.returnMileage, mileageUpdatedAt: returnDate,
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
      loadCurrent: () => getActive<Vehicle>(db, vehicles, orgId, vehicle.publicId),
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, mileage: record.mileage }),
    });
  }
  const rentalRows = await db.update(rentalAgreements).set({
    agreementStatus: "completed", paymentStatus: "paid", actualReturnAt: a.actualReturnAt,
    returnMileage: a.returnMileage ?? null, ...rentalTotals({ gross, ...line }, existing.taxGroupId),
    damageNotes: toOptionalString(a.damageNotes) ?? existing.damageNotes,
    customerSaleId: salePublicId, customerSalePublicId: salePublicId,
    updatedAt: now,
    updatedByUserId: userId,
    version: atomicVersionIncrement(rentalAgreements.version),
  }).where(and(
    eq(rentalAgreements.organizationId, orgId),
    eq(rentalAgreements.publicId, existing.publicId),
    eq(rentalAgreements.version, a.expectedVersion ?? existing.version),
    isNull(rentalAgreements.deletedAt),
  )).returning();
  const rental = await resolveConditionalWrite({
    updated: rentalRows,
    expectedVersion: a.expectedVersion ?? existing.version,
    loadCurrent: () => getRental(db, orgId, existing.publicId),
    safeCurrent: safeRental,
  });
  await closeCheckInFor(db, session, { relatedEntityType: "rental_agreement", relatedPublicId: existing.publicId });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "rental_agreement", before: existing, after: rental });
  return rental;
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

const upsertRentalAgreement: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation({ pool, ...mutation(session, "rentalAgreements.upsertRentalAgreement", args, "serializable") }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [
      ...(requestedPublicId ? [{ table: "rental_agreements", publicId: requestedPublicId }] : []),
      { table: "vehicles", publicId: String(args.vehicleId) },
      { table: "customers", publicId: String(args.customerId) },
    ]);
    const vehicle = await getActive<Vehicle>(tx, vehicles, orgId, String(args.vehicleId));
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    if (vehicle.ownership !== "rental_fleet") throw new HttpError(409, "Only rental-fleet vehicles can be rented");
    const customer = await getActive<Customer>(tx, customers, orgId, String(args.customerId));
    if (!customer) throw new HttpError(404, "Customer not found");

    const pickupAt = String(args.pickupAt ?? "");
    const expectedReturnAt = String(args.expectedReturnAt ?? "");
    const dailyRate = Number(args.dailyRate ?? 0);
    const existing = requestedPublicId ? await getRental(tx, orgId, requestedPublicId) : null;
    const currentStatus = existing && existing.deletedAt == null ? existing.agreementStatus : null;
    if (currentStatus === "completed") throw new HttpError(409, "Completed rentals cannot be edited");
    // Returning the vehicle is its own action: an edit only makes a plain status change.
    if (args.agreementStatus != null) assertStatusChange(RENTAL_MACHINE, currentStatus, String(args.agreementStatus), "rental");
    // An edit that leaves the tax group out keeps the rental's.
    const taxGroupId = args.taxGroupId !== undefined ? await requireTaxGroup(tx, orgId, args.taxGroupId) : existing?.taxGroupId ?? null;
    const taxes = rentalTotals(await rentalTaxes(tx, orgId, dayCount(pickupAt, expectedReturnAt) * dailyRate, taxGroupId, customer), taxGroupId);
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
      ...taxes,
      paymentStatus: String(args.paymentStatus ?? "unpaid"),
      agreementStatus: String(args.agreementStatus ?? currentStatus ?? "reserved"),
      pickupLocation: toOptionalString(args.pickupLocation),
      returnLocation: toOptionalString(args.returnLocation),
      damageNotes: toOptionalString(args.damageNotes),
      notes: toOptionalString(args.notes),
      isActive: true as const,
    };
    const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, rentalAgreements, "rentalAgreements", orgId);
    let after: Rental;
    if (existing) {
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
        safeCurrent: safeRental,
      });
    } else {
      await tx.insert(rentalAgreements).values({
        organizationId: orgId,
        publicId,
        currency: await readBusinessCurrency(tx, orgId),
        createdByUserId: userId,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
        ...payload,
      });
      after = (await getRental(tx, orgId, publicId))!;
      await openCheckInFor(tx, session, {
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
    return {
      result: buildResponse(after),
      entityKinds: ["rentalAgreements", ...(existing ? [] : ["vehicleCheckIns"])],
      touchedSyncIds: [String(after.syncId ?? args.syncId ?? publicId)],
    };
  });
};

const deleteRentalAgreement: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation({ pool, ...mutation(session, "rentalAgreements.deleteRentalAgreement", args, "read-committed") }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [{ table: "rental_agreements", publicId: String(args.id) }]);
    const existing = await getRental(tx, orgId, String(args.id));
    if (!existing) throw new HttpError(404, "Rental agreement not found");
    const result = { success: true };
    if (existing.deletedAt != null || existing.isActive === false) {
      return { result, entityKinds: ["rentalAgreements"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    }
    if (existing.agreementStatus === "completed") throw new HttpError(409, "Completed rentals cannot be deleted");
    const now = Date.now();
    const rows = await tx.update(rentalAgreements).set({
      isActive: false,
      deletedAt: now,
      deletedByUserId: userId,
      updatedAt: now,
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
      safeCurrent: safeRental,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "rental_agreement", before: existing, after: null });
    return { result, entityKinds: ["rentalAgreements"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
  });
};

const updateRentalAgreementStatus: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation({ pool, ...mutation(session, "rentalAgreements.updateRentalAgreementStatus", args, "read-committed") }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [{ table: "rental_agreements", publicId: String(args.id) }]);
    const existing = await getRental(tx, orgId, String(args.id));
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Rental agreement not found");
    const status = String(args.agreementStatus);
    assertStatusChange(RENTAL_MACHINE, existing.agreementStatus, status, "rental");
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
        safeCurrent: safeRental,
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "rental_agreement", before: existing, after: updated });
    }
    return { result: buildResponse(updated), entityKinds: ["rentalAgreements"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
  });
};

const closeRentalAgreement: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  return runOrgMutation({ pool, ...mutation(session, "rentalAgreements.closeRentalAgreement", args, "serializable") }, async ({ tx, expectedVersion }) => {
    const initial = await getRental(tx, orgId, String(args.id));
    if (!initial) throw new HttpError(404, "Rental agreement not found");
    await lockMutationResources(tx, [
      { table: "customers", publicId: String(initial.customerPublicId ?? "") },
      { table: "rental_agreements", publicId: initial.publicId },
      { table: "vehicles", publicId: String(initial.vehicleId ?? "") },
    ]);
    const existing = await getRental(tx, orgId, initial.publicId);
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Rental agreement not found");
    // A rental with a sale is closed once, whatever its status says now.
    if (existing.agreementStatus === "completed" || existing.customerSaleId) {
      return { result: buildResponse(existing), entityKinds: ["rentalAgreements"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    }
    if (!existing.customerPublicId) throw new HttpError(409, "Rental missing customer");
    const customer = await getActive<Customer>(tx, customers, orgId, existing.customerPublicId);
    if (!customer) throw new HttpError(404, "Customer not found");
    const vehicle = existing.vehicleId ? await getActive<Vehicle>(tx, vehicles, orgId, existing.vehicleId) : null;
    if (!vehicle) throw new HttpError(404, "Vehicle not found");

    const rental = await returnRental(tx, session, args, {
      rental: existing, vehicle, customer, expectedVersion,
      actualReturnAt: String(args.actualReturnAt),
      returnMileage: typeof args.returnMileage === "number" ? args.returnMileage : undefined,
      finalAmount: typeof args.finalAmount === "number" ? args.finalAmount : undefined,
      damageNotes: args.damageNotes,
      paymentMethod: String(args.paymentMethod),
    });
    return {
      result: buildResponse(rental),
      entityKinds: ["rentalAgreements", "vehicles", "customerSales", "customerSaleItems", "vehicleCheckIns"],
      touchedSyncIds: [String(rental.syncId ?? existing.publicId), String(vehicle.syncId ?? vehicle.publicId), String(rental.customerSalePublicId)],
    };
  });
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
