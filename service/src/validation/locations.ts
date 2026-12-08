// Argument schemas for service/src/routes/locations.ts. The handler enforces
// name-required, type whitelist, and one default per business file; these
// bound the shapes.
import {
  idArg,
  mediumText,
  mutationBase,
  noArgs,
  optionalIdArg,
  shortText,
  z,
} from "./common";
import type { RpcTable } from "../routes/types";

const upsertLocation = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: shortText.min(1),
    code: shortText.optional().nullable(),
    type: z
      .enum(["warehouse", "store", "office", "garage", "site", "other"])
      .optional(),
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
