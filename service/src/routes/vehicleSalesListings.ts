// Vehicle sales listings on the business file (ADR-0002): a dealer-stock
// vehicle offered for sale. Marking one sold records its customer sale and
// makes the vehicle the buyer's, once; the vehicle sale invoice
// (./invoices.ts) does the same through sellListing. Listing CRUD writes the
// listing alone: never a repair order, appointment or stock movement.

import { toOptionalString } from "../lib/normalize";
import { assertStatusChange } from "../lib/status-change";
import { LISTING_MACHINE } from "../../../src/shared/vocabularies";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { customers, vehicles, vehicleSalesListings } from "../local/schema";
import { HttpError } from "../session";
import { readSettings, requireTaxGroup, taxLine } from "../local/business-settings";
import { recordSale } from "./customerSales";
import { defineHandler, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import { assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned } from "../local/entity-store";

export type Listing = typeof vehicleSalesListings.$inferSelect;
type Vehicle = typeof vehicles.$inferSelect;
type Customer = typeof customers.$inferSelect;

const buildResponse = (r: Listing) => ({ ...r, id: r.publicId });

export const vehicleHeadline = (v: Pick<Vehicle, "make" | "model" | "year"> | null | undefined) =>
  v ? [v.make, v.model, v.year ? String(v.year) : ""].filter(Boolean).join(" ") : "Vehicle";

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
  const { listing: existing, vehicle, customer } = a;
  const taxGroupId = args.taxGroupId !== undefined ? await requireTaxGroup(db, args.taxGroupId) : existing.taxGroupId;
  const settings = await readSettings(db);
  const { gross, ...line } = taxLine(settings.tax, a.soldPrice, settings.taxIncluded, taxGroupId, customer.taxGroupId);
  const salePublicId = await recordSale(db, {
    customerId: customer.publicId, saleDate: a.soldAt, amount: gross, currency: settings.currency,
    paymentMethod: a.paymentMethod, notes: `Vehicle sale ${vehicle.publicId} (${vehicleHeadline(vehicle)})`,
    lines: [{ quantity: 1, unitPrice: a.soldPrice, discountAmount: 0, lineTotal: gross, ...line, name: vehicleHeadline(vehicle), notes: vehicle.vin ? `VIN: ${vehicle.vin}` : undefined }],
  });
  const listing = await updateVersioned(db, vehicleSalesListings, existing, a.expectedVersion, {
    listingStatus: "sold", soldAt: a.soldAt, soldPrice: a.soldPrice, taxGroupId,
    soldToCustomerId: customer.publicId, customerSaleId: salePublicId,
  });
  await updateVersioned(db, vehicles, vehicle, undefined, { ownership: "customer", customerId: customer.publicId });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: listing });
  return listing;
}

export const listVehicleSalesListings = defineHandler(async ({ db, session, args }) => {
  const rows = await db.select().from(vehicleSalesListings);
  return rows
    .filter((r) => r.isActive !== false && r.deletedAt == null)
    .filter((r) => (args.listingStatus ? r.listingStatus === args.listingStatus : true))
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
    .map(buildResponse);
});

const getVehicleSalesListing = defineHandler(async ({ db, session, args }) => {
  const r = await findByPublicId(db, vehicleSalesListings, String(args.id));
  if (!r || r.isActive === false || r.deletedAt != null) return null;
  return buildResponse(r);
});

const upsertVehicleSalesListing = defineHandler(async ({ pool, session, args }) => {
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const vehicle = await findLive(tx, vehicles, String(args.vehicleId));
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    if (vehicle.ownership !== "dealer_stock") throw new HttpError(409, "Only dealer-stock vehicles can have sales listings");

    const now = Date.now();
    const existing = requestedPublicId ? await findForUpsert(tx, vehicleSalesListings, requestedPublicId, expectedVersion) : null;
    // Selling is its own action: an edit only makes a plain status change.
    if (args.listingStatus != null) assertStatusChange(LISTING_MACHINE, existing?.listingStatus ?? null, String(args.listingStatus), "listing");
    const listingStatus = String(args.listingStatus ?? existing?.listingStatus ?? "draft");
    const publicId = existing?.publicId ?? requestedPublicId ?? allocatePublicId(tx, "vehicleSalesListings");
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
      listedAt: existing?.listedAt ?? (listingStatus === "available" ? session.today : undefined),
      description: toOptionalString(args.description),
      featurePoints: Array.isArray(args.featurePoints) ? args.featurePoints.map(String) : undefined,
      isActive: true as const,
    };
    let saved: Listing;
    if (existing) {
      saved = await updateVersioned(tx, vehicleSalesListings, existing, expectedVersion, payload);
    } else {
      await tx.insert(vehicleSalesListings).values({
publicId, createdAt: now,
        ...buildCreateSyncFields({ now }), ...payload,
      });
      saved = (await findByPublicId(tx, vehicleSalesListings, publicId))!;
    }
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "vehicle_sales_listing", before: existing, after: saved }
        : { action: "create", entityType: "vehicle_sales_listing", before: null, after: saved },
    );
    return { result: buildResponse(saved)};
  });
});

const deleteVehicleSalesListing = defineHandler(async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const listing = await findLive(tx, vehicleSalesListings, args.id);
    if (listing?.listingStatus === "sold") throw new HttpError(409, "Sold listings cannot be deleted");
    await softDelete({ db: tx, session, args }, vehicleSalesListings, { id: args.id, expectedVersion, what: "Listing", entityType: "vehicle_sales_listing" });
    return { result: { success: true } };
  }));

const updateVehicleSalesListingStatus = defineHandler(async ({ pool, session, args }) => {
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await requireRecord(tx, vehicleSalesListings, args.id, "Listing", expectedVersion);
    const status = String(args.listingStatus);
    assertStatusChange(LISTING_MACHINE, existing.listingStatus, status, "listing");
    assertVersion(existing, expectedVersion);
    let updated = existing;
    if (existing.listingStatus !== status) {
      updated = await updateVersioned(tx, vehicleSalesListings, existing, expectedVersion, {
        listingStatus: status,
        listedAt: status === "available" && !existing.listedAt ? session.today : existing.listedAt,
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: updated });
    }
    return { result: buildResponse(updated)};
  });
});

export const vehicleSalesListingHandlers = {
  "vehicleSalesListings.listVehicleSalesListings": listVehicleSalesListings,
  "vehicleSalesListings.getVehicleSalesListing": getVehicleSalesListing,
  "vehicleSalesListings.upsertVehicleSalesListing": upsertVehicleSalesListing,
  "vehicleSalesListings.deleteVehicleSalesListing": deleteVehicleSalesListing,
  "vehicleSalesListings.updateVehicleSalesListingStatus": updateVehicleSalesListingStatus,
} satisfies RpcTable<RpcHandler>;
