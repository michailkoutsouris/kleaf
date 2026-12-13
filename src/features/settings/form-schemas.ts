// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { t } from "@/lib/i18n";
import { argsOf, numberString } from "@/lib/validation";
import { taxCodeSettings, taxGroupSettings } from "@/shared/country-presets";
import { PERCENT } from "@/shared/rounding";

// Business profile (Settings): the issuer details, every one optional.
export const businessProfileSchema = argsOf("businessProfile.saveBusinessProfile").omit({ clientMutationId: true, expectedVersion: true });

// Settings → Tax codes and tax groups: a name in the business language; the rest are picked.
// A tax code or group as the owner types it: its name and note in the language being edited
// (the record keeps one per language), its rate as text.
const taxWordingName = (label: z.ZodRecord<z.ZodString, z.ZodString>) => z.string().trim().min(1, "Name is required").pipe(label.valueSchema);
const taxRate = numberString(
  z.any().transform((value, ctx) => {
    const parsed = taxCodeSettings.shape.rate.safeParse(value);
    if (!parsed.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: t("Rate must be between {{min}} and {{max}}", { min: PERCENT.min, max: PERCENT.max }),
      });
      return z.NEVER;
    }
    return parsed.data;
  }),
);
export const taxCodeSchema = z.object({
  name: taxWordingName(taxCodeSettings.shape.label),
  rate: taxRate,
  note: z.string().trim().pipe(taxCodeSettings.shape.note.valueSchema),
});
export const taxGroupSchema = z.object({ name: taxWordingName(taxGroupSettings.shape.label) });
