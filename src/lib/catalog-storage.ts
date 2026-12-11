import { rpcMutation } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";

export type ProductServiceItemType = "product" | "service" | "bundle";

export interface ProductServiceTemplate {
  id: string;
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  itemType: ProductServiceItemType;
  vatRate: number;
  unitLabel: string;
  description?: string;
  sectorCode?: string | null;
  sectorLabel?: string | null;
}

export interface StoreCatalogItem {
  id: string;
  /** The version this row was loaded at: an edit sends it back so a stale save is refused. */
  version?: number;
  templateId: string;
  customName: string;
  defaultPrice: number;
  vatRate: number;
  /** The item's default tax group (an id from settings); none means the business default. */
  taxGroupId?: string | null;
  itemType: ProductServiceItemType;
  unitLabel: string;
  isActive: boolean;
  isAppointmentTopic?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  isMadeInHouse?: boolean;
  supplierCount?: number;
  compositionType?: "inventory_components" | "bundle" | "none";
  componentCount?: number;
  locationId?: string | null;
  /** Set when a sale line of it takes one serial- or lot-tracked item, whose units the line may name. */
  trackingMode?: "serial" | "lot" | null;
}

export interface CatalogItemFormValues {
  customName: string;
  defaultPrice: number;
  vatRate: number;
  taxGroupId?: string | null;
  unitLabel: string;
  /** The owner's choice; a classification code never decides it. */
  itemType?: ProductServiceItemType;
  notes?: string | null;
  locationId?: string | null;
}

export interface ManualTemplatePayload {
  categoryCode?: string;
  categoryLabel?: string;
  templateName: string;
  itemType: ProductServiceItemType;
  vatRate?: number;
  unitLabel?: string;
  description?: string;
}

interface CatalogItemCreatePayload extends CatalogItemFormValues {
  id?: string;
  templateId?: string;
  template?: ProductServiceTemplate;
  manualTemplate?: ManualTemplatePayload;
  isAppointmentTopic?: boolean;
  isMadeInHouse?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
}

type CatalogItemUpdatePayload = Partial<CatalogItemFormValues> & {
  isActive?: boolean;
  isAppointmentTopic?: boolean;
  isMadeInHouse?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
};

export interface ProductSupplierLink {
  id: string;
  productId: string;
  productName: string;
  itemType: ProductServiceItemType;
  supplierId: string;
  supplierName: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  isPrimary?: boolean;
  notes?: string;
}

export interface ProductBundleComponent {
  id: string;
  childProductId: string;
  childProductName: string;
  childProductType: ProductServiceItemType;
  childManagedFromInventory?: boolean;
  childIsMadeInHouse?: boolean;
  quantityRequired: number;
  notes?: string;
}

export interface ProductInventoryComponent {
  id?: string;
  inventoryItemId: string;
  sku?: string;
  itemName?: string;
  unit?: string;
  currentStock?: number;
  itemCostPrice?: number;
  quantityRequired: number;
  unitCost: number;
  wastePercent?: number;
  notes?: string;
  totalCost?: number;
}

function buildLocalCatalogItem(
  payload: CatalogItemCreatePayload,
  id: string,
): StoreCatalogItem {
  const template = payload.template;
  const manualTemplate = payload.manualTemplate;
  const itemType = payload.itemType ?? manualTemplate?.itemType ?? template?.itemType ?? "product";
  const now = new Date().toISOString();

  return {
    id,
    templateId: payload.templateId ?? template?.id ?? id,
    customName: payload.customName,
    defaultPrice: payload.defaultPrice,
    vatRate: payload.vatRate,
    taxGroupId: payload.taxGroupId ?? null,
    itemType,
    unitLabel: payload.unitLabel,
    isActive: true,
    isAppointmentTopic: payload.isAppointmentTopic ?? true,
    appointmentDurationMinutes: payload.appointmentDurationMinutes ?? null,
    bookableOnline: payload.bookableOnline ?? false,
    notes: payload.notes ?? null,
    createdAt: now,
    updatedAt: now,
    categoryCode: manualTemplate?.categoryCode ?? template?.categoryCode ?? "",
    categoryLabel: manualTemplate?.categoryLabel ?? template?.categoryLabel ?? "",
    templateName:
      manualTemplate?.templateName ?? template?.templateName ?? payload.customName,
    isMadeInHouse: Boolean(payload.isMadeInHouse),
    supplierCount: 0,
    compositionType:
      itemType === "bundle"
        ? "bundle"
        : payload.isMadeInHouse
          ? "inventory_components"
          : "none",
    componentCount: 0,
  };
}

function buildCatalogMutationArgs(item: StoreCatalogItem) {
  return {
    id: item.id,
    templateId: item.templateId || undefined,
    customName: item.customName,
    defaultPrice: item.defaultPrice,
    vatRate: item.vatRate,
    taxGroupId: item.taxGroupId ?? undefined,
    itemType: item.itemType,
    unitLabel: item.unitLabel,
    notes: item.notes || undefined,
    isActive: item.isActive,
    isAppointmentTopic: item.isAppointmentTopic ?? true,
    appointmentDurationMinutes: item.appointmentDurationMinutes ?? undefined,
    bookableOnline: item.bookableOnline ?? false,
    isMadeInHouse: item.isMadeInHouse,
  };
}

function buildCatalogCreateMutationArgs(
  item: StoreCatalogItem,
  payload: CatalogItemCreatePayload,
) {
  return {
    ...buildCatalogMutationArgs(item),
    manualTemplate: payload.manualTemplate
      ? {
          categoryCode: payload.manualTemplate.categoryCode,
          categoryLabel: payload.manualTemplate.categoryLabel,
          templateName: payload.manualTemplate.templateName,
          itemType: payload.manualTemplate.itemType,
          vatRate: payload.manualTemplate.vatRate,
          unitLabel: payload.manualTemplate.unitLabel,
          description: payload.manualTemplate.description || undefined,
        }
      : undefined,
  };
}

export const createCatalogItem = async (
  payload: CatalogItemCreatePayload,
): Promise<StoreCatalogItem> => {
  const item = buildLocalCatalogItem(
    payload,
    payload.id ?? publicIdWith("PSV"),
  );
  const saved = await rpcMutation<StoreCatalogItem>(
    api.catalog.upsertCatalogItem,
    {
      ...buildCatalogCreateMutationArgs(item, payload),
      locationId: payload.locationId ?? undefined,
    },
  );
  return saved;
};

/** Saves an edit of `existing` (the row the window holds): fields the patch leaves out keep that row's values. */
export const updateCatalogItem = async (
  existing: StoreCatalogItem,
  payload: CatalogItemUpdatePayload,
): Promise<StoreCatalogItem> => {
  const item: StoreCatalogItem = {
    ...existing,
    customName: payload.customName ?? existing.customName,
    defaultPrice: payload.defaultPrice ?? existing.defaultPrice,
    vatRate: payload.vatRate ?? existing.vatRate,
    taxGroupId: payload.taxGroupId !== undefined ? payload.taxGroupId : existing.taxGroupId,
    itemType: payload.itemType ?? existing.itemType,
    unitLabel: payload.unitLabel ?? existing.unitLabel,
    notes:
      payload.notes !== undefined ? payload.notes ?? null : existing.notes ?? null,
    isActive: payload.isActive ?? existing.isActive,
    isAppointmentTopic: payload.isAppointmentTopic ?? existing.isAppointmentTopic ?? true,
    appointmentDurationMinutes:
      payload.appointmentDurationMinutes !== undefined
        ? payload.appointmentDurationMinutes
        : existing.appointmentDurationMinutes,
    bookableOnline: payload.bookableOnline ?? existing.bookableOnline ?? false,
    isMadeInHouse:
      payload.isMadeInHouse !== undefined
        ? payload.isMadeInHouse
        : existing.isMadeInHouse,
    compositionType:
      (payload.itemType ?? existing.itemType) === "bundle"
        ? "bundle"
        : payload.isMadeInHouse !== undefined
          ? payload.isMadeInHouse
            ? "inventory_components"
            : "none"
          : existing.compositionType,
    updatedAt: new Date().toISOString(),
  };
  const saved = await rpcMutation<StoreCatalogItem>(
    api.catalog.upsertCatalogItem,
    {
      ...buildCatalogMutationArgs(item),
      locationId: payload.locationId ?? existing.locationId ?? undefined,
      // The version the edit started from: a newer save from another window refuses this one.
      expectedVersion: existing.version,
    },
  );
  return saved;
};

export const deleteCatalogItem = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.catalog.deleteCatalogItem, {
    id,
    ...(cascade ? { cascade: true } : {}),
  });
};

export const addProductComponent = async (
  productId: string,
  component: Partial<ProductInventoryComponent>,
): Promise<ProductInventoryComponent> => {
  const componentId = component.id
    ? String(component.id)
    : publicIdWith("CMP");
  const saved = await rpcMutation<ProductInventoryComponent>(
    api.productComponents.upsertProductComponent,
    {
      id: componentId,
      productId,
      inventoryItemId: String(component.inventoryItemId ?? ""),
      quantityRequired: Number(component.quantityRequired ?? 1),
      unitCost: component.unitCost,
      wastePercent: component.wastePercent,
      notes: component.notes || undefined,
    },
  );
  return saved;
};

export const removeProductComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  try {
    await rpcMutation(api.productComponents.deleteProductComponent, {
      productId,
      componentId,
    });
  } catch (error) {
    console.error("Error removing product component:", error);
    throw error;
  }
};

export const saveProductSupplier = async (
  productId: string,
  payload: Omit<ProductSupplierLink, "id" | "productId" | "productName" | "itemType" | "supplierName"> & {
    id?: string;
  },
): Promise<ProductSupplierLink> => {
  const linkId = payload.id
    ? String(payload.id)
    : publicIdWith("PSS");
  const saved = await rpcMutation<ProductSupplierLink>(
    api.productSuppliers.upsertProductSupplier,
    {
      id: linkId,
      productId,
      supplierId: payload.supplierId,
      supplierSku: payload.supplierSku,
      costPrice: payload.costPrice,
      leadTimeDays: payload.leadTimeDays,
      minimumOrderQty: payload.minimumOrderQty,
      isPrimary: payload.isPrimary,
      notes: payload.notes || undefined,
    },
  );
  return saved;
};

export const removeProductSupplier = async (
  productId: string,
  linkId: string,
): Promise<void> => {
  await rpcMutation(api.productSuppliers.deleteProductSupplier, {
    productId,
    linkId,
  });
};

export const saveBundleComponent = async (
  productId: string,
  payload: Omit<ProductBundleComponent, "id" | "childProductName" | "childProductType"> & {
    id?: string;
  },
): Promise<ProductBundleComponent> => {
  const componentId = payload.id
    ? String(payload.id)
    : publicIdWith("PBC");
  const saved = await rpcMutation<ProductBundleComponent>(
    api.productBundles.upsertBundleComponent,
    {
      id: componentId,
      productId,
      childProductId: payload.childProductId,
      quantityRequired: payload.quantityRequired,
      notes: payload.notes || undefined,
    },
  );
  return saved;
};

export const removeBundleComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  await rpcMutation(api.productBundles.deleteBundleComponent, {
    productId,
    componentId,
  });
};
