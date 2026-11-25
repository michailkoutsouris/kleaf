// Argument schemas for worker/src/routes/catalog.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// template lookup/inactive errors, duplicate-template guard, and manual-template
// dedup. The item type is the owner's choice; the classification code is optional.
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

const itemType = z.enum(["product", "service", "bundle"]);

const manualTemplate = z
  .object({
    categoryCode: z.string().max(64).optional().nullable(),
    categoryLabel: z.string().max(500).optional().nullable(),
    // The handler hard-requires a name (400 otherwise).
    templateName: z.string().min(1).max(500),
    itemType: itemType.optional().nullable(),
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
    itemType: itemType.optional().nullable(),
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
      type: itemType.optional().nullable(),
      // Handler clamps to [1, 2000] (wider than the shared listLimit).
      limit: z.number().finite().min(1).max(2000).optional().nullable(),
    })
    .passthrough(),
  "catalog.listCatalogItems": noArgs,
  "catalog.getCatalogItem": z.object({ id: optionalIdArg }).passthrough(),
  // An agent grant's catalog search; agent-tools.ts caps its rows per call.
  "catalog.searchCatalog": z
    .object({
      query: z.string().max(200).optional().nullable(),
      limit: z.number().int().min(1).max(500).optional().nullable(),
    })
    .passthrough(),
  "catalog.upsertCatalogItem": upsertCatalogItem,
  "catalog.deleteCatalogItem": z
    .object({
      ...mutationBase,
      id: idArg,
      cascade: z.boolean().optional().nullable(),
    })
    .passthrough(),
};
