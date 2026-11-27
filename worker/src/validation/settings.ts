// Argument schemas for worker/src/routes/settings.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// "must be a positive number" check and currency normalization.
import { DOCUMENT_KINDS } from "../../../src/shared/business-documents";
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
const taxCode = {
  id: taxCodeId,
  label: wording,
  rate: z.number().min(0).max(100),
  kind: z.enum(["standard", "reduced", "zero", "exempt", "reverse-charge"]),
  note: wording,
  applyOnTop: z.boolean(),
};
const taxGroup = { id: taxCodeId, label: wording, codes: z.array(taxCodeId).max(20) };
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
    z.object({ invoice: documentKind, receipt: documentKind, creditNote: documentKind, deliveryNote: documentKind, quote: documentKind }),
  ),
  vehicleCheckInLog: z.object({ autoEntries: z.boolean() }),
  touristTax: z.object({ label: wording }),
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
  // The internal schedule's rules (settings.data.schedule); timeZone is the one business time zone.
  "settings.updateScheduleSettings": z
    .object({
      ...mutationBase,
      slotMinutes: z.number().int().min(5).max(240).optional().nullable(),
      backToBack: z.enum(["off", "on", "only"]).optional().nullable(),
      bufferMinutes: z.number().int().min(0).max(120).optional().nullable(),
      durationMode: z.enum(["exact", "round"]).optional().nullable(),
      anchorMode: z.enum(["clock", "open"]).optional().nullable(),
      timeZone: z.string().max(100).refine(isTimeZone, "Unknown time zone").optional().nullable(),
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
  // One kind's document series: its prefix (letters, digits and - / . _; empty for none) and yearly restart.
  "settings.saveDocumentSeries": z
    .object({
      ...mutationBase,
      kind: z.enum(DOCUMENT_KINDS),
      prefix: z.string().trim().max(16).regex(/^[\p{L}\p{N}/._-]*$/u, "Use letters, digits and - / . _ only"),
      yearlyReset: z.boolean(),
    })
    .passthrough(),
  // One tax code or group, added or replacing the one with its id.
  "settings.saveTaxCode": z.object({ ...mutationBase, ...taxCode }).passthrough(),
  "settings.saveTaxGroup": z.object({ ...mutationBase, ...taxGroup, isDefault: z.boolean().optional() }).passthrough(),
  "settings.updatePaymentSettings": z
    .object({
      ...mutationBase,
      iban: z.string().max(40).optional().nullable(),
      beneficiary: z.string().max(70).optional().nullable(),
      bic: z.string().max(11).optional().nullable(),
    })
    .passthrough(),
};
