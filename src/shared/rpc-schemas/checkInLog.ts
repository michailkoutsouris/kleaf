import { deleteArgs, idArg, mutationBase, notesText, optionalIdArg, pageSize, z } from "./common";
import { CHECK_IN_ENTRY_TYPES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { MOVEMENT_PLATE_MAX, LIST_MAX } from "../field-limits";

export const checkInLogSchemas = {
  "checkInLog.listEntries": z
    .object({ limit: pageSize(LIST_MAX.checkInLog) }),
  "checkInLog.addEntry": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      vehiclePlate: z.string().trim().min(1, "Enter the vehicle's plate.").max(MOVEMENT_PLATE_MAX),
      entryType: z.enum(CHECK_IN_ENTRY_TYPES.values),
      checkedInAt: z.number().int().positive().optional().nullable(),
      notes: notesText.optional().nullable(),
    }),
  "checkInLog.closeEntry": z.object({ ...mutationBase, id: idArg }),
  "checkInLog.deleteEntry": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
