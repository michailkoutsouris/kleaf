// Argument schemas for service/src/routes/businessProfile.ts. Every issuer
// field is optional: a business file is fully usable with an empty profile.
import { mutationBase, noArgs, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { BUSINESS_PROFILE_MAX } from "../field-limits";
import { ISSUER_FIELDS } from "../business-documents";

const issuerFields = Object.fromEntries(
  ISSUER_FIELDS.map((field) => [field, z.string().trim().max(BUSINESS_PROFILE_MAX[field]).optional().nullable()]),
) as Record<(typeof ISSUER_FIELDS)[number], z.ZodNullable<z.ZodOptional<z.ZodString>>>;

export const businessProfileSchemas = {
  "businessProfile.getBusinessProfile": noArgs,
  "businessProfile.saveBusinessProfile": z.object({ ...mutationBase, ...issuerFields }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
