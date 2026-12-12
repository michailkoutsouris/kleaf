// Types and bounds only; the handler keeps its own errors (vehicle/customer
// lookup, dealer-stock guard, sold state transitions) and status-value
// semantics.
import { calendarDate, deleteArgs, idArg, mutationBase, optionalIdArg, taxGroupId, z } from "./common";
import { MONEY_MAX } from "../currency";
import { ACQUISITION_SOURCES, LISTING_STATUSES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { LISTING_MAX } from "../field-limits";

const price = z.number().min(0, "Price cannot be negative").max(MONEY_MAX, "Price is too large");

const upsertVehicleSalesListing = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    vehicleId: z.string().min(1, "Vehicle is required").max(64),
    acquisitionCost: z.number().min(0, "Cost cannot be negative").max(MONEY_MAX, "Cost is too large").optional().nullable(),
    acquisitionDate: calendarDate.optional().nullable(),
    acquisitionSource: z.enum(ACQUISITION_SOURCES.values).optional().nullable(),
    askingPrice: price.optional().nullable(),
    taxGroupId,
    minimumPrice: price.optional().nullable(),
    listingStatus: z.enum(LISTING_STATUSES.values).optional().nullable(),
    description: z.string().trim().max(LISTING_MAX.description).optional().nullable(),
    featurePoints: z.array(z.string().trim().min(1).max(LISTING_MAX.featurePoint)).max(50).optional().nullable(),
  })
  .passthrough();

export const vehicleSalesListingsSchemas = {
  "vehicleSalesListings.listVehicleSalesListings": z
    .object({ listingStatus: z.enum(LISTING_STATUSES.values).optional().nullable() })
    .passthrough(),
  "vehicleSalesListings.getVehicleSalesListing": z
    .object({ id: optionalIdArg })
    .passthrough(),
  "vehicleSalesListings.upsertVehicleSalesListing": upsertVehicleSalesListing,
  "vehicleSalesListings.deleteVehicleSalesListing": deleteArgs,
  "vehicleSalesListings.updateVehicleSalesListingStatus": z
    .object({ ...mutationBase, id: idArg, listingStatus: z.enum(LISTING_STATUSES.values) })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
