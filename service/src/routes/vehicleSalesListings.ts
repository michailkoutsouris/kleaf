// Vehicle sales listings on the business file (ADR-0002): a dealer-stock
// vehicle offered for sale. Marking one sold records its customer sale and
// makes the vehicle the buyer's, once; the vehicle sale invoice
// (./invoices.ts) does the same through sellListing. Listing CRUD writes the
// listing alone: never a repair order, appointment or stock movement.

import { toOptionalString } from "../lib/normalize";
import { assertEditable, assertStatusChange } from "../lib/status-change";
import { hasStatus } from "../../../src/shared/vocabulary";
import { DEFAULT_LISTING_STATUS, LISTING_MACHINE, type PaymentMethod, LOCKED_LISTING_STATUSES } from "../../../src/shared/vocabularies";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { customers, vehicles, vehicleSalesListings, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { readSettings, requireTaxGroup, taxInCost, taxLine } from "../local/business-settings";
import { roundMoney } from "../../../src/shared/rounding";
import { recordSale } from "./customerSales";
import { updateVehicleFrom } from "./vehicles";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";
import { defineHandler, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import { assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, withId, recordNotFound } from "../local/entity-store";

export type Listing = typeof vehicleSalesListings.$inferSelect;
type Vehicle = typeof vehicles.$inferSelect;
type Customer = typeof customers.$inferSelect;


/**
 * Sells a listing's vehicle: records the customer sale (one line, the sold
 * price through the tax engine: the listing's tax group, which `args.taxGroupId`
 * sets, else the buyer's, else the business default, on the business default
 * for whether prices include tax), marks the listing sold to the customer and
 * makes the vehicle theirs, logged to History. Runs in the caller's write
 * transaction.
 */
export async function sellListing(db: Db, session: LocalSession, args: Record<string, any>, a: {
  listing: Listing; vehicle: Vehicle; customer: Customer; soldPrice: number; soldAt: string; paymentMethod: PaymentMethod; expectedVersion?: number;
}): Promise<Listing> {
  const { listing: existing, vehicle, customer } = a;
  if (existing.listingStatus === "withdrawn") {
    throw new HttpError(409, "Withdrawn vehicle sales listings cannot be sold or invoiced");
  }
  if (vehicle.ownership !== "dealer_stock") {
    throw new HttpError(409, "Only dealer-stock vehicles can be sold from a listing");
  }
  const taxGroupId = args.taxGroupId !== undefined ? await requireTaxGroup(db, args.taxGroupId) : existing.taxGroupId;
  const settings = await readSettings(db);
  const soldPrice = roundMoney(a.soldPrice, settings.currency);
  const { gross, ...line } = taxLine(settings.tax, { amount: soldPrice, pricesIncludeTax: settings.pricesIncludeTax, currency: settings.currency, groups: [taxGroupId, customer.taxGroupId] });
  const salePublicId = await recordSale({ db, session, args }, {
    customerId: customer.publicId, saleDate: a.soldAt, amount: gross, currency: settings.currency,
    paymentMethod: a.paymentMethod, source: { type: "vehicle_sales_listing", id: existing.publicId },
    lines: [{
      quantity: 1, unitPrice: soldPrice, discountAmount: 0, lineTotal: gross, ...line, name: vehicleHeadline(vehicle) || null, notes: vehicle.vin ?? undefined,
      otherGoods: { cost: existing.acquisitionCost || null, tax: taxInCost(settings.tax, existing.acquisitionCost, taxGroupId) },
    }],
  });
  const listing = await updateVersioned(db, vehicleSalesListings, existing, a.expectedVersion, {
    listingStatus: "sold", soldAt: a.soldAt, soldPrice, taxGroupId,
    soldToCustomerId: customer.publicId, customerSaleId: salePublicId,
  });
  await updateVehicleFrom({ db, session, args }, vehicle, { ownership: "customer", customerId: customer.publicId });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "vehicle_sales_listing", before: existing, after: listing });
  return listing;
}

export const listVehicleSalesListings = defineHandler("vehicleSalesListings.listVehicleSalesListings", async ({ db, args }) => {
  const rows = await db.select().from(vehicleSalesListings);
  return rows
    .filter((r) => r.deletedAt == null)
    .filter((r) => (args.listingStatus ? r.listingStatus === args.listingStatus : true))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(withId);
});

const getVehicleSalesListing = defineHandler("vehicleSalesListings.getVehicleSalesListing", async ({ db, args }) => {
  const r = await findByPublicId(db, vehicleSalesListings, String(args.id));
  if (!r || r.deletedAt != null) return null;
  return withId(r);
});

const upsertVehicleSalesListing = defineHandler("vehicleSalesListings.upsertVehicleSalesListing", async ({ pool, session, args }) => {
  const requestedPublicId = args.id ? normalizePublicId(args.id) : null;
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const vehicle = await findLive(tx, vehicles, args.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    if (vehicle.ownership !== "dealer_stock") throw new HttpError(409, "Only dealer-stock vehicles can have sales listings");

    const now = Date.now();
    const existing = requestedPublicId ? await findForUpsert(tx, vehicleSalesListings, requestedPublicId, expectedVersion) : null;
    assertEditable(LISTING_MACHINE, existing?.listingStatus);
    // Selling is its own action: an edit only makes a plain status change.
    if (args.listingStatus != null) assertStatusChange(LISTING_MACHINE, existing?.listingStatus ?? null, args.listingStatus, "listing");
    const listingStatus = args.listingStatus ?? existing?.listingStatus ?? DEFAULT_LISTING_STATUS;
    const publicId = existing?.publicId ?? requestedPublicId ?? allocatePublicId(tx, "vehicleSalesListings");
    const { currency } = await readSettings(tx);
    const payload = {
      // An edit that leaves the tax group out keeps the listing's.
      taxGroupId: args.taxGroupId !== undefined ? await requireTaxGroup(tx, args.taxGroupId) : existing?.taxGroupId ?? null,
      vehicleId: vehicle.publicId,
      acquisitionCost: args.acquisitionCost == null ? null : roundMoney(args.acquisitionCost, currency),
      acquisitionDate: toOptionalString(args.acquisitionDate),
      acquisitionSource: args.acquisitionSource ?? null,
      askingPrice: args.askingPrice == null ? null : roundMoney(args.askingPrice, currency),
      minimumPrice: args.minimumPrice == null ? null : roundMoney(args.minimumPrice, currency),
      listingStatus,
      listedAt: existing?.listedAt ?? (listingStatus === "available" ? session.today : undefined),
      description: toOptionalString(args.description),
      featurePoints: Array.isArray(args.featurePoints) ? args.featurePoints.map(String) : null,
    };
    let saved: Listing;
    if (existing) {
      saved = await updateVersioned(tx, vehicleSalesListings, existing, expectedVersion, payload);
    } else {
      await tx.insert(vehicleSalesListings).values({
publicId, ...createStamp(now), ...payload,
      });
      saved = (await findByPublicId(tx, vehicleSalesListings, publicId))!;
    }
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "vehicle_sales_listing", before: existing, after: saved }
        : { action: "create", entityType: "vehicle_sales_listing", before: null, after: saved },
    );
    return { result: withId(saved)};
  });
});

const deleteVehicleSalesListing = defineHandler("vehicleSalesListings.deleteVehicleSalesListing", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const listing = await findLive(tx, vehicleSalesListings, args.id);
    if (hasStatus(LOCKED_LISTING_STATUSES, listing?.listingStatus)) throw new HttpError(409, "Sold listings cannot be deleted");
    await softDelete({ db: tx, session, args }, vehicleSalesListings, { id: args.id, expectedVersion, entityType: "vehicle_sales_listing" });
    return { result: { success: true } };
  }));

const updateVehicleSalesListingStatus = defineHandler("vehicleSalesListings.updateVehicleSalesListingStatus", async ({ pool, session, args }) => {
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await requireRecord(tx, vehicleSalesListings, args.id, "vehicle_sales_listing", expectedVersion);
    const status = args.listingStatus;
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
    return { result: withId(updated)};
  });
});

export const vehicleSalesListingHandlers = {
  "vehicleSalesListings.listVehicleSalesListings": listVehicleSalesListings,
  "vehicleSalesListings.getVehicleSalesListing": getVehicleSalesListing,
  "vehicleSalesListings.upsertVehicleSalesListing": upsertVehicleSalesListing,
  "vehicleSalesListings.deleteVehicleSalesListing": deleteVehicleSalesListing,
  "vehicleSalesListings.updateVehicleSalesListingStatus": updateVehicleSalesListingStatus,
} satisfies RpcTable<RpcHandler>;
