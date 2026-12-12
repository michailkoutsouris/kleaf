// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, required, numberString } from "@/lib/validation";
import { MONEY_MAX } from "@/shared/currency";
import { STOCK_ADJUSTMENT_REASONS } from "@/shared/vocabularies";
import { inventoryItemSupplierSchema } from "@/features/suppliers-orders/form-schemas";

export const inventoryCategorySchema = argsOf("inventory.upsertInventoryCategory").pick({ name: true, description: true, parentId: true, sortOrder: true });

const inventoryItemArgs = argsOf("inventory.upsertInventoryItem");
export const inventoryItemSchema = inventoryItemArgs
  .pick({
    sku: true,
    barcode: true,
    name: true,
    description: true,
    categoryId: true,
    status: true,
    warehouseLocation: true,
    weightKg: true,
    notes: true,
    sellingPrice: true,
    wholesalePrice: true,
    currentStock: true,
    minimumStock: true,
    reorderQuantity: true,
    trackStock: true,
    allowNegativeStock: true,
    primarySupplierId: true,
  })
  .extend({
    unit: inventoryItemArgs.shape.unit.unwrap(),
    costPrice: numberString(required(inventoryItemArgs.shape.costPrice, "Cost price is required")),
    suppliers: z.array(inventoryItemSupplierSchema).max(50).optional(),
  });

const stockMovementArgs = argsOf("inventory.createStockMovement");
/** A stock adjustment as the owner states it: an amount to add, remove or count to; the dialog turns it into a movement. */
export const stockAdjustmentSchema = stockMovementArgs.pick({ batchNumber: true, notes: true }).extend({
  adjustmentType: z.enum(["add", "remove", "set"]),
  quantity: numberString(
    z
      .number({ required_error: "Please enter a valid quantity", invalid_type_error: "Please enter a valid quantity" })
      .positive("Please enter a valid quantity")
      .max(MONEY_MAX, "Quantity too large"),
  ),
  movementType: z.enum(STOCK_ADJUSTMENT_REASONS),
});
