// Argument schemas for service/src/routes/tracking.ts (serial/lot registers).
import { dateString, mediumText, mutationBase, optionalIdArg, z } from "./common";
import type { RpcTable } from "../routes/types";

export const trackingSchemas = {
  "tracking.listSerials": z
    .object({ itemId: optionalIdArg, status: z.string().max(32).optional().nullable() })
    .passthrough(),
  "tracking.listLots": z
    .object({ itemId: optionalIdArg, includeEmpty: z.boolean().optional() })
    .passthrough(),
  "tracking.lookupSerial": z
    .object({ serialNumber: z.string().min(1).max(120) })
    .passthrough(),
  "tracking.updateSerial": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      warrantyMonths: z.number().int().min(0).max(240).optional().nullable(),
      warrantyUntil: dateString.optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
