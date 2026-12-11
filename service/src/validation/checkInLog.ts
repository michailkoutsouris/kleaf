// Argument schemas for service/src/routes/checkInLog.ts.
import { idArg, mediumText, mutationBase, optionalIdArg, pageSize, z } from "./common";
import { CHECK_IN_ENTRY_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

export const checkInLogSchemas = {
  "checkInLog.listEntries": z
    .object({ limit: pageSize(1000) })
    .passthrough(),
  "checkInLog.addEntry": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      vehiclePlate: z.string().trim().min(1, "Vehicle plate is required").max(20),
      entryType: z.enum(CHECK_IN_ENTRY_TYPES.values),
      checkedInAt: z.number().int().positive().optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "checkInLog.closeEntry": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "checkInLog.deleteEntry": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
