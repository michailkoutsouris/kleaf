// Argument schemas for service/src/routes/checkInLog.ts.
import { idArg, mediumText, mutationBase, optionalIdArg, z } from "./common";

export const checkInLogSchemas: Record<string, z.ZodTypeAny> = {
  "checkInLog.listEntries": z
    .object({ limit: z.number().int().min(1).max(1000).optional().nullable() })
    .passthrough(),
  "checkInLog.addEntry": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      vehiclePlate: z.string().min(1).max(20),
      entryType: z.enum(["service", "rental", "wash", "parking", "other"]),
      checkedInAt: z.number().int().positive().optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "checkInLog.closeEntry": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "checkInLog.deleteEntry": z.object({ ...mutationBase, id: idArg }).passthrough(),
};
