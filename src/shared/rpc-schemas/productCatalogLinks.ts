// Types and bounds only; the handler keeps its own product/inventory/supplier
// lookup errors, bundle rules (no self/nested bundles, quantity > 0), and
// single-primary supplier logic.
import {
  idArg,
  mediumText,
  money,
  mutationBase,
  notesText,
  optionalIdArg,
  percent,
  quantity,
  supplierLinkFields,
  z,
} from "./common";
import type { RpcTable } from "../rpc-catalogue";

const productIdArgs = z.object({ productId: idArg });

const upsertProductComponent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    productId: idArg,
    inventoryItemId: idArg,
    quantityRequired: quantity.optional().nullable(),
    unitCost: money.optional().nullable(),
    wastePercent: percent.optional().nullable(),
    notes: mediumText.optional().nullable(),
  });

const upsertBundleComponent = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    productId: idArg,
    childProductId: idArg,
    quantityRequired: quantity.optional().nullable(),
    notes: notesText.optional().nullable(),
  });

const upsertProductSupplier = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    productId: idArg,
    ...supplierLinkFields,
    notes: mediumText.optional().nullable(),
  });

export const productCatalogLinksSchemas = {
  "productComponents.listProductComponents": productIdArgs,
  "productComponents.upsertProductComponent": upsertProductComponent,
  "productComponents.deleteProductComponent": z
    .object({ ...mutationBase, productId: idArg, componentId: idArg }),
  "productBundles.listBundleComponents": productIdArgs,
  "productBundles.upsertBundleComponent": upsertBundleComponent,
  "productBundles.deleteBundleComponent": z
    .object({ ...mutationBase, productId: idArg, componentId: idArg }),
  "productSuppliers.listProductSuppliers": productIdArgs,
  "productSuppliers.listSupplierProducts": z
    .object({ supplierId: idArg }),
  "productSuppliers.upsertProductSupplier": upsertProductSupplier,
  "productSuppliers.deleteProductSupplier": z
    .object({ ...mutationBase, productId: idArg, linkId: idArg }),
} satisfies RpcTable<z.ZodTypeAny>;
