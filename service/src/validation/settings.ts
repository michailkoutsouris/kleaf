// Types and bounds only; the handler keeps its own "must be a positive number"
// check and currency normalization.
import { DOCUMENT_KINDS, DOCUMENT_PREFIX_MAX } from "../../../src/shared/business-documents";
import { PAYMENT_ACCOUNT_MAX } from "../../../src/shared/field-limits";
import { countrySettingsSchema, taxCodeSettings, taxGroupSettings } from "../../../src/shared/country-presets";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { isTimeZone } from "../../../src/shared/business-dates";
import { ANCHOR_MODES, BACK_TO_BACK_MODES, DURATION_MODES, MONTH_DAY_RE, SCHEDULE_LIMITS } from "../../../src/shared/schedule";
import { amount, calendarDate, clockTime, money, mutationBase, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";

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
    })
    .passthrough(),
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
        label: z.string().max(200).optional().nullable(),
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
          z.string().max(1),
          z.object({
            open: z.boolean().optional(),
            from: z.string().max(5).optional(),
            to: z.string().max(5).optional(),
          }).passthrough(),
        )
        .optional()
        .nullable(),
    })
    .passthrough(),
  "settings.updateProcurementSettings": z
    .object({
      ...mutationBase,
      poApprovalThreshold: amount.nullable().optional(),
    })
    .passthrough(),
  "settings.updateTimeZone": z
    .object({
      ...mutationBase,
      timeZone: z.string().max(100).refine(isTimeZone, "Unknown time zone"),
    })
    .passthrough(),
  // Any of the settings the country preset seeded; each one given replaces it.
  "settings.updateCountrySettings": z
    .object({ ...mutationBase, ...countrySettingsSchema.omit({ country: true }).partial().shape })
    .passthrough(),
  // One kind's document series: its prefix (letters, digits and - / . _; empty for none) and yearly restart.
  "settings.saveDocumentSeries": z
    .object({
      ...mutationBase,
      kind: z.enum(DOCUMENT_KINDS),
      prefix: z.string().trim().max(DOCUMENT_PREFIX_MAX).regex(/^[\p{L}\p{N}/._-]*$/u, "Use letters, digits and - / . _ only"),
      yearlyReset: z.boolean(),
    })
    .passthrough(),
  // One tax code or group, added or replacing the one with its id.
  "settings.saveTaxCode": z.object({ ...mutationBase, ...taxCodeSettings.shape }).passthrough(),
  "settings.saveTaxGroup": z.object({ ...mutationBase, ...taxGroupSettings.shape, isDefault: z.boolean().optional() }).passthrough(),
  "settings.updatePaymentSettings": z
    .object({
      ...mutationBase,
      iban: z.string().max(PAYMENT_ACCOUNT_MAX.iban).optional().nullable(),
      beneficiary: z.string().max(PAYMENT_ACCOUNT_MAX.beneficiary).optional().nullable(),
      bic: z.string().max(PAYMENT_ACCOUNT_MAX.bic).optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
