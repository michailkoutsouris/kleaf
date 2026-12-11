// Argument schemas for service/src/routes/catalog.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// template lookup/inactive errors, duplicate-template guard, and manual-template
// dedup. The item type is the owner's choice; the classification code is optional.
import {
  idArg,
  importColumn,
  importSchemas,
  notesText,
  money,
  percent,
  mutationBase,
  noArgs,
  optionalIdArg,
  pageSize,
  shortText,
  taxGroupId,
  z,
} from "./common";
import { APPOINTMENT_MINUTES } from "../../../src/shared/schedule";
import { CATALOG_ITEM_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { CATALOG_ITEM_MAX } from "../../../src/shared/field-limits";

const itemType = z.enum(CATALOG_ITEM_TYPES.values);

/** The most starter templates one search lists: more than the starter catalog holds, so a page can ask for them all. */
export const TEMPLATE_LIST_MAX = 2000;

/** A starter-template search: a type or a sector is one value or several (a page's multi-select filters). */
export const templateSearch = {
  query: shortText.optional().nullable(),
  sector: z.union([shortText, z.array(shortText).max(50)]).optional().nullable(),
  type: z.union([itemType, z.array(itemType).max(10)]).optional().nullable(),
  limit: pageSize(TEMPLATE_LIST_MAX),
};

const manualTemplate = z
  .object({
    categoryCode: z.string().max(CATALOG_ITEM_MAX.categoryCode).optional().nullable(),
    categoryLabel: z.string().max(CATALOG_ITEM_MAX.categoryLabel).optional().nullable(),
    // The handler hard-requires a name (400 otherwise).
    templateName: z.string().min(1).max(CATALOG_ITEM_MAX.templateName),
    itemType: itemType.optional().nullable(),
    vatRate: percent.optional().nullable(),
    unitLabel: z.string().max(CATALOG_ITEM_MAX.unitLabel).optional().nullable(),
    description: z.string().max(CATALOG_ITEM_MAX.templateDescription).optional().nullable(),
  })
  .passthrough();

const upsertCatalogItem = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    customName: z.string().trim().min(1, "Name is required").max(CATALOG_ITEM_MAX.customName),
    templateId: optionalIdArg,
    manualTemplate: manualTemplate.optional().nullable(),
    itemType: itemType.optional().nullable(),
    defaultPrice: money.optional().nullable(),
    vatRate: percent.optional().nullable(),
    // The item's default tax group (an id from settings); null clears it, left out keeps it.
    taxGroupId,
    unitLabel: z.string().max(CATALOG_ITEM_MAX.unitLabel).optional().nullable(),
    isActive: z.boolean().optional().nullable(),
    isAppointmentTopic: z.boolean().optional().nullable(),
    appointmentDurationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
    bookableOnline: z.boolean().optional().nullable(),
    isMadeInHouse: z.boolean().optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough();

const catalogImport = importSchemas(
  {
    name: importColumn,
    itemType: importColumn.nullish(),
    categoryCode: importColumn.nullish(),
    defaultPrice: importColumn.nullish(),
    vatRate: importColumn.nullish(),
    unit: importColumn.nullish(),
    location: importColumn.nullish(),
    notes: importColumn.nullish(),
  },
  // The owner's one choice for the whole file, when no column says it per item.
  { itemType: z.enum(["product", "service"]).optional().nullable() },
);

/** An imported row's text cells, bounded as a catalog item save bounds them. */
export const catalogImportCells = z
  .object({
    name: z.string().max(CATALOG_ITEM_MAX.customName),
    categoryCode: z.string().max(CATALOG_ITEM_MAX.categoryCode),
    unit: z.string().max(CATALOG_ITEM_MAX.unitLabel),
    notes: notesText,
  })
  .partial()
  .passthrough();

export const catalogSchemas = {
  "catalog.listTemplates": z.object(templateSearch).passthrough(),
  "catalog.listCatalogItems": noArgs,
  "catalog.getCatalogItem": z.object({ id: optionalIdArg }).passthrough(),
  // An agent grant's catalog search; agent-tools.ts caps its rows per call.
  "catalog.searchCatalog": z
    .object({
      query: z.string().max(200).optional().nullable(),
      limit: pageSize(500),
    })
    .passthrough(),
  "catalog.upsertCatalogItem": upsertCatalogItem,
  "catalog.getImportPreview": catalogImport.preview,
  "catalog.importCatalogItems": catalogImport.import,
  "catalog.deleteCatalogItem": z
    .object({
      ...mutationBase,
      id: idArg,
      cascade: z.boolean().optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
