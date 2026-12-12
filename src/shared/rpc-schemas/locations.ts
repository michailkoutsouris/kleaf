// Argument schemas for service/src/routes/locations.ts. The handler keeps one
// default per business file; the fields that pass it takes as given.
import { deleteArgs, emailArg, idArg, mutationBase, noArgs, notesText, optionalIdArg, phoneArg, z } from "./common";
import { LOCATION_TYPES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { ADDRESS_MAX, COUNTRY_MAX, LOCATION_MAX } from "../field-limits";

const upsertLocation = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().trim().min(1, "Name is required").max(LOCATION_MAX.name),
    code: z.string().trim().max(LOCATION_MAX.code).optional().nullable(),
    type: z.enum(LOCATION_TYPES.values).optional(),
    address: z.string().max(ADDRESS_MAX.address).optional().nullable(),
    city: z.string().max(ADDRESS_MAX.city).optional().nullable(),
    postalCode: z.string().max(ADDRESS_MAX.postalCode).optional().nullable(),
    region: z.string().max(ADDRESS_MAX.region).optional().nullable(),
    country: z.string().max(COUNTRY_MAX).optional().nullable(),
    phone: phoneArg,
    email: emailArg,
    notes: notesText.optional().nullable(),
    // true makes this the default location; the default is never unset directly.
    isDefault: z.boolean().optional(),
  })
  .passthrough();

export const locationsSchemas = {
  "locations.listLocations": noArgs,
  "locations.getLocation": z.object({ id: idArg }).passthrough(),
  "locations.upsertLocation": upsertLocation,
  "locations.deleteLocation": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
