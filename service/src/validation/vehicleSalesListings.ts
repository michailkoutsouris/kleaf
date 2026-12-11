// Argument schemas for service/src/routes/vehicleSalesListings.ts — derived
// from every `args.*` read in the handlers. Types/bounds only; the handler
// keeps its own errors (vehicle/customer lookup, dealer-stock guard, sold
// state transitions) and status-value semantics.
import {
  idArg,
  mutationBase,
  money,
  dateString,
  optionalIdArg,
  taxGroupId,
  z,
} from "./common";
import { ACQUISITION_SOURCES, LISTING_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { LISTING_MAX } from "../../../src/shared/field-limits";

const upsertVehicleSalesListing = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    vehicleId: idArg,
    acquisitionCost: money.optional().nullable(),
    acquisitionDate: dateString.optional().nullable(),
    acquisitionSource: z.enum(ACQUISITION_SOURCES.values).optional().nullable(),
    askingPrice: money.optional().nullable(),
    taxGroupId,
    minimumPrice: money.optional().nullable(),
    listingStatus: z.enum(LISTING_STATUSES.values).optional().nullable(),
    description: z.string().max(LISTING_MAX.description).optional().nullable(),
    featurePoints: z.array(z.string().max(LISTING_MAX.featurePoint)).max(1000).optional().nullable(),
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
  "vehicleSalesListings.deleteVehicleSalesListing": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "vehicleSalesListings.updateVehicleSalesListingStatus": z
    .object({ ...mutationBase, id: idArg, listingStatus: z.enum(LISTING_STATUSES.values) })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
