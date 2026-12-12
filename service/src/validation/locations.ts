// Argument schemas for service/src/routes/locations.ts. The handler keeps one
// default per business file; the fields that pass it takes as given.
import {
  idArg,
  notesText,
  mutationBase,
  noArgs,
  optionalIdArg,
  z,
} from "./common";
import { LOCATION_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { ADDRESS_MAX, CONTACT_MAX, COUNTRY_MAX, LOCATION_MAX } from "../../../src/shared/field-limits";

const upsertLocation = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().max(LOCATION_MAX.name).trim().min(1, "Location name is required"),
    code: z.string().max(LOCATION_MAX.code).optional().nullable(),
    type: z.enum(LOCATION_TYPES.values).optional(),
    address: z.string().max(ADDRESS_MAX.address).optional().nullable(),
    city: z.string().max(ADDRESS_MAX.city).optional().nullable(),
    postalCode: z.string().max(ADDRESS_MAX.postalCode).optional().nullable(),
    region: z.string().max(ADDRESS_MAX.region).optional().nullable(),
    country: z.string().max(COUNTRY_MAX).optional().nullable(),
    phone: z.string().max(LOCATION_MAX.phone).optional().nullable(),
    email: z.string().max(CONTACT_MAX.email).optional().nullable(),
    notes: notesText.optional().nullable(),
    // true makes this the default location; the default is never unset directly.
    isDefault: z.boolean().optional(),
  })
  .passthrough();

export const locationsSchemas = {
  "locations.listLocations": noArgs,
  "locations.getLocation": z.object({ id: idArg }).passthrough(),
  "locations.upsertLocation": upsertLocation,
  "locations.deleteLocation": z
    .object({ ...mutationBase, id: idArg, cascade: z.boolean().optional() })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
