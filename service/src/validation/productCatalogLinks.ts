// Argument schemas for service/src/routes/productCatalogLinks.ts — derived
// from every `args.*` read in the handlers (productComponents / productBundles
// / productSuppliers modules). Types/bounds only; the handler keeps its own
// product/inventory/supplier lookup errors, bundle rules (no self/nested
// bundles, quantity > 0), and single-primary supplier logic.
import {
  idArg,
  mediumText,
  money,
  mutationBase,
  notesText,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";
import type { RpcTable } from "../routes/types";

const productIdArgs = z.object({ productId: idArg }).passthrough();

const upsertProductComponent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    productId: idArg,
    inventoryItemId: idArg,
    quantityRequired: quantity.optional().nullable(),
    unitCost: money.optional().nullable(),
    wastePercent: quantity.optional().nullable(),
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

const upsertBundleComponent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    productId: idArg,
    childProductId: idArg,
    quantityRequired: quantity.optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough();

const upsertProductSupplier = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    productId: idArg,
    supplierId: idArg,
    supplierSku: shortText.optional().nullable(),
    costPrice: money.optional().nullable(),
    // leadTimeDays / minimumOrderQty are double-precision columns written
    // as-is (`?? null`), so number-typed with sane bounds is the fix here.
    leadTimeDays: quantity.optional().nullable(),
    minimumOrderQty: quantity.optional().nullable(),
    isPrimary: z.boolean().optional().nullable(),
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

export const productCatalogLinksSchemas = {
  "productComponents.listProductComponents": productIdArgs,
  "productComponents.upsertProductComponent": upsertProductComponent,
  "productComponents.deleteProductComponent": z
    .object({ ...mutationBase, productId: idArg, componentId: idArg })
    .passthrough(),
  "productBundles.listBundleComponents": productIdArgs,
  "productBundles.upsertBundleComponent": upsertBundleComponent,
  "productBundles.deleteBundleComponent": z
    .object({ ...mutationBase, productId: idArg, componentId: idArg })
    .passthrough(),
  "productSuppliers.listProductSuppliers": productIdArgs,
  "productSuppliers.listSupplierProducts": z
    .object({ supplierId: idArg })
    .passthrough(),
  "productSuppliers.upsertProductSupplier": upsertProductSupplier,
  "productSuppliers.deleteProductSupplier": z
    .object({ ...mutationBase, productId: idArg, linkId: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
