// Argument schemas for service/src/routes/inventory.ts — derived from every
// `args.*` read in the handlers. Names and SKUs are required here; the
// handlers keep their own errors for the counted quantity and the imports.
import {
  amount,
  idArg,
  importColumn,
  importSchemas,
  pageSize,
  mediumText,
  money,
  mutationBase,
  noArgs,
  notesText,
  optionalIdArg,
  quantity,
  dateString,
  shortText,
  z,
} from "./common";
import { avatarUpload } from "./files";
import { STOCK_MOVEMENT_TYPES, SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import {
  ADDRESS_MAX,
  BATCH_NUMBER_MAX,
  CONTACT_MAX,
  COUNTRY_MAX,
  CURRENCY_MAX,
  INVENTORY_CATEGORY_MAX,
  INVENTORY_ITEM_MAX,
  LINE_MAX,
  SUPPLIER_MAX,
  TAX_IDENTITY_MAX,
} from "../../../src/shared/field-limits";

// Statuses/types are plain text columns and the handlers accept arbitrary
// strings ("active" / "inactive" get special-cased) — bounded string, no enum.
const boundedStatus = z.string().max(50).optional().nullable();

// ── suppliers ───────────────────────────────────────────────────────────────

const supplierContact = z
  .object({
    // Handler skips contacts with an empty name; nothing is required here.
    name: z.string().max(SUPPLIER_MAX.contactName).optional().nullable(),
    role: z.string().max(SUPPLIER_MAX.contactRole).optional().nullable(),
    email: z.string().max(CONTACT_MAX.email).optional().nullable(),
    phone: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    mobile: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    isPrimary: z.boolean().optional(),
    notes: z.string().max(LINE_MAX.notes).optional().nullable(),
  })
  .passthrough();

const upsertInventorySupplier = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().trim().min(1, "Supplier name is required").max(SUPPLIER_MAX.name),
    legalName: z.string().max(SUPPLIER_MAX.legalName).optional().nullable(),
    taxId: z.string().max(TAX_IDENTITY_MAX.taxId).optional().nullable(),
    taxOffice: z.string().max(TAX_IDENTITY_MAX.taxOffice).optional().nullable(),
    email: z.string().max(CONTACT_MAX.email).optional().nullable(),
    phone: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    mobile: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    website: z.string().max(SUPPLIER_MAX.website).optional().nullable(),
    address: z.string().max(ADDRESS_MAX.address).optional().nullable(),
    city: z.string().max(ADDRESS_MAX.city).optional().nullable(),
    postalCode: z.string().max(ADDRESS_MAX.postalCode).optional().nullable(),
    country: z.string().max(COUNTRY_MAX).optional().nullable(),
    supplierType: z.enum(SUPPLIER_TYPES.values).optional().nullable(),
    paymentTerms: z.enum(SUPPLIER_PAYMENT_TERMS.values).optional().nullable(),
    paymentMethod: z.enum(SUPPLIER_PAYMENT_METHODS.values).optional().nullable(),
    creditLimit: amount.optional().nullable(),
    currency: z.string().max(CURRENCY_MAX).optional().nullable(),
    bankName: z.string().max(SUPPLIER_MAX.bankName).optional().nullable(),
    bankIban: z.string().max(SUPPLIER_MAX.bankIban).optional().nullable(),
    rating: quantity.optional().nullable(),
    notes: notesText.optional().nullable(),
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
    trackingMode: z.enum(["serial", "lot"]).optional().nullable(),
    warrantyMonths: z.number().int().min(0).max(240).optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // the item's default tax group; left out keeps it
    notes: notesText.optional().nullable(),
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
  .object({ sku: z.string().max(INVENTORY_ITEM_MAX.sku), name: z.string().max(INVENTORY_ITEM_MAX.name), unit: z.string().max(INVENTORY_ITEM_MAX.unit) })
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
    batchNumber: z.string().max(BATCH_NUMBER_MAX).optional().nullable(),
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
      name: z.string().trim().min(1, "Category name is required").max(INVENTORY_CATEGORY_MAX.name),
      description: z.string().max(INVENTORY_CATEGORY_MAX.description).optional().nullable(),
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
