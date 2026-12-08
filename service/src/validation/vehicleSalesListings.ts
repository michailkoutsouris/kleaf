// Argument schemas for service/src/routes/vehicleSalesListings.ts — derived
// from every `args.*` read in the handlers. Types/bounds only; the handler
// keeps its own errors (vehicle/customer lookup, dealer-stock guard, sold
// state transitions) and status-value semantics.
import {
  idArg,
  longText,
  mutationBase,
  money,
  dateString,
  optionalIdArg,
  shortText,
  taxGroupId,
  z,
} from "./common";
import { LISTING_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const upsertVehicleSalesListing = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    vehicleId: idArg,
    acquisitionCost: money.optional().nullable(),
    acquisitionDate: dateString.optional().nullable(),
    acquisitionSource: shortText.optional().nullable(),
    askingPrice: money.optional().nullable(),
    taxGroupId,
    minimumPrice: money.optional().nullable(),
    listingStatus: z.enum(LISTING_STATUSES.values).optional().nullable(),
    description: longText.optional().nullable(),
    featurePoints: z.array(shortText).max(1000).optional().nullable(),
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
  "vehicleSalesListings.markVehicleSalesListingSold": z
    .object({
      ...mutationBase,
      id: idArg,
      soldToCustomerId: idArg,
      soldPrice: money.optional().nullable(),
      taxGroupId,
      soldAt: dateString.min(1),
      paymentMethod: z.string().min(1).max(100),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
