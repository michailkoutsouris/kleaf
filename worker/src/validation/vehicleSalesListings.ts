// Argument schemas for worker/src/routes/vehicleSalesListings.ts — derived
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
  z,
} from "./common";

const upsertVehicleSalesListing = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    vehicleId: idArg,
    acquisitionCost: money.optional().nullable(),
    acquisitionDate: dateString.optional().nullable(),
    acquisitionSource: shortText.optional().nullable(),
    askingPrice: money.optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // a tax group from settings; none follows the defaults
    minimumPrice: money.optional().nullable(),
    listingStatus: z.string().max(50).optional().nullable(),
    description: longText.optional().nullable(),
    featurePoints: z.array(shortText).max(1000).optional().nullable(),
  })
  .passthrough();

export const vehicleSalesListingsSchemas: Record<string, z.ZodTypeAny> = {
  "vehicleSalesListings.listVehicleSalesListings": z
    .object({ listingStatus: z.string().max(50).optional().nullable() })
    .passthrough(),
  "vehicleSalesListings.getVehicleSalesListing": z
    .object({ id: optionalIdArg })
    .passthrough(),
  "vehicleSalesListings.upsertVehicleSalesListing": upsertVehicleSalesListing,
  "vehicleSalesListings.deleteVehicleSalesListing": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "vehicleSalesListings.updateVehicleSalesListingStatus": z
    .object({ ...mutationBase, id: idArg, listingStatus: z.string().min(1).max(50) })
    .passthrough(),
  "vehicleSalesListings.markVehicleSalesListingSold": z
    .object({
      ...mutationBase,
      id: idArg,
      soldToCustomerId: idArg,
      soldPrice: money.optional().nullable(),
      taxGroupId: z.string().max(64).optional().nullable(), // a tax group from settings; none follows the defaults
      soldAt: dateString.min(1),
      paymentMethod: z.string().min(1).max(100),
    })
    .passthrough(),
};
