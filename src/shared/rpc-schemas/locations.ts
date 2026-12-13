// Argument schemas for service/src/routes/locations.ts. The handler keeps one
// default per business file; the fields that pass it takes as given.
import { addressArgs, deleteArgs, emailArg, idArg, mutationBase, noArgs, notesText, optionalIdArg, phoneArg, z } from "./common";
import { LOCATION_TYPES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { COUNTRY_MAX, LOCATION_MAX } from "../field-limits";

const upsertLocation = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().trim().min(1, "Name is required").max(LOCATION_MAX.name),
    code: z.string().trim().max(LOCATION_MAX.code).optional().nullable(),
    type: z.enum(LOCATION_TYPES.values).optional(),
    ...addressArgs,
    country: z.string().max(COUNTRY_MAX).optional().nullable(),
    phone: phoneArg,
    email: emailArg,
    notes: notesText.optional().nullable(),
    // true makes this the default location; the default is never unset directly.
    isDefault: z.boolean().optional(),
  });

export const locationsSchemas = {
  "locations.listLocations": noArgs,
  "locations.getLocation": z.object({ id: idArg }),
  "locations.upsertLocation": upsertLocation,
  "locations.deleteLocation": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
