// Argument schemas for service/src/routes/locations.ts. The handler keeps one
// default per business file; the fields that pass it takes as given.
import {
  idArg,
  mediumText,
  mutationBase,
  noArgs,
  optionalIdArg,
  shortText,
  z,
} from "./common";
import { LOCATION_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const upsertLocation = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: shortText.trim().min(1, "Location name is required"),
    code: shortText.optional().nullable(),
    type: z.enum(LOCATION_TYPES.values).optional(),
    address: shortText.optional().nullable(),
    city: shortText.optional().nullable(),
    postalCode: shortText.optional().nullable(),
    region: shortText.optional().nullable(),
    country: shortText.optional().nullable(),
    phone: shortText.optional().nullable(),
    email: shortText.optional().nullable(),
    notes: mediumText.optional().nullable(),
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
