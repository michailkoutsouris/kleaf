// Argument schemas for service/src/routes/businessProfile.ts. Every issuer
// field is optional: a business file is fully usable with an empty profile.
import { mutationBase, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";
import { BUSINESS_PROFILE_MAX } from "../../../src/shared/field-limits";
import { ISSUER_FIELDS } from "../../../src/shared/business-documents";

const issuerFields = Object.fromEntries(
  ISSUER_FIELDS.map((field) => [field, z.string().max(BUSINESS_PROFILE_MAX[field]).optional().nullable()]),
) as Record<(typeof ISSUER_FIELDS)[number], z.ZodNullable<z.ZodOptional<z.ZodString>>>;

export const businessProfileSchemas = {
  "businessProfile.getBusinessProfile": noArgs,
  "businessProfile.saveBusinessProfile": z.object({ ...mutationBase, ...issuerFields }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
