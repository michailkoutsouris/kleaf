// Names and SKUs are required here; the handlers keep their own errors for the
// counted quantity and the imports.
import { supplierLinkFields, amount, bulkChangeArgs, calendarDate, deleteArgs, taxGroupId, idArg, importSchemas, money, mutationBase, noArgs, notesText, optionalIdArg, pageSize, quantity, shortText, z, referenceText } from "./common";
import { ACTIVE_STATUSES, STOCK_ADJUSTMENT_REASONS, STOCK_MOVEMENT_DIRECTION, STOCK_REFERENCE_TYPES, TRACKING_MODES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { BATCH_NUMBER_MAX, INVENTORY_CATEGORY_MAX, INVENTORY_ITEM_MAX, TRACKING_CODE_MAX, WARRANTY_MONTHS_MAX, LIST_MAX, RECORD_LIST_MAX } from "../field-limits";
import { OPENING_STOCK_IMPORT_FIELDS } from "../import-fields";
import { QUANTITY } from "../rounding";

// Items and suppliers are active or inactive (their isActive column).
export const activeStatus = z.enum(ACTIVE_STATUSES.values).optional().nullable();

/** A stock threshold or quantity the owner types: none or more, within an amount's bound. */
const stockLevel = z.number().min(0).max(QUANTITY.max);

export const itemSupplierLink = z.object(supplierLinkFields);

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
    weightKg: z.number().min(0).max(100_000).optional().nullable(),
    trackStock: z.boolean().optional(),
    allowNegativeStock: z.boolean().optional(),
    trackingMode: z.enum(TRACKING_MODES.values).optional().nullable(),
    warrantyMonths: z.number().int().min(0).max(WARRANTY_MONTHS_MAX).optional().nullable(),
    taxGroupId, // the item's default tax group; left out keeps it
    notes: notesText.optional().nullable(),
    status: activeStatus,
    suppliers: z.array(itemSupplierLink).max(RECORD_LIST_MAX.supplierLinks).optional().nullable(),
  });

const openingStockImport = importSchemas(OPENING_STOCK_IMPORT_FIELDS);

/** An opening stock row's text cells, bounded as an inventory item save bounds them. */
export const openingStockCells = z
  .object({ sku: z.string().max(INVENTORY_ITEM_MAX.sku), name: z.string().max(INVENTORY_ITEM_MAX.name), unit: z.string().max(INVENTORY_ITEM_MAX.unit) })
  .partial();

const createStockMovement = z
  .object({
    ...mutationBase,
    itemId: idArg,
    // The reasons a person gives. A sale, a transfer and an opening stock move theirs with the record that causes it.
    movementType: z.enum(STOCK_ADJUSTMENT_REASONS),
    // Above zero where the type says which way the stock goes; the others carry its sign.
    quantity,
    unitCost: money.optional().nullable(),
    referenceType: z.enum(STOCK_REFERENCE_TYPES.values).optional().nullable(),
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
        }),
      )
      .max(500)
      .optional()
      .nullable(),
    notes: notesText.optional().nullable(),
  })
  .refine((movement) => STOCK_MOVEMENT_DIRECTION[movement.movementType] === "signed" || movement.quantity > 0, {
    message: "Quantity must be greater than zero",
    path: ["quantity"],
  })
  .refine((movement) => movement.quantity !== 0 || STOCK_MOVEMENT_DIRECTION[movement.movementType] !== "signed", {
    message: "Quantity cannot be zero",
    path: ["quantity"],
  });

const stockCountItem = z
  .object({
    itemId: idArg,
    expectedVersion: z.number().int().positive().optional(),
    // Handler enforces >= 0 with its own 400. More than a stock can be is a barcode scanned as the count.
    countedQuantity: quantity.max(QUANTITY.max, "Quantity is too large"),
    notes: notesText.optional().nullable(),
  });

const reconcileStockCount = z
  .object({
    ...mutationBase,
    locationId: optionalIdArg,
    countNumber: shortText.optional().nullable(),
    notes: notesText.optional().nullable(),
    items: z.array(stockCountItem).max(1000).optional().nullable(),
  });

const listItems = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(LIST_MAX.inventoryItems),
    categoryId: optionalIdArg,
    supplierId: optionalIdArg,
    status: activeStatus,
    lowStock: z.boolean().optional().nullable(),
  });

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
    }),
  "inventory.deleteInventoryCategory": deleteArgs,
  "inventory.listInventoryItems": listItems,
  "inventory.getInventoryItem": z.object({ id: idArg }),
  "inventory.upsertInventoryItem": upsertInventoryItem,
  // A field left out stays as it is on every item.
  "inventory.updateInventoryItems": bulkChangeArgs(
    { categoryId: idArg.optional(), primarySupplierId: idArg.optional(), taxGroupId: idArg.optional(), status: z.enum(ACTIVE_STATUSES.values).optional() },
    ["costPrice", "sellingPrice", "wholesalePrice"],
  ),
  "inventory.getOpeningStockImportPreview": openingStockImport.preview,
  "inventory.importOpeningStock": openingStockImport.import,
  "inventory.deleteInventoryItem": deleteArgs,
  "inventory.listStockMovements": z
    .object({ itemId: optionalIdArg, limit: pageSize(LIST_MAX.stockMovements) }),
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
        }),
      )
      .max(500)
      .optional()
      .nullable(),
      notes: notesText.optional().nullable(),
    }),
  "inventory.listStockCounts": z.object({ limit: pageSize(LIST_MAX.stockCounts) }),
  "inventory.listCountDueItems": z
    .object({ days: z.number().int().min(1).max(365).optional() }),
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listLowStockItems": noArgs,
  "inventory.listSupplierPrices": z.object({ supplierId: idArg }),
} satisfies RpcTable<z.ZodTypeAny>;
