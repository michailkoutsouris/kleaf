// Types and bounds only; the handler keeps its own "must be a positive number"
// check and currency normalization.
import { DOCUMENT_KINDS, DOCUMENT_PREFIX_MAX, type BusinessDocumentKind } from "../../../src/shared/business-documents";
import { PAYMENT_ACCOUNT_MAX, TAX_WORDING_MAX } from "../../../src/shared/field-limits";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { isTimeZone } from "../../../src/shared/business-dates";
import { ANCHOR_MODES, BACK_TO_BACK_MODES, DURATION_MODES, MONTH_DAY_RE, SCHEDULE_LIMITS } from "../../../src/shared/schedule";
import { amount, calendarDate, clockTime, money, mutationBase, noArgs, percent, z } from "./common";
import type { RpcTable } from "../routes/types";

// The settings a country preset seeds (data/country-presets.json), in its shapes.
/** Text in each language, each at most `max` long. */
const wordingOf = (max: number) => z.record(z.string().max(16), z.string().max(max));
const wording = wordingOf(2_000);
const taxCodeId = z.string().min(1).max(64);
const compiles = (pattern: string) => {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
};
const documentKind = z.string().min(1).max(200);
const taxCode = {
  id: taxCodeId,
  label: wordingOf(TAX_WORDING_MAX.name),
  rate: percent,
  kind: z.enum(["standard", "reduced", "zero", "exempt", "reverse-charge"]),
  note: wordingOf(TAX_WORDING_MAX.note),
  applyOnTop: z.boolean(),
};
const taxGroup = { id: taxCodeId, label: wordingOf(TAX_WORDING_MAX.name), codes: z.array(taxCodeId).max(20) };
const countrySettings = {
  pricesIncludeTax: z.boolean(),
  taxCodes: z.array(z.object(taxCode)).max(200),
  taxGroups: z.array(z.object(taxGroup)).max(200),
  defaultTaxGroup: taxCodeId,
  taxId: z
    .object({
      label: wording,
      prefix: z.string().max(8),
      format: z.string().max(500).refine(compiles, "must be a regular expression"),
      checksum: z
        .object({
          algorithm: z.literal("weighted-mod"),
          weights: z.array(z.number().int()).min(1).max(30),
          modulus: z.number().int().min(2),
        })
        .nullable(),
    })
    .nullable(),
  documentValidity: z
    .object({
      requiresCertifiedChannel: z.boolean().nullable(),
      notice: z.object({ text: wording, canTurnOff: z.boolean(), on: z.boolean() }).nullable(),
    })
    // Documents carry the notice unless self-issued ones are valid, so it needs wording.
    .refine((v) => v.requiresCertifiedChannel === false || v.notice !== null, { message: "needs notice wording", path: ["notice"] }),
  documentTitles: z.record(
    z.string().max(16),
    z.object(Object.fromEntries(DOCUMENT_KINDS.map((kind) => [kind, documentKind])) as Record<BusinessDocumentKind, typeof documentKind>),
  ),
  vehicleCheckInLog: z.object({ autoEntries: z.boolean() }),
  touristTax: z.object({ label: wording }),
  businessRegistry: z.object({ number: z.object({ label: wording }), office: z.object({ label: wording }) }).nullable(),
};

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
    .object({ ...mutationBase, ...z.object(countrySettings).partial().shape })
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
  "settings.saveTaxCode": z.object({ ...mutationBase, ...taxCode }).passthrough(),
  "settings.saveTaxGroup": z.object({ ...mutationBase, ...taxGroup, isDefault: z.boolean().optional() }).passthrough(),
  "settings.updatePaymentSettings": z
    .object({
      ...mutationBase,
      iban: z.string().max(PAYMENT_ACCOUNT_MAX.iban).optional().nullable(),
      beneficiary: z.string().max(PAYMENT_ACCOUNT_MAX.beneficiary).optional().nullable(),
      bic: z.string().max(PAYMENT_ACCOUNT_MAX.bic).optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
