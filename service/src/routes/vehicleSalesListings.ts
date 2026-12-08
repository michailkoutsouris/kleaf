// Vehicle sales listings on the business file (ADR-0002): a dealer-stock
// vehicle offered for sale. Marking one sold records its customer sale and
// makes the vehicle the buyer's, once; the vehicle sale invoice
// (./invoices.ts) does the same through sellListing. Listing CRUD writes the
// listing alone: never a repair order, appointment or stock movement.
import { and, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { assertStatusChange } from "../lib/status-change";
import { LISTING_MACHINE } from "../../../src/shared/vocabularies";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { businessToday } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { customers, customerSaleItems, customerSales, vehicles, vehicleSalesListings } from "../local/schema";
import { HttpError } from "../session";
import { readBusinessCurrency, readPricesIncludeTax, readTaxSettings, requireTaxGroup, taxLine } from "./settings";
import { addSaleToCustomer } from "./customerSales";
import type { LocalRpcHandler as RpcHandler, LocalSession } from "./types";
import { roundMoney } from "../../../src/shared/tax-engine";

export type Listing = typeof vehicleSalesListings.$inferSelect;
type Vehicle = typeof vehicles.$inferSelect;
type Customer = typeof customers.$inferSelect;

const money = (v: unknown, f = 0) => roundMoney(Number.isFinite(Number(v)) ? Number(v) : f);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, c: string) =>
  db.select({ id: table.id }).from(table).where(and(eq(table.publicId, c))).limit(1).then((r: unknown[]) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any) => allocatePublicId(name, (c) => existsPublicId(db, table, c));
const buildResponse = (r: Listing) => ({ ...r, id: r.publicId });

export const vehicleHeadline = (v: Pick<Vehicle, "make" | "model" | "year"> | null | undefined) =>
  v ? [v.make, v.model, v.year ? String(v.year) : ""].filter(Boolean).join(" ") : "Vehicle";

export async function getActive<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table).where(and(eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}
export async function getListing(db: Db, pid: string): Promise<Listing | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(vehicleSalesListings)
    .where(and(eq(vehicleSalesListings.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

const safeListing = (record: Listing) => ({ publicId: record.publicId, version: record.version, listingStatus: record.listingStatus, deletedAt: record.deletedAt });

const mutation = (operationName: string, args: Record<string, any>) => ({
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  versionPolicy: "optional" as const,
});

/**
 * Sells a listing's vehicle: records the customer sale (one line, the sold
 * price through the tax engine: the listing's tax group, which `args.taxGroupId`
 * sets, else the buyer's, else the business default, on the business default
 * for whether prices include tax), marks the listing sold to the customer and
 * makes the vehicle theirs, logged to History. Runs in the caller's write
 * transaction.
 */
export async function sellListing(db: Db, session: LocalSession, args: Record<string, any>, a: {
  listing: Listing; vehicle: Vehicle; customer: Customer; soldPrice: number; soldAt: string; paymentMethod: string; expectedVersion?: number;
}): Promise<Listing> {
  const now = Date.now();
  const { listing: existing, vehicle, customer } = a;
  const taxGroupId = args.taxGroupId !== undefined ? await requireTaxGroup(db, args.taxGroupId) : existing.taxGroupId;
  const { gross, ...line } = taxLine(await readTaxSettings(db), a.soldPrice, await readPricesIncludeTax(db), taxGroupId, customer.taxGroupId);
  const salePublicId = await alloc(db, customerSales, "customerSales");
  await db.insert(customerSales).values({
    publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now }),
    customerId: customer.publicId, saleDate: a.soldAt, amount: gross,
    currency: await readBusinessCurrency(db),
    paymentMethod: a.paymentMethod, notes: `Vehicle sale ${vehicle.publicId} (${vehicleHeadline(vehicle)})`,
  });
  const linePublicId = await alloc(db, customerSaleItems, "customerSaleItems");
  await db.insert(customerSaleItems).values({
    publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now }),
    customerSaleId: salePublicId, quantity: 1, unitPrice: a.soldPrice, discountAmount: 0, lineTotal: gross, ...line,
    name: vehicleHeadline(vehicle),
    notes: vehicle.vin ? `VIN: ${vehicle.vin}` : undefined,
  });
  await addSaleToCustomer(db, customer.publicId, gross, a.soldAt);
  const listingRows = await db.update(vehicleSalesListings).set({
    listingStatus: "sold", soldAt: a.soldAt, soldPrice: a.soldPrice, taxGroupId,
    soldToCustomerId: customer.publicId, 
    customerSaleId: salePublicId, 
    updatedAt: now,
    version: atomicVersionIncrement(vehicleSalesListings.version),
  }).where(and(
    eq(vehicleSalesListings.publicId, existing.publicId),
    eq(vehicleSalesListings.version, a.expectedVersion ?? existing.version),
    isNull(vehicleSalesListings.deletedAt),
  )).returning();
  const listing = await resolveConditionalWrite({
    updated: listingRows,
    expectedVersion: a.expectedVersion ?? existing.version,
    loadCurrent: () => getListing(db, existing.publicId),
    safeCurrent: safeListing,
  });
  const vehicleRows = await db.update(vehicles).set({
    ownership: "customer", customerId: customer.publicId, 
    updatedAt: now,
    version: atomicVersionIncrement(vehicles.version),
  }).where(and(
    eq(vehicles.publicId, vehicle.publicId),
    eq(vehicles.version, vehicle.version),
    isNull(vehicles.deletedAt),
  )).returning();
  await resolveConditionalWrite({
    updated: vehicleRows,
    expectedVersion: vehicle.version,
    loadCurrent: () => getActive<Vehicle>(db, vehicles, vehicle.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, ownership: record.ownership }),
  });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: listing });
  return listing;
}

const listVehicleSalesListings: RpcHandler = async ({ db, session, args }) => {
  const rows = await db.select().from(vehicleSalesListings);
  return rows
    .filter((r) => r.isActive !== false && r.deletedAt == null)
    .filter((r) => (args.listingStatus ? r.listingStatus === args.listingStatus : true))
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
    .map(buildResponse);
};

const getVehicleSalesListing: RpcHandler = async ({ db, session, args }) => {
  const r = await getListing(db, String(args.id));
  if (!r || r.isActive === false || r.deletedAt != null) return null;
  return buildResponse(r);
};

const upsertVehicleSalesListing: RpcHandler = async ({ pool, session, args }) => {
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  return runMutation({ pool, ...mutation("vehicleSalesListings.upsertVehicleSalesListing", args) }, async ({ tx, expectedVersion }) => {
    const vehicle = await getActive<Vehicle>(tx, vehicles, String(args.vehicleId));
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    if (vehicle.ownership !== "dealer_stock") throw new HttpError(409, "Only dealer-stock vehicles can have sales listings");

    const now = Date.now();
    const existing = requestedPublicId ? await getListing(tx, requestedPublicId) : null;
    // Selling is its own action: an edit only makes a plain status change.
    if (args.listingStatus != null) assertStatusChange(LISTING_MACHINE, existing?.listingStatus ?? null, String(args.listingStatus), "listing");
    const listingStatus = String(args.listingStatus ?? existing?.listingStatus ?? "draft");
    const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, vehicleSalesListings, "vehicleSalesListings");
    const payload = {
      // An edit that leaves the tax group out keeps the listing's.
      taxGroupId: args.taxGroupId !== undefined ? await requireTaxGroup(tx, args.taxGroupId) : existing?.taxGroupId ?? null,
      vehicleId: vehicle.publicId,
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
        updatedAt: now,
        version: atomicVersionIncrement(vehicleSalesListings.version),
      }).where(and(
        eq(vehicleSalesListings.publicId, publicId),
        eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
        isNull(vehicleSalesListings.deletedAt),
      )).returning();
      saved = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getListing(tx, publicId),
        safeCurrent: safeListing,
      });
    } else {
      await tx.insert(vehicleSalesListings).values({
publicId, createdAt: now,
        ...buildCreateSyncFields({ now }), ...payload,
      });
      saved = (await getListing(tx, publicId))!;
    }
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "vehicle_sales_listing", before: existing, after: saved }
        : { action: "create", entityType: "vehicle_sales_listing", before: null, after: saved },
    );
    return { result: buildResponse(saved)};
  });
};

const deleteVehicleSalesListing: RpcHandler = async ({ pool, session, args }) => {
  return runMutation({ pool, ...mutation("vehicleSalesListings.deleteVehicleSalesListing", args) }, async ({ tx, expectedVersion }) => {
    const existing = await getListing(tx, String(args.id));
    if (!existing) throw new HttpError(404, "Listing not found");
    const result = { success: true };
    if (existing.deletedAt != null || existing.isActive === false) {
      return { result};
    }
    if (existing.listingStatus === "sold") throw new HttpError(409, "Sold listings cannot be deleted");
    const now = Date.now();
    const rows = await tx.update(vehicleSalesListings).set({
      isActive: false,
      deletedAt: now,
      updatedAt: now,
      version: atomicVersionIncrement(vehicleSalesListings.version),
    }).where(and(
      eq(vehicleSalesListings.publicId, existing.publicId),
      eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
      isNull(vehicleSalesListings.deletedAt),
    )).returning();
    await resolveConditionalWrite({
      updated: rows,
      expectedVersion: expectedVersion ?? existing.version,
      loadCurrent: () => getListing(tx, existing.publicId),
      safeCurrent: safeListing,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "vehicle_sales_listing", before: existing, after: null });
    return { result};
  });
};

const updateVehicleSalesListingStatus: RpcHandler = async ({ pool, session, args }) => {
  return runMutation({ pool, ...mutation("vehicleSalesListings.updateVehicleSalesListingStatus", args) }, async ({ tx, expectedVersion }) => {
    const existing = await getListing(tx, String(args.id));
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Listing not found");
    const status = String(args.listingStatus);
    assertStatusChange(LISTING_MACHINE, existing.listingStatus, status, "listing");
    let updated = existing;
    if (existing.listingStatus !== status || (expectedVersion !== undefined && expectedVersion !== existing.version)) {
      const rows = await tx.update(vehicleSalesListings).set({
        listingStatus: status,
        listedAt: status === "available" && !existing.listedAt ? businessToday(session) : existing.listedAt,
        updatedAt: Date.now(),
        version: atomicVersionIncrement(vehicleSalesListings.version),
      }).where(and(
        eq(vehicleSalesListings.publicId, existing.publicId),
        eq(vehicleSalesListings.version, expectedVersion ?? existing.version),
        isNull(vehicleSalesListings.deletedAt),
      )).returning();
      updated = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getListing(tx, existing.publicId),
        safeCurrent: safeListing,
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: updated });
    }
    return { result: buildResponse(updated)};
  });
};

const markVehicleSalesListingSold: RpcHandler = async ({ pool, session, args }) => {
  return runMutation({ pool, ...mutation("vehicleSalesListings.markVehicleSalesListingSold", args) }, async ({ tx, expectedVersion }) => {
    const initial = await getListing(tx, String(args.id));
    if (!initial) throw new HttpError(404, "Listing not found");
    const existing = await getListing(tx, initial.publicId);
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Listing not found");
    // A listing with a sale is sold once, whatever its status says now.
    if (existing.listingStatus === "sold" || existing.customerSaleId) {
      return { result: buildResponse(existing)};
    }
    const customer = await getActive<Customer>(tx, customers, String(args.soldToCustomerId));
    if (!customer) throw new HttpError(404, "Customer not found");
    const vehicle = existing.vehicleId ? await getActive<Vehicle>(tx, vehicles, existing.vehicleId) : null;
    if (!vehicle) throw new HttpError(404, "Vehicle not found");

    const listing = await sellListing(tx, session, args, {
      listing: existing, vehicle, customer, expectedVersion,
      soldPrice: money(args.soldPrice, 0), soldAt: String(args.soldAt), paymentMethod: String(args.paymentMethod),
    });
    return {
      result: buildResponse(listing),
    };
  });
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
