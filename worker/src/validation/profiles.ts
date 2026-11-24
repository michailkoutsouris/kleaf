// Argument schemas for worker/src/routes/profiles.ts — derived from every
// `args.*` read in the handlers. updatePreferences fields are all optional:
// the handler whitelist-validates values itself and silently ignores anything
// outside its theme/language/radius sets.
import { mutationBase, noArgs, z } from "./common";

export const profilesSchemas: Record<string, z.ZodTypeAny> = {
  "profiles.updateOwnAvatar": z
    .object({
      ...mutationBase,
      storageId: z.string().max(200).optional().nullable(),
    })
    .passthrough(),
  "profiles.getPreferences": noArgs,
  "profiles.updatePreferences": z
    .object({
      ...mutationBase,
      theme: z.string().max(50).optional().nullable(),
      language: z.string().max(50).optional().nullable(),
      borderRadius: z.string().max(50).optional().nullable(),
      pinnedOperations: z
        .array(z.string().max(200))
        .max(1_000)
        .optional()
        .nullable(),
    })
    .passthrough(),
  "profiles.getBootstrap": noArgs,
};
