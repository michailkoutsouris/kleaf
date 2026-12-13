// Rental agreements on the business file (ADR-0002): a rental-fleet vehicle
// rented to a customer by the day. Creating a rental opens its vehicle
// check-in entry (./checkInLog.ts) and closing it closes the entry; closing
// records the rental's customer sale and the return mileage, once. The rental
// invoice (./invoices.ts) closes it the same way through returnRental. Rental
// CRUD writes the rental alone: never a repair order, appointment or stock
// movement.

import { toOptionalString } from "../lib/normalize";
import { assertEditable, assertStatusChange } from "../lib/status-change";
import { hasStatus } from "../../../src/shared/vocabulary";
import { DEFAULT_RENTAL_PAYMENT_STATUS, DEFAULT_RENTAL_STATUS, OPEN_RENTAL_STATUSES, RENTAL_MACHINE, type PaymentMethod, LOCKED_RENTAL_STATUSES } from "../../../src/shared/vocabularies";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { customers, rentalAgreements, vehicles, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { followCheckIn } from "./checkInLog";
import { type TaxedLine, readSettings, requireTaxGroup, taxLine } from "../local/business-settings";
import { recordSale } from "./customerSales";
import { updateVehicleFrom } from "./vehicles";
import { defineHandler, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";
import { roundMoney } from "../../../src/shared/rounding";
import { DAY_MS, isCalendarDate, zonedDateTimeToUtc } from "../../../src/shared/business-dates";
import { assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, withId, recordNotFound } from "../local/entity-store";

export type Rental = typeof rentalAgreements.$inferSelect;
type Vehicle = typeof vehicles.$inferSelect;
type Customer = typeof customers.$inferSelect;


/** A wall-clock date or date-time as if it were UTC, so a day is always 24 hours (no daylight-saving change in between). */
const wallClockMs = (value: string) =>
  zonedDateTimeToUtc(isCalendarDate(value) ? `${value}T00:00` : value, "UTC")?.getTime() ?? Number.NaN;

/** Every status write of a rental runs this: its check-in entry is open while the vehicle is out. */
const followRentalCheckIn = async (db: Db, rental: Rental, vehicle?: Vehicle | null) =>
  followCheckIn(db, {
    relatedEntityType: "rental_agreement",
    relatedId: rental.publicId,
    status: rental.agreementStatus,
    customerId: rental.customerId,
    vehicle: vehicle !== undefined ? vehicle : await findLive(db, vehicles, rental.vehicleId),
  });

/** Days between pickup and return, rounded up; at least 1. */
export function dayCount(pickup: string, expectedReturn: string) {
  const start = wallClockMs(pickup);
  const end = wallClockMs(expectedReturn);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(1, Math.ceil((end - start) / DAY_MS));
}

/** The days a rental is charged for: pickup to its actual return (a late return pays its extra days), else the expected one. */
export const chargedDays = (rental: Pick<Rental, "pickupAt" | "expectedReturnAt" | "actualReturnAt">) =>
  dayCount(rental.pickupAt, rental.actualReturnAt ?? rental.expectedReturnAt);


/**
 * A rental's taxes on `amount` (its days times the daily rate, or its final
 * amount): its own tax group, else the customer's, else the business default,
 * on the business default for whether prices include tax.
 */
const rentalTaxes = async (db: Db, amount: number, taxGroupId: string | null, customer: Customer, currency?: string | null) => {
  const { tax, pricesIncludeTax, currency: businessCurrency } = await readSettings(db);
  const resolvedCurrency = currency ?? businessCurrency;
  return taxLine(tax, { amount: roundMoney(amount, resolvedCurrency), pricesIncludeTax, currency: resolvedCurrency, groups: [taxGroupId, customer.taxGroupId] });
};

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
  returnMileage?: number; finalAmount?: number; damageNotes?: string; paymentMethod: PaymentMethod; expectedVersion?: number;
}): Promise<Rental> {
  const { rental: existing, vehicle, customer } = a;
  if (!hasStatus(OPEN_RENTAL_STATUSES, existing.agreementStatus)) {
    throw new HttpError(409, "Only open rental agreements can be closed and invoiced");
  }
  const returnDate = a.actualReturnAt.split("T")[0] || a.actualReturnAt;
  const amount = typeof a.finalAmount === "number" ? a.finalAmount
    : chargedDays({ ...existing, actualReturnAt: a.actualReturnAt }) * (existing.dailyRate ?? 0);
  const { gross, ...line } = await rentalTaxes(db, amount, existing.taxGroupId, customer, existing.currency);

  const salePublicId = await recordSale({ db, session, args }, {
    customerId: customer.publicId, saleDate: returnDate, amount: gross, currency: existing.currency,
    paymentMethod: a.paymentMethod, source: { type: "rental_agreement", id: existing.publicId },
    lines: [{ quantity: 1, unitPrice: roundMoney(amount, existing.currency), discountAmount: 0, lineTotal: gross, ...line, name: vehicleHeadline(vehicle) || null, notes: existing.publicId }],
  });
  if (typeof a.returnMileage === "number") {
    await updateVehicleFrom({ db, session, args }, vehicle, { mileage: a.returnMileage });
  }
  const rental = await updateVersioned(db, rentalAgreements, existing, a.expectedVersion, {
    agreementStatus: "completed", paymentStatus: "paid", actualReturnAt: a.actualReturnAt,
    returnMileage: a.returnMileage ?? null, ...rentalTotals({ gross, ...line }, existing.taxGroupId),
    damageNotes: toOptionalString(a.damageNotes) ?? existing.damageNotes,
    customerSaleId: salePublicId,
  });
  await followRentalCheckIn(db, rental, vehicle);
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "rental_agreement", before: existing, after: rental });
  return rental;
}

export const listRentalAgreements = defineHandler("rentalAgreements.listRentalAgreements", async ({ db, args }) => {
  const rows = await db.select().from(rentalAgreements);
  return rows
    .filter((r) => r.deletedAt == null)
    .filter((r) => (args.agreementStatus ? r.agreementStatus === args.agreementStatus : true))
    .sort((a, b) => b.pickupAt.localeCompare(a.pickupAt))
    .map(withId);
});

const getRentalAgreement = defineHandler("rentalAgreements.getRentalAgreement", async ({ db, args }) => {
  const r = await findByPublicId(db, rentalAgreements, String(args.id));
  if (!r || r.deletedAt != null) return null;
  return withId(r);
});

const upsertRentalAgreement = defineHandler("rentalAgreements.upsertRentalAgreement", async ({ pool, session, args }) => {
  const requestedPublicId = args.id ? normalizePublicId(args.id) : null;
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const vehicle = await findLive(tx, vehicles, args.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    if (vehicle.ownership !== "rental_fleet") throw new HttpError(409, "Only rental-fleet vehicles can be rented");
    const customer = await findLive(tx, customers, args.customerId);
    if (!customer) throw recordNotFound("customer");

    const pickupAt = args.pickupAt ?? "";
    const expectedReturnAt = args.expectedReturnAt ?? "";
    const existing = requestedPublicId ? await findForUpsert(tx, rentalAgreements, requestedPublicId, expectedVersion) : null;
    const currency = existing?.currency ?? (await readSettings(tx)).currency;
    const dailyRate = roundMoney(args.dailyRate ?? 0, currency);
    const currentStatus = existing?.agreementStatus ?? null;
    assertEditable(RENTAL_MACHINE, currentStatus);
    // Returning the vehicle is its own action: an edit only makes a plain status change.
    if (args.agreementStatus != null) assertStatusChange(RENTAL_MACHINE, currentStatus, args.agreementStatus, "rental");
    // An edit that leaves the tax group out keeps the rental's.
    const taxGroupId = args.taxGroupId !== undefined ? await requireTaxGroup(tx, args.taxGroupId) : existing?.taxGroupId ?? null;
    const taxes = rentalTotals(await rentalTaxes(tx, dayCount(pickupAt, expectedReturnAt) * dailyRate, taxGroupId, customer, currency), taxGroupId);
    const now = Date.now();
    const payload = {
      vehicleId: vehicle.publicId,
      customerId: customer.publicId,
      pickupAt,
      expectedReturnAt,
      pickupMileage: args.pickupMileage ?? null,
      dailyRate,
      depositAmount: args.depositAmount == null ? null : roundMoney(args.depositAmount, currency),
      ...taxes,
      paymentStatus: args.paymentStatus ?? existing?.paymentStatus ?? DEFAULT_RENTAL_PAYMENT_STATUS,
      agreementStatus: args.agreementStatus ?? currentStatus ?? DEFAULT_RENTAL_STATUS,
      pickupLocation: toOptionalString(args.pickupLocation),
      returnLocation: toOptionalString(args.returnLocation),
      damageNotes: toOptionalString(args.damageNotes),
      notes: toOptionalString(args.notes),
    };
    const publicId = existing?.publicId ?? requestedPublicId ?? allocatePublicId(tx, "rentalAgreements");
    let after: Rental;
    if (existing) {
      after = await updateVersioned(tx, rentalAgreements, existing, expectedVersion, payload);
    } else {
      await tx.insert(rentalAgreements).values({
        publicId,
        currency,
        ...createStamp(now),
        ...payload,
      });
      after = (await findByPublicId(tx, rentalAgreements, publicId))!;
    }
    await followRentalCheckIn(tx, after, vehicle);
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "rental_agreement", before: existing, after }
        : { action: "create", entityType: "rental_agreement", before: null, after },
    );
    return {
      result: withId(after),
    };
  });
});

const deleteRentalAgreement = defineHandler("rentalAgreements.deleteRentalAgreement", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const rental = await findLive(tx, rentalAgreements, args.id);
    if (hasStatus(LOCKED_RENTAL_STATUSES, rental?.agreementStatus)) throw new HttpError(409, "Completed rentals cannot be deleted");
    await softDelete({ db: tx, session, args }, rentalAgreements, { id: args.id, expectedVersion, entityType: "rental_agreement" });
    return { result: { success: true } };
  }));

const updateRentalAgreementStatus = defineHandler("rentalAgreements.updateRentalAgreementStatus", async ({ pool, session, args }) => {
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await requireRecord(tx, rentalAgreements, args.id, "rental_agreement", expectedVersion);
    const status = args.agreementStatus;
    assertStatusChange(RENTAL_MACHINE, existing.agreementStatus, status, "rental");
    assertVersion(existing, expectedVersion);
    let updated = existing;
    if (existing.agreementStatus !== status) {
      updated = await updateVersioned(tx, rentalAgreements, existing, expectedVersion, { agreementStatus: status });
      await followRentalCheckIn(tx, updated);
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "rental_agreement", before: existing, after: updated });
    }
    return { result: withId(updated)};
  });
});

export const rentalAgreementHandlers = {
  "rentalAgreements.listRentalAgreements": listRentalAgreements,
  "rentalAgreements.getRentalAgreement": getRentalAgreement,
  "rentalAgreements.upsertRentalAgreement": upsertRentalAgreement,
  "rentalAgreements.deleteRentalAgreement": deleteRentalAgreement,
  "rentalAgreements.updateRentalAgreementStatus": updateRentalAgreementStatus,
} satisfies RpcTable<RpcHandler>;
