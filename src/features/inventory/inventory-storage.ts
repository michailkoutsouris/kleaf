import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { INVENTORY_ITEM_STATUSES } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api, type RpcResult } from "@/lib/rpc-api";

/** A category as inventory.listInventoryCategories returns it. */
export type InventoryCategory = RpcResult<"inventory.listInventoryCategories">[number];

export type InventoryItemStatus = EnumValue<typeof INVENTORY_ITEM_STATUSES>;

/** One of an item's supplier links (inventory.getInventoryItem). */
export type InventoryItemSupplier = NonNullable<InventoryItemDetail["suppliers"]>[number];

/** A stock movement as inventory.listStockMovements returns it. */
export type InventoryStockMovement = RpcResult<"inventory.listStockMovements">[number];



/** A stock count as inventory.listStockCounts returns it. */
export type InventoryStockCount = RpcResult<"inventory.listStockCounts">[number];

/** An item as inventory.listInventoryItems returns it. */
export type InventoryItem = RpcResult<"inventory.listInventoryItems">[number];
/** An item with its supplier links and recent movements (inventory.getInventoryItem). */
export type InventoryItemDetail = NonNullable<RpcResult<"inventory.getInventoryItem">>;

/** A supplier link as the item form edits and saves it. */
export type InventoryItemSupplierDraft = Pick<InventoryItemSupplier, "supplierId"> &
  Partial<Pick<InventoryItemSupplier, "supplierSku" | "costPrice" | "leadTimeDays" | "minimumOrderQty" | "isPreferred">>;
type InventoryItemSavePayload = Partial<Omit<InventoryItemDetail, "suppliers">> & { suppliers?: InventoryItemSupplierDraft[] };

export const saveInventoryCategory = async (
  category: Partial<InventoryCategory>,
): Promise<InventoryCategory> => {
  const categoryId = category.id ?? publicIdWith("CTG");
  const saved = await rpcMutation(
    api.inventory.upsertInventoryCategory,
    {
      id: categoryId,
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

export const deleteInventoryCategory = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventoryCategory, {
    id,
    ...(cascade ? { cascade: true } : {}),
  });
};

export const saveInventoryItem = async (
  item: InventoryItemSavePayload,
): Promise<InventoryItem> => {
  const itemId = item.id ?? publicIdWith("ITM");
  const saved = await rpcMutation(
    api.inventory.upsertInventoryItem,
    {
      id: itemId,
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
      location: item.location,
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
        isPreferred: supplier.isPreferred,
      })),
      ...(item.version != null ? { expectedVersion: item.version } : {}),
    },
  );
  return saved;
};

export const deleteInventoryItem = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventoryItem, {
    id,
    ...(cascade ? { cascade: true } : {}),
  });
};

export const reconcileInventoryStockCount = async (
  itemId: string,
  countedQuantity: number,
  options: {
    countId?: string;
    countItemId?: string;
    movementId?: string;
    notes?: string;
  } = {},
): Promise<InventoryStockCount> => {
  if (!Number.isFinite(countedQuantity) || countedQuantity < 0) {
    throw new Error("Counted quantity must be zero or greater");
  }
  const countId = options.countId ?? publicIdWith("CNT");
  const countItemId = options.countItemId ?? publicIdWith("CTI");
  const movementId = options.movementId ?? publicIdWith("MOV");

  const result = await rpcMutation(
    api.inventory.reconcileStockCount,
    {
      id: countId,
      countNumber: countId,
      countType: "single_item",
      status: "reconciled",
      notes: options.notes,
      items: [
        {
          itemId,
          countItemId,
          movementId,
          countedQuantity,
          notes: options.notes,
        },
      ],
    },
  );
  if (!result?.stockCount) {
    throw new Error("Stock count could not be saved");
  }
  return result.stockCount;
};

export const createStockMovement = async (
  itemId: string,
  movement: {
    movementType: InventoryStockMovement["movementType"];
    quantity: number;
    unitCost?: number;
    referenceType?: string;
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
