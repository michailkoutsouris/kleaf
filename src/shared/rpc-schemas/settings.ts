// Types and bounds only; the handler keeps its own "must be a positive number"
// check and currency normalization.
import { DOCUMENT_KINDS, DOCUMENT_PREFIX_MAX } from "../business-documents";
import { PAYMENT_ACCOUNT_MAX } from "../field-limits";
import { countrySettingsSchema, isDocumentFormat, taxCodeSettings, taxGroupSettings } from "../country-presets";
import { normalizeCurrencyCode } from "../currency";
import { isTimeZone } from "../business-dates";
import { ANCHOR_MODES, BACK_TO_BACK_MODES, DURATION_MODES, MONTH_DAY_RE, SCHEDULE_LIMITS } from "../schedule";
import { amount, calendarDate, clockTime, money, mutationBase, noArgs, z, keyText, referenceText } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { ibanField } from "../iban";

export const settingsSchemas = {
  "settings.getSettings": noArgs,
  "settings.updateSettings": z
    .object({
      ...mutationBase,
      baseRegisterAmount: money,
      // The business currency; left out (or null) keeps the current one.
      currency: z
        .string()
        .refine((code) => normalizeCurrencyCode(code) !== null, "must be an ISO 4217 currency code")
        .optional()
        .nullable(),
    }),
  // The internal schedule's rules (settings.data.schedule).
  "settings.updateScheduleSettings": z
    .object({
      ...mutationBase,
      slotMinutes: z.number().int().min(SCHEDULE_LIMITS.slotMinutes.min).max(SCHEDULE_LIMITS.slotMinutes.max).optional().nullable(),
      backToBack: z.enum(BACK_TO_BACK_MODES.values).optional().nullable(),
      bufferMinutes: z.number().int().min(SCHEDULE_LIMITS.bufferMinutes.min).max(SCHEDULE_LIMITS.bufferMinutes.max).optional().nullable(),
      durationMode: z.enum(DURATION_MODES.values).optional().nullable(),
      anchorMode: z.enum(ANCHOR_MODES.values).optional().nullable(),
      closures: z.array(calendarDate).max(500).optional().nullable(),
      recurringClosures: z.array(z.object({
        monthDay: z.string().regex(MONTH_DAY_RE),
        label: referenceText.optional().nullable(),
      })).max(100).optional().nullable(),
      specialHours: z.record(
        calendarDate,
        z.object({
          open: z.boolean(),
          from: clockTime,
          to: clockTime,
        }),
      ).optional().nullable(),
      hours: z
        .record(
          keyText,
          z.object({
            open: z.boolean().optional(),
            from: keyText.optional(),
            to: keyText.optional(),
          }),
        )
        .optional()
        .nullable(),
    }),
  "settings.updateProcurementSettings": z
    .object({
      ...mutationBase,
      poApprovalThreshold: amount.nullable().optional(),
    }),
  "settings.updateTimeZone": z
    .object({
      ...mutationBase,
      timeZone: keyText.refine(isTimeZone, "Unknown time zone"),
    }),
  "settings.updateDocumentFormat": z
    .object({
      ...mutationBase,
      documentFormat: keyText.refine(isDocumentFormat, "Unknown date and number format"),
    }),
  // Any of the settings the country preset seeded; each one given replaces it.
  "settings.updateCountrySettings": z
    .object({ ...mutationBase, ...countrySettingsSchema.omit({ country: true }).partial().shape }),
  // One kind's document series: its prefix (letters, digits and - / . _; empty for none) and yearly restart.
  "settings.saveDocumentSeries": z
    .object({
      ...mutationBase,
      kind: z.enum(DOCUMENT_KINDS),
      prefix: z.string().trim().max(DOCUMENT_PREFIX_MAX).regex(/^[\p{L}\p{N}/._-]*$/u, "Use letters, digits and - / . _ only"),
      yearlyReset: z.boolean(),
    }),
  // One tax code or group, replacing the one with its id; without an id, a new one the service names.
  "settings.saveTaxCode": z.object({ ...mutationBase, ...taxCodeSettings.shape, id: taxCodeSettings.shape.id.optional() }),
  "settings.saveTaxGroup": z.object({
    ...mutationBase,
    ...taxGroupSettings.shape,
    id: taxGroupSettings.shape.id.optional(),
    isDefault: z.boolean().optional(),
  }),
  "settings.updatePaymentSettings": z
    .object({
      ...mutationBase,
      iban: ibanField.optional().nullable(),
      beneficiary: z.string().max(PAYMENT_ACCOUNT_MAX.beneficiary).optional().nullable(),
      bic: z.string().max(PAYMENT_ACCOUNT_MAX.bic).optional().nullable(),
    }),
} satisfies RpcTable<z.ZodTypeAny>;
