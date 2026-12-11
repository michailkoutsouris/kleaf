// Argument schemas for service/src/routes/inventory.ts — derived from every
// `args.*` read in the handlers. Names and SKUs are required here; the
// handlers keep their own errors for the counted quantity and the imports.
import {
  amount,
  idArg,
  importColumn,
  importSchemas,
  pageSize,
  longText,
  mediumText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  dateString,
  shortText,
  z,
} from "./common";
import { avatarUpload } from "./files";
import { STOCK_MOVEMENT_TYPES, SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

// Statuses/types are plain text columns and the handlers accept arbitrary
// strings ("active" / "inactive" get special-cased) — bounded string, no enum.
const boundedStatus = z.string().max(50).optional().nullable();

// ── suppliers ───────────────────────────────────────────────────────────────

const supplierContact = z
  .object({
    // Handler skips contacts with an empty name; nothing is required here.
    name: shortText.optional().nullable(),
    role: shortText.optional().nullable(),
    email: z.string().max(320).optional().nullable(),
    phone: z.string().max(64).optional().nullable(),
    mobile: z.string().max(64).optional().nullable(),
    isPrimary: z.boolean().optional(),
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

const upsertInventorySupplier = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().trim().min(1, "Supplier name is required").max(300),
    legalName: shortText.optional().nullable(),
    taxId: z.string().max(64).optional().nullable(),
    taxOffice: shortText.optional().nullable(),
    email: z.string().max(320).optional().nullable(),
    phone: z.string().max(64).optional().nullable(),
    mobile: z.string().max(64).optional().nullable(),
    website: shortText.optional().nullable(),
    address: shortText.optional().nullable(),
    city: z.string().max(120).optional().nullable(),
    postalCode: z.string().max(32).optional().nullable(),
    country: shortText.optional().nullable(),
    supplierType: z.enum(SUPPLIER_TYPES.values).optional().nullable(),
    paymentTerms: z.enum(SUPPLIER_PAYMENT_TERMS.values).optional().nullable(),
    paymentMethod: z.enum(SUPPLIER_PAYMENT_METHODS.values).optional().nullable(),
    creditLimit: amount.optional().nullable(),
    currency: z.string().max(16).optional().nullable(),
    bankName: shortText.optional().nullable(),
    bankIban: z.string().max(64).optional().nullable(),
    rating: quantity.optional().nullable(),
    notes: longText.optional().nullable(),
    status: boundedStatus,
    contacts: z.array(supplierContact).max(1000).optional().nullable(),
  })
  .passthrough();

const supplierImport = importSchemas({
  name: importColumn,
  legalName: importColumn.nullish(),
  taxId: importColumn.nullish(),
  taxOffice: importColumn.nullish(),
  email: importColumn.nullish(),
  phone: importColumn.nullish(),
  mobile: importColumn.nullish(),
  website: importColumn.nullish(),
  address: importColumn.nullish(),
  city: importColumn.nullish(),
  postalCode: importColumn.nullish(),
  country: importColumn.nullish(),
  notes: importColumn.nullish(),
});

// ── items ───────────────────────────────────────────────────────────────────

const itemSupplierLink = z
  .object({
    supplierId: idArg, // handler 404s on unknown suppliers
    supplierSku: shortText.optional().nullable(),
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
    sku: z.string().trim().min(1, "SKU is required").max(200),
    name: z.string().trim().min(1, "Item name is required").max(300),
    barcode: z.string().max(200).optional().nullable(),
    description: mediumText.optional().nullable(),
    categoryId: optionalIdArg,
    primarySupplierId: optionalIdArg,
    unit: z.string().max(50).optional().nullable(),
    costPrice: money.optional().nullable(),
    sellingPrice: money.optional().nullable(),
    wholesalePrice: money.optional().nullable(),
    currentStock: quantity.optional().nullable(),
    minimumStock: quantity.optional().nullable(),
    reorderQuantity: quantity.optional().nullable(),
    location: shortText.optional().nullable(),
    weightKg: quantity.optional().nullable(),
    trackStock: z.boolean().optional(),
    allowNegativeStock: z.boolean().optional(),
    trackingMode: z.enum(["serial", "lot"]).optional().nullable(),
    warrantyMonths: z.number().int().min(0).max(240).optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // the item's default tax group; left out keeps it
    notes: longText.optional().nullable(),
    status: boundedStatus,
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
  .object({ sku: z.string().max(200), name: z.string().max(300), unit: z.string().max(50) })
  .partial()
  .passthrough();

// ── stock movements / counts ────────────────────────────────────────────────

const createStockMovement = z
  .object({
    ...mutationBase,
    itemId: idArg,
    movementType: z.enum(STOCK_MOVEMENT_TYPES.values).optional(),
    quantity: quantity.optional().nullable(),
    unitCost: money.optional().nullable(),
    referenceType: z.string().max(100).optional().nullable(),
    referenceId: z.union([z.string().max(200), z.number()]).optional().nullable(),
    batchNumber: shortText.optional().nullable(),
    expiryDate: dateString.optional().nullable(),
    serials: z.array(z.string().max(120)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(120),
          quantity: z.number(),
          expiryDate: dateString.optional().nullable(),
        }).passthrough(),
      )
      .max(500)
      .optional()
      .nullable(),
    notes: mediumText.optional().nullable(),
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
    notes: mediumText.optional().nullable(),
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
    status: boundedStatus,
    notes: mediumText.optional().nullable(),
    // Optional so an idempotent replay (existing count) validates without items.
    items: z.array(stockCountItem).max(1000).optional().nullable(),
  })
  .passthrough();

// ── list/query args ─────────────────────────────────────────────────────────

const listSuppliers = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(500),
    status: boundedStatus,
  })
  .passthrough();

const listItems = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(500),
    categoryId: optionalIdArg,
    supplierId: optionalIdArg,
    status: boundedStatus,
    lowStock: z.boolean().optional().nullable(),
  })
  .passthrough();

export const inventorySchemas = {
  "inventory.listInventorySuppliers": listSuppliers,
  "inventory.updateInventorySupplierAvatar": z
    .object({
      ...mutationBase,
      id: idArg,
      file: avatarUpload,
    })
    .passthrough(),
  "inventory.getInventorySupplier": z.object({ id: optionalIdArg }).passthrough(),
  "inventory.upsertInventorySupplier": upsertInventorySupplier,
  "inventory.getSupplierImportPreview": supplierImport.preview,
  "inventory.importSuppliers": supplierImport.import,
  "inventory.deleteInventorySupplier": z
    .object({ ...mutationBase, id: idArg, cascade: z.boolean().optional() })
    .passthrough(),
  "inventory.listInventoryCategories": noArgs,
  "inventory.upsertInventoryCategory": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      name: z.string().trim().min(1, "Category name is required").max(300),
      description: mediumText.optional().nullable(),
      parentId: optionalIdArg,
      sortOrder: quantity.optional().nullable(),
    })
    .passthrough(),
  "inventory.deleteInventoryCategory": z
    .object({ ...mutationBase, id: idArg, cascade: z.boolean().optional() })
    .passthrough(),
  "inventory.listInventoryItems": listItems,
  "inventory.getInventoryItem": z.object({ id: optionalIdArg }).passthrough(),
  "inventory.upsertInventoryItem": upsertInventoryItem,
  "inventory.getOpeningStockImportPreview": openingStockImport.preview,
  "inventory.importOpeningStock": openingStockImport.import,
  "inventory.deleteInventoryItem": z
    .object({ ...mutationBase, id: idArg, cascade: z.boolean().optional() })
    .passthrough(),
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
          expiryDate: dateString.optional().nullable(),
        }).passthrough(),
      )
      .max(500)
      .optional()
      .nullable(),
      notes: mediumText.optional().nullable(),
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
