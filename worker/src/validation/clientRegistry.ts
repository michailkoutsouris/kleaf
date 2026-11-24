// Argument schemas for worker/src/routes/clientRegistry.ts.
import {
  idArg,
  mediumText,
  mutationBase,
  optionalIdArg,
  z,
} from "./common";

export const clientRegistrySchemas: Record<string, z.ZodTypeAny> = {
  "clientRegistry.listEntries": z
    .object({ limit: z.number().int().min(1).max(1000).optional().nullable() })
    .passthrough(),
  "clientRegistry.registerEntry": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      vehiclePlate: z.string().min(1).max(20),
      entryType: z.enum(["service", "rental", "wash", "parking", "other"]),
      enteredAt: z.number().int().positive().optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "clientRegistry.recordExit": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "clientRegistry.deleteEntry": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "clientRegistry.submitEntry": z
    .object({
      ...mutationBase,
      id: idArg,
      issuerVatNumber: z.string().max(20).optional().nullable(),
    })
    .passthrough(),
};
