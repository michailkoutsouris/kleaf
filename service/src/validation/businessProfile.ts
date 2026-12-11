// Argument schemas for service/src/routes/businessProfile.ts. Every issuer
// field is optional: a business file is fully usable with an empty profile.
import { mediumText, mutationBase, noArgs, shortText, z } from "./common";
import type { RpcTable } from "../routes/types";

const issuerField = shortText.optional().nullable();

export const businessProfileSchemas = {
  "businessProfile.getBusinessProfile": noArgs,
  "businessProfile.saveBusinessProfile": z
    .object({
      ...mutationBase,
      companyName: issuerField,
      taxId: issuerField,
      taxOffice: issuerField,
      gemiNumber: issuerField,
      gemiOffice: issuerField,
      businessProfession: mediumText.optional().nullable(),
      street: issuerField,
      streetNumber: issuerField,
      city: issuerField,
      postalCode: issuerField,
      region: issuerField,
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
