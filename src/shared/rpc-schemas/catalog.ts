// Types and bounds only; the handler keeps its own template lookup/inactive
// errors, duplicate-template guard, and manual-template dedup. The item type is
// the owner's choice; the classification code is optional.
import { bulkChangeArgs, deleteArgs, idArg, importSchemas, supplierLinkFields, mutationBase, noArgs, notesText, optionalIdArg, pageSize, shortText, taxGroupId, z } from "./common";
import { MONEY_MAX } from "../currency";
import { APPOINTMENT_MINUTES } from "../schedule";
import { CATALOG_ITEM_TYPES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { CATALOG_ITEM_MAX, RECORD_LIST_MAX, TEMPLATE_LIST_MAX } from "../field-limits";
import { CATALOG_IMPORT_FIELDS } from "../import-fields";

const itemType = z.enum(CATALOG_ITEM_TYPES.values);


/** A starter-template search: a type or a sector is one value or several (a page's multi-select filters). */
const templateSearch = {
  query: shortText.optional().nullable(),
  sector: z.union([shortText, z.array(shortText).max(50)]).optional().nullable(),
  type: z.union([itemType, z.array(itemType).max(10)]).optional().nullable(),
  limit: pageSize(TEMPLATE_LIST_MAX),
};

/** A catalog item's unit ("pcs", "hour"). */
const unitLabel = z.string().trim().min(1, "Unit label is required").max(CATALOG_ITEM_MAX.unitLabel);

export const manualTemplate = z
  .object({
    // The classification code is optional and never decides the item type.
    categoryCode: z.string().trim().max(CATALOG_ITEM_MAX.categoryCode).optional().nullable(),
    categoryLabel: z.string().trim().max(CATALOG_ITEM_MAX.categoryLabel).optional().nullable(),
    templateName: z.string().trim().min(1, "Template name is required").max(CATALOG_ITEM_MAX.templateName),
    itemType: itemType.optional().nullable(),
    unitLabel: unitLabel.optional().nullable(),
    description: z.string().trim().max(CATALOG_ITEM_MAX.templateDescription).optional().nullable(),
  });

const upsertCatalogItem = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    customName: z.string().trim().min(1, "Display name is required").max(CATALOG_ITEM_MAX.customName),
    templateId: optionalIdArg,
    manualTemplate: manualTemplate.optional().nullable(),
    itemType: itemType.optional().nullable(),
    defaultPrice: z
      .number({ invalid_type_error: "Please provide valid numeric values." })
      .min(0, "Default price cannot be negative")
      .max(MONEY_MAX, "Default price too large")
      .optional()
      .nullable(),
    // The item's default tax group (an id from settings); null clears it, left out keeps it.
    taxGroupId,
    unitLabel: unitLabel.optional().nullable(),
    isActive: z.boolean().optional().nullable(),
    isAppointmentTopic: z.boolean().optional().nullable(),
    appointmentDurationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
    isMadeInHouse: z.boolean().optional().nullable(),
    // The stock item an ordinary product is sold from: each one sold takes one of it. Null unlinks, left out keeps it.
    inventoryItemId: optionalIdArg,
    notes: notesText.optional().nullable(),
    // The item's supplier links, saved with it: sent, they replace the item's; left out, they stay.
    suppliers: z.array(z.object(supplierLinkFields)).max(RECORD_LIST_MAX.supplierLinks).optional().nullable(),
  });

const catalogImport = importSchemas(
  CATALOG_IMPORT_FIELDS,
  // The owner's one choice for the whole file, when no column says it per item.
  { itemType: z.enum(CATALOG_ITEM_TYPES.values).optional().nullable() },
);

/** An imported row's text cells, bounded as a catalog item save bounds them. */
export const catalogImportCells = z
  .object({
    name: z.string().max(CATALOG_ITEM_MAX.customName),
    categoryCode: z.string().max(CATALOG_ITEM_MAX.categoryCode),
    unit: z.string().max(CATALOG_ITEM_MAX.unitLabel),
    notes: notesText,
  })
  .partial();

export const catalogSchemas = {
  "catalog.listTemplates": z.object(templateSearch),
  "catalog.listCatalogItems": noArgs,
  "catalog.getCatalogItem": z.object({ id: idArg }),
  "catalog.upsertCatalogItem": upsertCatalogItem,
  // A field left out stays as it is on every item.
  "catalog.updateCatalogItems": bulkChangeArgs({ taxGroupId: idArg.optional(), isActive: z.boolean().optional() }, ["defaultPrice"]),
  "catalog.getImportPreview": catalogImport.preview,
  "catalog.importCatalogItems": catalogImport.import,
  "catalog.deleteCatalogItem": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
