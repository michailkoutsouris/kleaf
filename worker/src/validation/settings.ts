// Argument schemas for worker/src/routes/settings.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// "must be a positive number" check and currency normalization.
import { normalizeCurrencyCode } from "../lib/normalize";
import { isTimeZone } from "../lib/zonedDateTime";
import { idArg, money, mutationBase, noArgs, z } from "./common";

// The settings a country preset seeds (data/country-presets.json), in its shapes.
const wording = z.record(z.string().max(16), z.string().max(2_000));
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
const countrySettings = {
  pricesIncludeTax: z.boolean(),
  taxCodes: z
    .array(
      z.object({
        id: taxCodeId,
        label: wording,
        rate: z.number().min(0).max(100),
        kind: z.enum(["standard", "reduced", "zero", "exempt", "reverse-charge"]),
        note: wording,
        applyOnTop: z.boolean(),
      }),
    )
    .max(200),
  taxGroups: z.array(z.object({ id: taxCodeId, label: wording, codes: z.array(taxCodeId).max(20) })).max(200),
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
  documentValidity: z.object({
    requiresCertifiedChannel: z.boolean().nullable(),
    notice: z.object({ text: wording, canTurnOff: z.boolean(), on: z.boolean() }).nullable(),
  }),
  documentTitles: z.record(
    z.string().max(16),
    z.object({ invoice: documentKind, receipt: documentKind, creditNote: documentKind, deliveryNote: documentKind, quote: documentKind }),
  ),
};

export const settingsSchemas: Record<string, z.ZodTypeAny> = {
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
  // Payment identifiers for the IRIS/SEPA document QR. Empty iban clears.
  "settings.updateBookingSettings": z
    .object({
      ...mutationBase,
      enabled: z.boolean().optional(),
      slotMinutes: z.number().int().min(5).max(240).optional().nullable(),
      capacity: z.number().int().min(1).max(20).optional().nullable(),
      leadHours: z.number().min(0).max(168).optional().nullable(),
      cancelNoticeHours: z.number().min(0).max(720).optional().nullable(),
      horizonDays: z.number().int().min(1).max(90).optional().nullable(),
      locationId: z.string().max(32).optional().nullable(),
      customerSelfManage: z.boolean().optional().nullable(),
      backToBack: z.enum(["off", "on", "only"]).optional().nullable(),
      bufferMinutes: z.number().int().min(0).max(120).optional().nullable(),
      durationMode: z.enum(["exact", "round"]).optional().nullable(),
      anchorMode: z.enum(["clock", "open"]).optional().nullable(),
      layout: z.enum(["standard", "compact"]).optional().nullable(),
      template: z.enum(["classic", "minimal", "bold"]).optional().nullable(),
      radius: z.enum(["sharp", "small", "large", "round"]).optional().nullable(),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
      languages: z.array(z.enum(["el", "en"])).min(1).max(2).optional().nullable(),
      defaultLanguage: z.enum(["el", "en"]).optional().nullable(),
      timezone: z.string().min(1).max(100).optional().nullable(),
      homeUrl: z.string().max(200).optional().nullable(),
      staffClosures: z.array(z.object({
        id: z.string().min(1).max(100),
        staffIds: z.array(idArg).min(1).max(100),
        dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        allDay: z.boolean(),
        start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        recurrence: z.enum(["none", "weekly", "monthly"]),
        weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
        label: z.string().max(200).optional().nullable(),
      })).max(500).optional().nullable(),
      closures: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(500).optional().nullable(),
      recurringClosures: z.array(z.object({
        monthDay: z.string().regex(/^\d{2}-\d{2}$/),
        label: z.string().max(200).optional().nullable(),
      })).max(100).optional().nullable(),
      specialHours: z.record(
        z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        z.object({
          open: z.boolean(),
          from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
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
      poApprovalThreshold: z.union([z.number().min(0).max(999_999_999), z.null()]).optional(),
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
  "settings.updatePaymentSettings": z
    .object({
      ...mutationBase,
      iban: z.string().max(40).optional().nullable(),
      beneficiary: z.string().max(70).optional().nullable(),
      bic: z.string().max(11).optional().nullable(),
    })
    .passthrough(),
};
