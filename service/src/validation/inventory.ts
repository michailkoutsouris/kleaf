// Names and SKUs are required here; the handlers keep their own errors for the
// counted quantity and the imports.
import { calendarDate, deleteArgs, idArg, importColumn, importSchemas, money, mutationBase, noArgs, notesText, optionalIdArg, pageSize, quantity, shortText, z } from "./common";
import { INVENTORY_ITEM_STATUSES, STOCK_MOVEMENT_TYPES, STOCK_REFERENCE_TYPES, TRACKING_MODES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import {
  BATCH_NUMBER_MAX,
  INVENTORY_CATEGORY_MAX,
  INVENTORY_ITEM_MAX,
} from "../../../src/shared/field-limits";

// Items and suppliers are active or inactive (their isActive column).
export const activeStatus = z.enum(INVENTORY_ITEM_STATUSES.values).optional().nullable();

const itemSupplierLink = z
  .object({
    supplierId: idArg, // handler 404s on unknown suppliers
    supplierSku: z.string().max(INVENTORY_ITEM_MAX.supplierSku).optional().nullable(),
    costPrice: money.optional().nullable(),
    leadTimeDays: quantity.optional().nullable(),
    minimumOrderQty: quantity.optional().nullable(),
    isPreferred: z.boolean().optional(),
  })
  .passthrough();

const upsertInventoryItem = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    sku: z.string().trim().min(1, "SKU is required").max(INVENTORY_ITEM_MAX.sku),
    name: z.string().trim().min(1, "Item name is required").max(INVENTORY_ITEM_MAX.name),
    barcode: z.string().max(INVENTORY_ITEM_MAX.barcode).optional().nullable(),
    description: z.string().max(INVENTORY_ITEM_MAX.description).optional().nullable(),
    categoryId: optionalIdArg,
    primarySupplierId: optionalIdArg,
    unit: z.string().max(INVENTORY_ITEM_MAX.unit).optional().nullable(),
    costPrice: money.optional().nullable(),
    sellingPrice: money.optional().nullable(),
    wholesalePrice: money.optional().nullable(),
    currentStock: quantity.optional().nullable(),
    minimumStock: quantity.optional().nullable(),
    reorderQuantity: quantity.optional().nullable(),
    location: z.string().max(INVENTORY_ITEM_MAX.location).optional().nullable(),
    weightKg: quantity.optional().nullable(),
    trackStock: z.boolean().optional(),
    allowNegativeStock: z.boolean().optional(),
    trackingMode: z.enum(TRACKING_MODES).optional().nullable(),
    warrantyMonths: z.number().int().min(0).max(240).optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // the item's default tax group; left out keeps it
    notes: notesText.optional().nullable(),
    status: activeStatus,
    suppliers: z.array(itemSupplierLink).max(1000).optional().nullable(),
  })
  .passthrough();

const openingStockImport = importSchemas({
  sku: importColumn,
  quantity: importColumn,
  name: importColumn.nullish(),
  costPrice: importColumn.nullish(),
  unit: importColumn.nullish(),
  location: importColumn.nullish(),
});

/** An opening stock row's text cells, bounded as an inventory item save bounds them. */
export const openingStockCells = z
  .object({ sku: z.string().max(INVENTORY_ITEM_MAX.sku), name: z.string().max(INVENTORY_ITEM_MAX.name), unit: z.string().max(INVENTORY_ITEM_MAX.unit) })
  .partial()
  .passthrough();

const createStockMovement = z
  .object({
    ...mutationBase,
    itemId: idArg,
    movementType: z.enum(STOCK_MOVEMENT_TYPES.values),
    quantity: quantity.optional().nullable(),
    unitCost: money.optional().nullable(),
    referenceType: z.enum(STOCK_REFERENCE_TYPES).optional().nullable(),
    referenceId: z.union([z.string().max(200), z.number()]).optional().nullable(),
    batchNumber: z.string().max(BATCH_NUMBER_MAX).optional().nullable(),
    expiryDate: calendarDate.optional().nullable(),
    serials: z.array(z.string().max(120)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(120),
          quantity: z.number(),
          expiryDate: calendarDate.optional().nullable(),
        }).passthrough(),
      )
      .max(500)
      .optional()
      .nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough();

const stockCountItem = z
  .object({
    itemId: idArg,
    expectedVersion: z.number().int().positive().optional(),
    // Handler enforces finite/>= 0 with its own 400; the DB insert needs both.
    countedQuantity: quantity,
    countItemId: idArg, // used verbatim as the count-item publicId
    movementId: optionalIdArg,
    notes: notesText.optional().nullable(),
  })
  .passthrough();

const reconcileStockCount = z
  .object({
    ...mutationBase,
    locationId: optionalIdArg,
    // The count's publicId — handler 400s when empty, so require it here.
    id: idArg,
    countNumber: shortText.optional().nullable(),
    countType: z.string().max(50).optional().nullable(),
    status: z.string().max(50).optional().nullable(),
    notes: notesText.optional().nullable(),
    // Optional so an idempotent replay (existing count) validates without items.
    items: z.array(stockCountItem).max(1000).optional().nullable(),
  })
  .passthrough();

const listItems = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(500),
    categoryId: optionalIdArg,
    supplierId: optionalIdArg,
    status: activeStatus,
    lowStock: z.boolean().optional().nullable(),
  })
  .passthrough();

export const inventorySchemas = {
  "inventory.listInventoryCategories": noArgs,
  "inventory.upsertInventoryCategory": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      name: z.string().trim().min(1, "Category name is required").max(INVENTORY_CATEGORY_MAX.name),
      description: z.string().max(INVENTORY_CATEGORY_MAX.description).optional().nullable(),
      parentId: optionalIdArg,
      sortOrder: quantity.optional().nullable(),
    })
    .passthrough(),
  "inventory.deleteInventoryCategory": deleteArgs,
  "inventory.listInventoryItems": listItems,
  "inventory.getInventoryItem": z.object({ id: optionalIdArg }).passthrough(),
  "inventory.upsertInventoryItem": upsertInventoryItem,
  "inventory.getOpeningStockImportPreview": openingStockImport.preview,
  "inventory.importOpeningStock": openingStockImport.import,
  "inventory.deleteInventoryItem": deleteArgs,
  "inventory.listStockMovements": z
    .object({ itemId: optionalIdArg, limit: pageSize(200) })
    .passthrough(),
  "inventory.createStockMovement": createStockMovement,
  // Inter-location transfer: source item + destination location + quantity.
  "inventory.transferStock": z
    .object({
      ...mutationBase,
      itemId: idArg,
      toLocationId: idArg,
      quantity: quantity,
    serials: z.array(z.string().max(120)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(120),
          quantity: z.number(),
          expiryDate: calendarDate.optional().nullable(),
        }).passthrough(),
      )
      .max(500)
      .optional()
      .nullable(),
      notes: notesText.optional().nullable(),
    })
    .passthrough(),
  "inventory.listStockCounts": z.object({ limit: pageSize(200) }).passthrough(),
  "inventory.listCountDueItems": z
    .object({ days: z.number().int().min(1).max(365).optional() })
    .passthrough(),
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listLowStockItems": noArgs,
  // An agent grant's stock summary; agent-tools.ts caps its rows per call.
  "inventory.listStockLevels": z
    .object({ query: z.string().max(200).optional().nullable(), limit: pageSize(500) })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
