import { calendarDate, mediumText, mutationBase, optionalIdArg, z } from "./common";
import type { RpcTable } from "../routes/types";
import { SERIAL_STATUSES } from "../../../src/shared/vocabularies";
import { TRACKING_CODE_MAX, WARRANTY_MONTHS_MAX } from "../../../src/shared/field-limits";

export const trackingSchemas = {
  "tracking.listSerials": z
    .object({ itemId: optionalIdArg, status: z.enum(SERIAL_STATUSES.values).optional().nullable() })
    .passthrough(),
  "tracking.listLots": z
    .object({ itemId: optionalIdArg, includeEmpty: z.boolean().optional() })
    .passthrough(),
  "tracking.lookupSerial": z
    .object({ serialNumber: z.string().min(1).max(TRACKING_CODE_MAX) })
    .passthrough(),
  "tracking.updateSerial": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      warrantyMonths: z.number().int().min(0).max(WARRANTY_MONTHS_MAX).optional().nullable(),
      warrantyUntil: calendarDate.optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
