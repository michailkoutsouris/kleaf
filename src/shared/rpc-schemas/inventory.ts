// Names and SKUs are required here; the handlers keep their own errors for the
// counted quantity and the imports.
import { amount, calendarDate, deleteArgs, taxGroupId, idArg, importSchemas, money, mutationBase, noArgs, notesText, optionalIdArg, pageSize, quantity, shortText, z, keyText, referenceText } from "./common";
import { INVENTORY_ITEM_STATUSES, STOCK_MOVEMENT_TYPES, STOCK_REFERENCE_TYPES, TRACKING_MODES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { BATCH_NUMBER_MAX, INVENTORY_CATEGORY_MAX, INVENTORY_ITEM_MAX, TRACKING_CODE_MAX, WARRANTY_MONTHS_MAX, LIST_MAX } from "../field-limits";
import { OPENING_STOCK_IMPORT_FIELDS } from "../import-fields";
import { QUANTITY } from "../rounding";

// Items and suppliers are active or inactive (their isActive column).
export const activeStatus = z.enum(INVENTORY_ITEM_STATUSES.values).optional().nullable();

/** A stock threshold or quantity the owner types: none or more, within an amount's bound. */
const stockLevel = z.number().min(0).max(QUANTITY.max);

export const itemSupplierLink = z
  .object({
    supplierId: idArg, // handler 404s on unknown suppliers
    supplierSku: z.string().trim().max(INVENTORY_ITEM_MAX.supplierSku).optional().nullable(),
    costPrice: amount.optional().nullable(),
    leadTimeDays: z.number().int().min(0).max(3650).optional().nullable(),
    minimumOrderQty: z.number().min(1).max(999_999).optional().nullable(),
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
    barcode: z.string().trim().max(INVENTORY_ITEM_MAX.barcode).optional().nullable(),
    description: z.string().trim().max(INVENTORY_ITEM_MAX.description).optional().nullable(),
    categoryId: optionalIdArg,
    primarySupplierId: optionalIdArg,
    unit: z.string().trim().min(1).max(INVENTORY_ITEM_MAX.unit).optional().nullable(),
    costPrice: amount.optional().nullable(),
    sellingPrice: amount.optional().nullable(),
    wholesalePrice: amount.optional().nullable(),
    // Sales may take a tracked item below zero where allowed, so a negative stock is saved as it is.
    currentStock: quantity.optional().nullable(),
    minimumStock: stockLevel.optional().nullable(),
    // None (0) orders just the shortfall (purchaseOrders.createReplenishmentDraft).
    reorderQuantity: stockLevel.optional().nullable(),
    warehouseLocation: z.string().trim().max(INVENTORY_ITEM_MAX.warehouseLocation).optional().nullable(),
    weightKg: z.number().min(0).max(100_000).optional().nullable(),
    trackStock: z.boolean().optional(),
    allowNegativeStock: z.boolean().optional(),
    trackingMode: z.enum(TRACKING_MODES.values).optional().nullable(),
    warrantyMonths: z.number().int().min(0).max(WARRANTY_MONTHS_MAX).optional().nullable(),
    taxGroupId, // the item's default tax group; left out keeps it
    notes: notesText.optional().nullable(),
    status: activeStatus,
    suppliers: z.array(itemSupplierLink).max(1000).optional().nullable(),
  })
  .passthrough();

const openingStockImport = importSchemas(OPENING_STOCK_IMPORT_FIELDS);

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
    referenceId: z.union([referenceText, z.number()]).optional().nullable(),
    batchNumber: z.string().max(BATCH_NUMBER_MAX).optional().nullable(),
    expiryDate: calendarDate.optional().nullable(),
    serials: z.array(z.string().max(TRACKING_CODE_MAX)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(TRACKING_CODE_MAX),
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
    countType: keyText.optional().nullable(),
    status: keyText.optional().nullable(),
    notes: notesText.optional().nullable(),
    // Optional so an idempotent replay (existing count) validates without items.
    items: z.array(stockCountItem).max(1000).optional().nullable(),
  })
  .passthrough();

const listItems = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(LIST_MAX.inventoryItems),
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
      description: z.string().trim().max(INVENTORY_CATEGORY_MAX.description).optional().nullable(),
      parentId: optionalIdArg,
      sortOrder: z
        .number()
        .int("Sort order must be a whole number")
        .min(0, "Sort order cannot be negative")
        .max(999_999, "Sort order is too large")
        .optional()
        .nullable(),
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
    .object({ itemId: optionalIdArg, limit: pageSize(LIST_MAX.stockMovements) })
    .passthrough(),
  "inventory.createStockMovement": createStockMovement,
  // Inter-location transfer: source item + destination location + quantity.
  "inventory.transferStock": z
    .object({
      ...mutationBase,
      itemId: idArg,
      toLocationId: idArg,
      quantity: quantity,
    serials: z.array(z.string().max(TRACKING_CODE_MAX)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(TRACKING_CODE_MAX),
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
  "inventory.listStockCounts": z.object({ limit: pageSize(LIST_MAX.stockCounts) }).passthrough(),
  "inventory.listCountDueItems": z
    .object({ days: z.number().int().min(1).max(365).optional() })
    .passthrough(),
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listLowStockItems": noArgs,
} satisfies RpcTable<z.ZodTypeAny>;
