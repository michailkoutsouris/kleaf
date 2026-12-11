import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { INVENTORY_ITEM_STATUSES, StockMovementType } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";

export interface InventoryCategory {
  id: string;
  name: string;
  description?: string;
  parentId?: string;
  sortOrder: number;
  itemCount?: number;
}

export type InventoryItemStatus = EnumValue<typeof INVENTORY_ITEM_STATUSES>;

export interface InventoryItemSupplier {
  id?: string;
  supplierId: string;
  supplierName?: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  isPreferred?: boolean;
}

export interface InventoryStockMovement {
  id: string;
  itemId?: string;
  movementType: StockMovementType;
  quantity: number;
  stockBefore?: number;
  stockAfter?: number;
  unitCost?: number;
  referenceType?: string;
  referenceId?: string;
  batchNumber?: string;
  expiryDate?: string;
  notes?: string;
  createdAt?: string;
  createdBy?: number;
}

export interface InventoryStockCountItem {
  id: string;
  stockCountId: string;
  itemId: string;
  expectedQuantity?: number;
  countedQuantity?: number;
  varianceQuantity?: number;
  status?: "pending" | "counted" | "reconciled";
  notes?: string;
}

export interface InventoryStockCount {
  id: string;
  countNumber?: string;
  countType?: string;
  status?: "draft" | "in_progress" | "completed" | "reconciled";
  scheduledAt?: string;
  completedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  items?: InventoryStockCountItem[];
}

export interface InventoryItem {
  id: string;
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  sku: string;
  barcode?: string;
  name: string;
  description?: string;
  categoryId?: string;
  categoryName?: string;
  unit: string;
  costPrice: number;
  sellingPrice?: number;
  wholesalePrice?: number;
  currentStock: number;
  reservedStock?: number;
  minimumStock: number;
  reorderPoint: number;
  reorderQuantity: number;
  primarySupplierId?: string;
  primarySupplierName?: string;
  location?: string;
  locationId?: string | null;
  weightKg?: number;
  status: InventoryItemStatus;
  trackStock: boolean;
  allowNegativeStock: boolean;
  trackingMode?: "serial" | "lot" | null;
  warrantyMonths?: number | null;
  /** The item's default tax group (settings); null follows the business default. */
  taxGroupId?: string | null;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  lowStock?: boolean;
  suppliers?: InventoryItemSupplier[];
  recentMovements?: InventoryStockMovement[];
}

type InventoryItemSavePayload = Partial<InventoryItem>;

export const saveInventoryCategory = async (
  category: Partial<InventoryCategory>,
): Promise<InventoryCategory> => {
  const categoryId = category.id ?? publicIdWith("CTG");
  const saved = await rpcMutation<InventoryCategory>(
    api.inventory.upsertInventoryCategory,
    {
      id: categoryId,
      name: category.name || "",
      description: category.description,
      parentId: category.parentId,
      sortOrder: category.sortOrder,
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

const getInventoryItems = async (params?: {
  q?: string;
  categoryId?: string;
  supplierId?: string;
  lowStock?: boolean;
  status?: InventoryItemStatus;
  limit?: number;
}): Promise<InventoryItem[]> =>
  rpcQuery<InventoryItem[]>(api.inventory.listInventoryItems, {
    q: params?.q,
    categoryId: params?.categoryId,
    supplierId: params?.supplierId,
    lowStock: params?.lowStock,
    status: params?.status,
    limit: params?.limit,
  });

export const getInventoryItemsForProductComponents = async (): Promise<
  InventoryItem[]
> => getInventoryItems({ limit: 500, status: "active" });

export const getInventoryItemById = async (
  id: string,
): Promise<InventoryItem | null> =>
  rpcQuery<InventoryItem | null>(api.inventory.getInventoryItem, { id });

export const saveInventoryItem = async (
  item: InventoryItemSavePayload,
): Promise<InventoryItem> => {
  const itemId = item.id ?? publicIdWith("ITM");
  const saved = await rpcMutation<InventoryItem>(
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
      reorderPoint: item.reorderPoint,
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

export const getStockMovements = async (
  itemId?: string,
  limit?: number,
): Promise<InventoryStockMovement[]> =>
  rpcQuery<InventoryStockMovement[]>(api.inventory.listStockMovements, {
    itemId,
    limit,
  });

export const getStockCounts = async (
  limit = 100,
): Promise<InventoryStockCount[]> =>
  rpcQuery<InventoryStockCount[]>(api.inventory.listStockCounts, { limit });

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

  const result = await rpcMutation<{ stockCount?: InventoryStockCount }>(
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
  options: {
    movementId?: string;
  } = {},
): Promise<InventoryStockMovement> => {
  const saved = await rpcMutation<InventoryStockMovement>(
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
  const saved = await rpcMutation<StockTransferResult>(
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
