// Argument schemas for worker/src/routes/catalog.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// template lookup/inactive errors, NACE item-type inference, duplicate-template
// guard, and manual-template dedup.
import {
  idArg,
  mediumText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  shortText,
  z,
} from "./common";

const manualTemplate = z
  .object({
    // The handler hard-requires all three (400 otherwise).
    categoryCode: z.string().min(1).max(64),
    categoryLabel: z.string().min(1).max(500),
    templateName: z.string().min(1).max(500),
    itemType: z.string().max(50).optional().nullable(),
    vatRate: money.optional().nullable(),
    unitLabel: shortText.optional().nullable(),
    description: mediumText.optional().nullable(),
  })
  .passthrough();

const upsertCatalogItem = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    customName: z.string().min(1).max(500),
    templateId: optionalIdArg,
    manualTemplate: manualTemplate.optional().nullable(),
    defaultPrice: money.optional().nullable(),
    vatRate: money.optional().nullable(),
    unitLabel: shortText.optional().nullable(),
    isActive: z.boolean().optional().nullable(),
    isPotentialSale: z.boolean().optional().nullable(),
    appointmentDurationMinutes: z.number().int().min(5).max(1440).optional().nullable(),
    bookableOnline: z.boolean().optional().nullable(),
    isMadeInHouse: z.boolean().optional().nullable(),
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

export const catalogSchemas: Record<string, z.ZodTypeAny> = {
  "catalog.listTemplates": z
    .object({
      query: shortText.optional().nullable(),
      sector: shortText.optional().nullable(),
      type: z.string().max(50).optional().nullable(),
      // Handler clamps to [1, 2000] (wider than the shared listLimit).
      limit: z.number().finite().min(1).max(2000).optional().nullable(),
    })
    .passthrough(),
  "catalog.listCatalogItems": noArgs,
  "catalog.getCatalogItem": z.object({ id: optionalIdArg }).passthrough(),
  "catalog.upsertCatalogItem": upsertCatalogItem,
  "catalog.deleteCatalogItem": z
    .object({
      ...mutationBase,
      id: idArg,
      cascade: z.boolean().optional().nullable(),
    })
    .passthrough(),
};
