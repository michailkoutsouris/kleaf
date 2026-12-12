import type { EnumValue } from "@/shared/vocabulary";
import type { CATALOG_ITEM_TYPES } from "@/shared/vocabularies";
import { rpcMutation } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";

export type ProductServiceItemType = EnumValue<typeof CATALOG_ITEM_TYPES>;

/** A starter or own template as catalog.listTemplates returns it. */
export type ProductServiceTemplate = RpcResult<"catalog.listTemplates">[number];

export type StoreCatalogItem = RpcResult<"catalog.listCatalogItems">[number];

/** What a catalog item save sends: the create payload as is, or an edit's patch. */
export type CatalogItemArgs = RpcArgs<"catalog.upsertCatalogItem">;

/** A product's supplier link, as productSuppliers.listProductSuppliers returns it. */
export type ProductSupplierLink = RpcResult<"productSuppliers.listProductSuppliers">[number];

/** A bundle's component, as productBundles.listBundleComponents returns it. */
export type ProductBundleComponent = RpcResult<"productBundles.listBundleComponents">[number];

/** A made-in-house product's stock component, as productComponents.listProductComponents returns it. */
export type ProductInventoryComponent = RpcResult<"productComponents.listProductComponents">["components"][number];

/** The saved item's fields an edit sends back as they are, unless its patch names them (the service saves every field). */
const EDIT_FIELDS = [
  "templateId",
  "customName",
  "defaultPrice",
  "vatRate",
  "taxGroupId",
  "itemType",
  "unitLabel",
  "notes",
  "isActive",
  "isAppointmentTopic",
  "appointmentDurationMinutes",
  "isMadeInHouse",
  "locationId",
] as const satisfies ReadonlyArray<keyof StoreCatalogItem & keyof CatalogItemArgs>;

export const createCatalogItem = (payload: CatalogItemArgs) =>
  rpcMutation(api.catalog.upsertCatalogItem, { ...payload, id: payload.id ?? publicIdWith("PSV") });

/**
 * Saves an edit of `existing` (the row the window holds). A field the patch
 * names wins even when empty, so a cleared field is saved cleared; one it
 * leaves out keeps the row's value.
 */
export const updateCatalogItem = (existing: StoreCatalogItem, patch: Partial<Omit<CatalogItemArgs, "id" | "expectedVersion">>) =>
  rpcMutation(api.catalog.upsertCatalogItem, {
    ...(Object.fromEntries(EDIT_FIELDS.map((key) => [key, existing[key]])) as Pick<CatalogItemArgs, (typeof EDIT_FIELDS)[number]>),
    ...patch,
    id: existing.id,
    // The version the edit started from: a newer save from another window refuses this one.
    expectedVersion: existing.version,
  });

export const deleteCatalogItem = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.catalog.deleteCatalogItem, { id, ...options });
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
  payload: Omit<RpcArgs<"productSuppliers.upsertProductSupplier">, "productId">,
): Promise<ProductSupplierLink> =>
  rpcMutation(api.productSuppliers.upsertProductSupplier, {
    ...payload,
    id: payload.id || publicIdWith("PSS"),
    productId,
    notes: payload.notes || undefined,
  });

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
  payload: Omit<RpcArgs<"productBundles.upsertBundleComponent">, "productId">,
): Promise<ProductBundleComponent> =>
  rpcMutation(api.productBundles.upsertBundleComponent, {
    ...payload,
    id: payload.id || publicIdWith("PBC"),
    productId,
    notes: payload.notes || undefined,
  });

export const removeBundleComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  await rpcMutation(api.productBundles.deleteBundleComponent, {
    productId,
    componentId,
  });
};
