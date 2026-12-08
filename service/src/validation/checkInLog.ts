// Argument schemas for service/src/routes/checkInLog.ts.
import { idArg, mediumText, mutationBase, optionalIdArg, z } from "./common";
import { CHECK_IN_ENTRY_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

export const checkInLogSchemas = {
  "checkInLog.listEntries": z
    .object({ limit: z.number().int().min(1).max(1000).optional().nullable() })
    .passthrough(),
  "checkInLog.addEntry": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      vehiclePlate: z.string().min(1).max(20),
      entryType: z.enum(CHECK_IN_ENTRY_TYPES.values),
      checkedInAt: z.number().int().positive().optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "checkInLog.closeEntry": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "checkInLog.deleteEntry": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
