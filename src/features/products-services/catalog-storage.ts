import type { EnumValue } from "@/shared/vocabulary";
import type { CATALOG_ITEM_TYPES } from "@/shared/vocabularies";
import { rpcMutation } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api, type RpcResult } from "@/lib/rpc-api";

export type ProductServiceItemType = EnumValue<typeof CATALOG_ITEM_TYPES>;

/** A starter or own template as catalog.listTemplates returns it. */
export type ProductServiceTemplate = RpcResult<"catalog.listTemplates">[number];

/** A catalog item as catalog.listCatalogItems returns it. */
export type StoreCatalogItem = RpcResult<"catalog.listCatalogItems">[number];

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

/** The fields a catalog save sends. */
type CatalogItemFields = Pick<
  StoreCatalogItem,
  | "id"
  | "templateId"
  | "customName"
  | "defaultPrice"
  | "vatRate"
  | "taxGroupId"
  | "itemType"
  | "unitLabel"
  | "notes"
  | "isActive"
  | "isAppointmentTopic"
  | "appointmentDurationMinutes"
  | "bookableOnline"
  | "isMadeInHouse"
>;

function buildLocalCatalogItem(
  payload: CatalogItemCreatePayload,
  id: string,
): CatalogItemFields {
  const template = payload.template;
  const manualTemplate = payload.manualTemplate;
  const itemType = payload.itemType ?? manualTemplate?.itemType ?? template?.itemType ?? "product";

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
    isMadeInHouse: Boolean(payload.isMadeInHouse),
  };
}

function buildCatalogMutationArgs(item: CatalogItemFields) {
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
  item: CatalogItemFields,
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
) => {
  const item = buildLocalCatalogItem(
    payload,
    payload.id ?? publicIdWith("PSV"),
  );
  const saved = await rpcMutation(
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
) => {
  const item: CatalogItemFields = {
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
  };
  const saved = await rpcMutation(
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
  const saved = await rpcMutation(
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
  await rpcMutation(api.productComponents.deleteProductComponent, { productId, componentId });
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
  const saved = await rpcMutation(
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
  const saved = await rpcMutation(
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
