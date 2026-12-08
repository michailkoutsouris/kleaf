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
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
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
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r: unknown[]) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) => allocatePublicId(name, (c) => existsPublicId(db, table, orgId, c));
const buildResponse = (r: Listing) => ({ ...r, id: r.publicId });

export const vehicleHeadline = (v: Pick<Vehicle, "make" | "model" | "year"> | null | undefined) =>
  v ? [v.make, v.model, v.year ? String(v.year) : ""].filter(Boolean).join(" ") : "Vehicle";

export async function getActive<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, orgId: string, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}
export async function getListing(db: Db, orgId: string, pid: string): Promise<Listing | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(vehicleSalesListings)
    .where(and(eq(vehicleSalesListings.organizationId, orgId), eq(vehicleSalesListings.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

const safeListing = (record: Listing) => ({ publicId: record.publicId, version: record.version, listingStatus: record.listingStatus, deletedAt: record.deletedAt });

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
  const orgId = session.organizationId;
  const userId = session.userId;
  const now = Date.now();
  const { listing: existing, vehicle, customer } = a;
  const taxGroupId = args.taxGroupId !== undefined ? await requireTaxGroup(db, orgId, args.taxGroupId) : existing.taxGroupId;
  const { gross, ...line } = taxLine(await readTaxSettings(db, orgId), a.soldPrice, await readPricesIncludeTax(db, orgId), taxGroupId, customer.taxGroupId);
  const salePublicId = await alloc(db, customerSales, "customerSales", orgId);
  await db.insert(customerSales).values({
    organizationId: orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
    customerId: customer.publicId, customerPublicId: customer.publicId, saleDate: a.soldAt, amount: gross,
    currency: await readBusinessCurrency(db, orgId),
    paymentMethod: a.paymentMethod, notes: `Vehicle sale ${vehicle.publicId} (${vehicleHeadline(vehicle)})`,
  });
  const linePublicId = await alloc(db, customerSaleItems, "customerSaleItems", orgId);
  await db.insert(customerSaleItems).values({
    organizationId: orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId }),
    customerSaleId: salePublicId, quantity: 1, unitPrice: a.soldPrice, discountAmount: 0, lineTotal: gross, ...line,
    name: vehicleHeadline(vehicle),
    notes: vehicle.vin ? `VIN: ${vehicle.vin}` : undefined,
  });
  await addSaleToCustomer(db, orgId, customer.publicId, gross, a.soldAt);
  const listingRows = await db.update(vehicleSalesListings).set({
    listingStatus: "sold", soldAt: a.soldAt, soldPrice: a.soldPrice, taxGroupId,
    soldToCustomerId: customer.publicId, soldToCustomerPublicId: customer.publicId,
    customerSaleId: salePublicId, customerSalePublicId: salePublicId,
    updatedAt: now,
    updatedByUserId: userId,
    version: atomicVersionIncrement(vehicleSalesListings.version),
  }).where(and(
    eq(vehicleSalesListings.organizationId, orgId),
    eq(vehicleSalesListings.publicId, existing.publicId),
    eq(vehicleSalesListings.version, a.expectedVersion ?? existing.version),
    isNull(vehicleSalesListings.deletedAt),
  )).returning();
  const listing = await resolveConditionalWrite({
    updated: listingRows,
    expectedVersion: a.expectedVersion ?? existing.version,
    loadCurrent: () => getListing(db, orgId, existing.publicId),
    safeCurrent: safeListing,
  });
  const vehicleRows = await db.update(vehicles).set({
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
    loadCurrent: () => getActive<Vehicle>(db, vehicles, orgId, vehicle.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, ownership: record.ownership }),
  });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: listing });
  return listing;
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

const upsertVehicleSalesListing: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation({ pool, ...mutation(session, "vehicleSalesListings.upsertVehicleSalesListing", args, "serializable") }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [
      ...(requestedPublicId ? [{ table: "vehicle_sales_listings", publicId: requestedPublicId }] : []),
      { table: "vehicles", publicId: String(args.vehicleId) },
    ]);
    const vehicle = await getActive<Vehicle>(tx, vehicles, orgId, String(args.vehicleId));
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    if (vehicle.ownership !== "dealer_stock") throw new HttpError(409, "Only dealer-stock vehicles can have sales listings");

    const now = Date.now();
    const existing = requestedPublicId ? await getListing(tx, orgId, requestedPublicId) : null;
    // Selling is its own action: an edit only makes a plain status change.
    if (args.listingStatus != null) assertStatusChange(LISTING_MACHINE, existing?.listingStatus ?? null, String(args.listingStatus), "listing");
    const listingStatus = String(args.listingStatus ?? existing?.listingStatus ?? "draft");
    const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, vehicleSalesListings, "vehicleSalesListings", orgId);
    const payload = {
      // An edit that leaves the tax group out keeps the listing's.
      taxGroupId: args.taxGroupId !== undefined ? await requireTaxGroup(tx, orgId, args.taxGroupId) : existing?.taxGroupId ?? null,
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
        safeCurrent: safeListing,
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
    return { result: buildResponse(saved), entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(saved.syncId ?? args.syncId ?? publicId)] };
  });
};

const deleteVehicleSalesListing: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation({ pool, ...mutation(session, "vehicleSalesListings.deleteVehicleSalesListing", args, "read-committed") }, async ({ tx, expectedVersion }) => {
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
      safeCurrent: safeListing,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "vehicle_sales_listing", before: existing, after: null });
    return { result, entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
  });
};

const updateVehicleSalesListingStatus: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation({ pool, ...mutation(session, "vehicleSalesListings.updateVehicleSalesListingStatus", args, "read-committed") }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [{ table: "vehicle_sales_listings", publicId: String(args.id) }]);
    const existing = await getListing(tx, orgId, String(args.id));
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Listing not found");
    const status = String(args.listingStatus);
    assertStatusChange(LISTING_MACHINE, existing.listingStatus, status, "listing");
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
        safeCurrent: safeListing,
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: updated });
    }
    return { result: buildResponse(updated), entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
  });
};

const markVehicleSalesListingSold: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  return runOrgMutation({ pool, ...mutation(session, "vehicleSalesListings.markVehicleSalesListingSold", args, "serializable") }, async ({ tx, expectedVersion }) => {
    const initial = await getListing(tx, orgId, String(args.id));
    if (!initial) throw new HttpError(404, "Listing not found");
    await lockMutationResources(tx, [
      { table: "customers", publicId: String(args.soldToCustomerId) },
      { table: "vehicle_sales_listings", publicId: initial.publicId },
      { table: "vehicles", publicId: String(initial.vehicleId ?? "") },
    ]);
    const existing = await getListing(tx, orgId, initial.publicId);
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Listing not found");
    // A listing with a sale is sold once, whatever its status says now.
    if (existing.listingStatus === "sold" || existing.customerSaleId) {
      return { result: buildResponse(existing), entityKinds: ["vehicleSalesListings"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    }
    const customer = await getActive<Customer>(tx, customers, orgId, String(args.soldToCustomerId));
    if (!customer) throw new HttpError(404, "Customer not found");
    const vehicle = existing.vehicleId ? await getActive<Vehicle>(tx, vehicles, orgId, existing.vehicleId) : null;
    if (!vehicle) throw new HttpError(404, "Vehicle not found");

    const listing = await sellListing(tx, session, args, {
      listing: existing, vehicle, customer, expectedVersion,
      soldPrice: money(args.soldPrice, 0), soldAt: String(args.soldAt), paymentMethod: String(args.paymentMethod),
    });
    return {
      result: buildResponse(listing),
      entityKinds: ["vehicleSalesListings", "vehicles", "customerSales", "customerSaleItems"],
      touchedSyncIds: [String(listing.syncId ?? existing.publicId), String(vehicle.syncId ?? vehicle.publicId), String(listing.customerSalePublicId)],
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
