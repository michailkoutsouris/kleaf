// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, numberString } from "@/lib/validation";
import { taxCodeSettings, taxGroupSettings } from "@/shared/country-presets";

// Business profile (Settings): the issuer details, every one optional.
export const businessProfileSchema = argsOf("businessProfile.saveBusinessProfile").omit({ clientMutationId: true, expectedVersion: true });

// Settings → Tax codes and tax groups: a name in the business language; the rest are picked.
// A tax code or group as the owner types it: its name and note in the language being edited
// (the record keeps one per language), its rate as text.
const taxWordingName = (label: z.ZodRecord<z.ZodString, z.ZodString>) => z.string().trim().min(1, "Name is required").pipe(label.valueSchema);
const TAX_RATE_REFUSED = "Rate must be between 0 and 100";
export const taxCodeSchema = z.object({
  name: taxWordingName(taxCodeSettings.shape.label),
  rate: numberString(z.number({ required_error: TAX_RATE_REFUSED, invalid_type_error: TAX_RATE_REFUSED }).pipe(taxCodeSettings.shape.rate)),
  note: z.string().trim().pipe(taxCodeSettings.shape.note.valueSchema),
});
export const taxGroupSchema = z.object({ name: taxWordingName(taxGroupSettings.shape.label) });
