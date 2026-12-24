import { rpcMutation } from "@/lib/rpc-client";
import type { STOCK_ADJUSTMENT_REASONS, StockReferenceType } from "@/shared/vocabularies";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";

export type InventoryCategory = RpcResult<"inventory.listInventoryCategories">[number];


type InventoryItemSupplier = NonNullable<InventoryItemDetail["suppliers"]>[number];

export type InventoryStockMovement = RpcResult<"inventory.listStockMovements">[number];

export type InventoryStockCount = RpcResult<"inventory.listStockCounts">[number];

export type InventoryItem = RpcResult<"inventory.listInventoryItems">[number];
/** An item with its supplier links and recent movements (inventory.getInventoryItem). */
export type InventoryItemDetail = NonNullable<RpcResult<"inventory.getInventoryItem">>;

/** A supplier link as the item form edits and saves it. */
type InventoryItemSupplierDraft = Pick<InventoryItemSupplier, "supplierId"> &
  Partial<Pick<InventoryItemSupplier, "supplierSku" | "costPrice" | "leadTimeDays" | "minimumOrderQty" | "isPrimary">>;
type InventoryItemSavePayload = Partial<Omit<InventoryItemDetail, "suppliers">> & { suppliers?: InventoryItemSupplierDraft[] };

export const saveInventoryCategory = async (
  category: Partial<InventoryCategory>,
): Promise<InventoryCategory> => {
  const saved = await rpcMutation(
    api.inventory.upsertInventoryCategory,
    {
      id: category.id,
      name: category.name || "",
      description: category.description,
      parentId: category.parentId,
      sortOrder: category.sortOrder,
      // An edit saves on the version it was opened at: a newer save from another window refuses it.
      expectedVersion: category.id ? category.version : undefined,
    },
  );
  return saved;
};

export const deleteInventoryCategory = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventoryCategory, { id, ...options });
};

export const saveInventoryItem = async (
  item: InventoryItemSavePayload,
): Promise<InventoryItem> => {
  const saved = await rpcMutation(
    api.inventory.upsertInventoryItem,
    {
      id: item.id,
      sku: item.sku || "",
      barcode: item.barcode,
      name: item.name || "",
      description: item.description,
      categoryId: item.categoryId,
      unit: item.unit,
      costPrice: item.costPrice,
      sellingPrice: item.sellingPrice,
      wholesalePrice: item.wholesalePrice,
      currentStock: item.currentStock,
      minimumStock: item.minimumStock,
      reorderQuantity: item.reorderQuantity,
      primarySupplierId: item.primarySupplierId,
      locationId: item.locationId ?? undefined,
      weightKg: item.weightKg,
      status: item.status,
      trackStock: item.trackStock,
      allowNegativeStock: item.allowNegativeStock,
      trackingMode: item.trackingMode ?? null,
      warrantyMonths: item.warrantyMonths ?? null,
      taxGroupId: item.taxGroupId,
      notes: item.notes,
      suppliers: item.suppliers?.map((supplier) => ({
        supplierId: supplier.supplierId,
        supplierSku: supplier.supplierSku,
        costPrice: supplier.costPrice,
        leadTimeDays: supplier.leadTimeDays,
        minimumOrderQty: supplier.minimumOrderQty,
        isPrimary: supplier.isPrimary,
      })),
      ...(item.version != null ? { expectedVersion: item.version } : {}),
    },
  );
  return saved;
};

/** Changes many items at once: all of them or none, one undo in History. */
export const updateInventoryItems = (change: RpcArgs<"inventory.updateInventoryItems">) => rpcMutation(api.inventory.updateInventoryItems, change);

export const deleteInventoryItem = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventoryItem, { id, ...options });
};

export const reconcileInventoryStockCount = async (
  item: { id: string; version: number },
  countedQuantity: number,
  options: { notes?: string } = {},
): Promise<{ stockCount: InventoryStockCount; currentStock: number }> => {
  if (!Number.isFinite(countedQuantity) || countedQuantity < 0) {
    throw new Error("Counted quantity must be zero or greater");
  }
  const result = await rpcMutation(api.inventory.reconcileStockCount, {
    notes: options.notes,
    items: [{ itemId: item.id, expectedVersion: item.version, countedQuantity, notes: options.notes }],
  });
  if (!result?.stockCount) {
    throw new Error("Stock count could not be saved");
  }
  // The stock the service left, not the count: a replayed count returns no items, and then they are the same.
  return { stockCount: result.stockCount, currentStock: result.inventoryItems?.[0]?.currentStock ?? countedQuantity };
};

export const createStockMovement = async (
  itemId: string,
  movement: {
    movementType: (typeof STOCK_ADJUSTMENT_REASONS)[number];
    quantity: number;
    unitCost?: number;
    referenceType?: StockReferenceType;
    referenceId?: string;
    batchNumber?: string;
    expiryDate?: string;
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
    notes?: string;
  },
): Promise<InventoryStockMovement> => {
  const saved = await rpcMutation(
    api.inventory.createStockMovement,
    {
      itemId,
      movementType: movement.movementType,
      quantity: movement.quantity,
      unitCost: movement.unitCost,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      batchNumber: movement.batchNumber,
      expiryDate: movement.expiryDate,
      serials: movement.serials,
      lots: movement.lots,
      notes: movement.notes,
    },
  );
  return { ...saved, itemId: saved.itemId ?? itemId };
};

export interface StockTransferResult {
  sourceItemId: string;
  sourceStock: number;
  destinationItemId: string;
  destinationStock: number;
  destinationCreated: boolean;
  transferReference: string;
}

/** Move stock from an item to the same SKU at another location. */
export const transferStock = async (
  itemId: string,
  toLocationId: string,
  quantity: number,
  notes?: string,
  tracking?: {
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number }>;
  },
): Promise<StockTransferResult> => {
  const saved = await rpcMutation(
    api.inventory.transferStock,
    {
      itemId,
      toLocationId,
      quantity,
      notes,
      serials: tracking?.serials,
      lots: tracking?.lots,
    },
  );
  return saved;
};
