// Catalog links on the business file: an item's inventory components, a
// bundle's items and an item's suppliers.
import { and, eq, isNull, sql } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, safeNormalizePublicId, type PublicIdTable } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import {
  inventoryItems,
  inventorySuppliers,
  productInventoryComponents,
  productsServices,
  productServiceBundleComponents,
  productServiceSuppliers,
} from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findLive, softDelete, updateVersioned, type EntityTable, type HistoryCtx } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";

type Product = typeof productsServices.$inferSelect;
type InvItem = typeof inventoryItems.$inferSelect;
type Component = typeof productInventoryComponents.$inferSelect;
type BundleLink = typeof productServiceBundleComponents.$inferSelect;
type SupplierLink = typeof productServiceSuppliers.$inferSelect;

/** A catalog item's change of its links bumps its own version, so an open item dialog sees it changed. */
const bumpProductParent = (db: Db, product: Product) => updateVersioned(db, productsServices, product, undefined, {});

/** One kind of catalog item link: its table, what it is called, its History type and the item it belongs to. */
type LinkKind<T extends EntityTable> = {
  table: T;
  what: string;
  entityType: string;
  idTable: PublicIdTable;
  owner: (row: T["$inferSelect"]) => string;
};

const COMPONENT: LinkKind<typeof productInventoryComponents> = {
  table: productInventoryComponents, what: "Component", entityType: "product_component",
  idTable: "productInventoryComponents", owner: (row) => row.productServiceId,
};
const BUNDLE_ITEM: LinkKind<typeof productServiceBundleComponents> = {
  table: productServiceBundleComponents, what: "Bundle item", entityType: "bundle_component",
  idTable: "productServiceBundleComponents", owner: (row) => row.parentProductServiceId,
};
const SUPPLIER_LINK: LinkKind<typeof productServiceSuppliers> = {
  table: productServiceSuppliers, what: "Supplier link", entityType: "product_supplier",
  idTable: "productServiceSuppliers", owner: (row) => row.productServiceId,
};

/** The link `id` names, which must belong to `product` (404 otherwise), or the item's live link `match` picks when no id came. */
async function findLink<T extends EntityTable>(db: Db, kind: LinkKind<T>, product: Product, id: unknown, match?: (row: T["$inferSelect"]) => boolean) {
  const row = id
    ? await findByPublicId(db, kind.table, id)
    : ((await db.select().from(kind.table as SQLiteTable)) as T["$inferSelect"][]).find((r) => r.deletedAt == null && kind.owner(r) === product.publicId && match?.(r)) ?? null;
  if (row && kind.owner(row) !== product.publicId) throw new HttpError(404, `${kind.what} not found`);
  return row as (T["$inferSelect"] & { publicId: string; version: number; deletedAt: number | null }) | null;
}

/** Saves a link of `product` (updating `target`, or creating one under the requested id), bumps the item and logs it to History. */
async function saveLink<T extends EntityTable>(
  ctx: HistoryCtx, kind: LinkKind<T>, product: Product,
  target: Awaited<ReturnType<typeof findLink<T>>>, expectedVersion: number | undefined, payload: Partial<T["$inferInsert"]>,
) {
  let saved;
  if (target) {
    saved = await updateVersioned(ctx.db, kind.table, target, expectedVersion, payload);
  } else {
    const now = Date.now();
    const publicId = safeNormalizePublicId(ctx.args.id) ?? allocatePublicId(ctx.db, kind.idTable);
    await ctx.db.insert(kind.table).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload } as never);
    saved = (await findLive(ctx.db, kind.table, publicId))!;
  }
  await bumpProductParent(ctx.db, product);
  await logEntityActivity(ctx, target ? { action: "update", entityType: kind.entityType, before: target, after: saved } : { action: "create", entityType: kind.entityType, before: null, after: saved });
  return saved;
}

/** Deletes a link of `product` through the store (a repeated delete succeeds), bumping the item when it did. */
async function deleteLink<T extends EntityTable>(ctx: HistoryCtx, kind: LinkKind<T>, product: Product, id: unknown, expectedVersion: number | undefined) {
  if (!(await findLink(ctx.db, kind, product, id))) throw new HttpError(404, `${kind.what} not found`);
  const { deleted } = await softDelete(ctx, kind.table, { id, expectedVersion, what: kind.what, entityType: kind.entityType });
  if (deleted) await bumpProductParent(ctx.db, product);
  return { success: true };
}

function assertComponentsEditable(p: Product) {
  if (p.itemType !== "product") throw new HttpError(409, "Only direct product catalog items can define components");
}

// ── inventory components ────────────────────────────────────────────────────

function mapComponent(c: Component, inv: InvItem) {
  const quantityRequired = Number(c.quantityRequired ?? 0);
  const unitCost = Number(c.unitCost ?? inv.costPrice ?? 0);
  const wastePercent = Number(c.wastagePercent ?? 0);
  return {
    id: c.publicId,
    inventoryItemId: inv.publicId,
    sku: inv.sku,
    itemName: inv.itemName,
    unit: inv.unitOfMeasure ?? DEFAULT_UNIT,
    currentStock: Number(inv.currentStock ?? 0),
    itemCostPrice: Number(inv.costPrice ?? 0),
    quantityRequired,
    unitCost,
    wastePercent,
    notes: c.notes ?? undefined,
    totalCost: quantityRequired * unitCost * (1 + wastePercent / 100),
  };
}

const listProductComponents = defineHandler("productComponents.listProductComponents", async ({ db, args }) => {
  const product = await findLive(db, productsServices, String(args.productId));
  if (!product) throw new HttpError(404, "Product not found");
  assertComponentsEditable(product);
  const comps = (await db.select().from(productInventoryComponents)
    .where(and(eq(productInventoryComponents.productServiceId, product.publicId))))
    .filter((c) => c.deletedAt == null)
    .sort((l, r) => l.publicId.localeCompare(r.publicId));
  const mapped = [];
  for (const c of comps) {
    const inv = await findLive(db, inventoryItems, c.inventoryItemId);
    if (!inv) continue;
    mapped.push(mapComponent(c, inv));
  }
  return {
    productId: String(args.productId),
    components: mapped,
    totalComponentCost: mapped.reduce((s, c) => s + (c.totalCost ?? 0), 0),
  };
});

const upsertProductComponent = defineHandler("productComponents.upsertProductComponent", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, String(args.productId));
      if (!product) throw new HttpError(404, "Product not found");
      assertComponentsEditable(product);
      const inv = await findLive(tx, inventoryItems, String(args.inventoryItemId));
      if (!inv) throw new HttpError(404, "Inventory item not found");
      const target = await findLink(tx, COMPONENT, product, args.id, (row) => row.inventoryItemId === inv.publicId);
      const payload = { inventoryItemId: inv.publicId, quantityRequired: Number(args.quantityRequired ?? 0), unitCost: args.unitCost ?? Number(inv.costPrice ?? 0), wastagePercent: args.wastePercent ?? 0, notes: toOptionalString(args.notes) };
      const saved = await saveLink({ db: tx, session, args }, COMPONENT, product, target, expectedVersion, { ...payload, productServiceId: product.publicId });
      const result = mapComponent(saved, inv);
      return { result};
    },
  );
});

const deleteProductComponent = defineHandler("productComponents.deleteProductComponent", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, String(args.productId));
      if (!product) throw new HttpError(404, "Product not found");
      assertComponentsEditable(product);
      return { result: await deleteLink({ db: tx, session, args }, COMPONENT, product, args.componentId, expectedVersion) };
    },
  );
});

// ── bundle components ───────────────────────────────────────────────────────

async function mapBundleLink(db: Db, link: BundleLink) {
  const child = await findLive(db, productsServices, link.childProductServiceId);
  return {
    id: link.publicId,
    childProductId: child?.publicId ?? "",
    childProductName: child?.customName ?? "",
    childProductType: child?.itemType ?? "product",
    childIsMadeInHouse: Boolean(child?.isMadeInHouse),
    quantityRequired: Number(link.quantityRequired ?? 0),
    notes: link.notes ?? undefined,
  };
}

const listBundleComponents = defineHandler("productBundles.listBundleComponents", async ({ db, args }) => {
  const product = await findLive(db, productsServices, String(args.productId));
  if (!product) throw new HttpError(404, "Catalog item not found");
  const links = (await db.select().from(productServiceBundleComponents)
    .where(and(eq(productServiceBundleComponents.parentProductServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapBundleLink(db, l)));
});

const upsertBundleComponent = defineHandler("productBundles.upsertBundleComponent", async ({ pool, session, args }) => {
  const quantityRequired = Number(args.quantityRequired ?? 0);
  if (!Number.isFinite(quantityRequired) || quantityRequired <= 0) {
    throw new HttpError(400, "Bundle item quantity must be greater than zero");
  }
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      if (product.itemType !== "bundle") throw new HttpError(409, "Only bundle catalog items can define bundle items");
      const child = await findLive(tx, productsServices, String(args.childProductId));
      if (!child) throw new HttpError(404, "Child product not found");
      if (child.publicId === product.publicId) throw new HttpError(409, "A bundle cannot include itself");
      if (child.itemType === "bundle") throw new HttpError(409, "Nested bundles are not supported yet");
      const target = await findLink(tx, BUNDLE_ITEM, product, args.id, (row) => row.childProductServiceId === child.publicId);
      const payload = { parentProductServiceId: product.publicId, childProductServiceId: child.publicId, quantityRequired, notes: toOptionalString(args.notes) };
      const saved = await saveLink({ db: tx, session, args }, BUNDLE_ITEM, product, target, expectedVersion, payload);
      const result = await mapBundleLink(tx, saved);
      return { result};
    },
  );
});

const deleteBundleComponent = defineHandler("productBundles.deleteBundleComponent", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      return { result: await deleteLink({ db: tx, session, args }, BUNDLE_ITEM, product, args.componentId, expectedVersion) };
    },
  );
});

// ── product↔supplier links ──────────────────────────────────────────────────

async function mapSupplierLink(db: Db, link: SupplierLink) {
  const product = await findLive(db, productsServices, link.productServiceId);
  const supplier = await findLive(db, inventorySuppliers, link.supplierId);
  return {
    id: link.publicId,
    productId: product?.publicId ?? "",
    productName: product?.customName ?? "",
    itemType: product?.itemType ?? "product",
    supplierId: supplier?.publicId ?? "",
    supplierName: supplier?.companyName ?? "",
    supplierSku: link.supplierSku ?? undefined,
    costPrice: link.costPrice ?? undefined,
    leadTimeDays: link.leadTimeDays ?? undefined,
    minimumOrderQty: link.minimumOrderQty ?? undefined,
    isPrimary: Boolean(link.isPrimary),
    notes: link.notes ?? undefined,
  };
}

const listProductSuppliers = defineHandler("productSuppliers.listProductSuppliers", async ({ db, args }) => {
  const product = await findLive(db, productsServices, String(args.productId));
  if (!product) throw new HttpError(404, "Catalog item not found");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.productServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null)
    .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false));
  return Promise.all(links.map((l) => mapSupplierLink(db, l)));
});

const listSupplierProducts = defineHandler("productSuppliers.listSupplierProducts", async ({ db, args }) => {
  const supplier = await findLive(db, inventorySuppliers, String(args.supplierId));
  if (!supplier) throw new HttpError(404, "Supplier not found");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.supplierId, supplier.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapSupplierLink(db, l)));
});

const upsertProductSupplier = defineHandler("productSuppliers.upsertProductSupplier", async ({ pool, session, args }) => {
  const isPrimary = Boolean(args.isPrimary);
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      const supplier = await findLive(tx, inventorySuppliers, String(args.supplierId));
      if (!supplier) throw new HttpError(404, "Supplier not found");
      const target = await findLink(tx, SUPPLIER_LINK, product, args.id, (row) => row.supplierId === supplier.publicId);
      const now = Date.now();
      if (isPrimary) {
        await tx.update(productServiceSuppliers).set({ isPrimary: false, updatedAt: now, version: NEXT_VERSION }).where(and(eq(productServiceSuppliers.productServiceId, product.publicId), isNull(productServiceSuppliers.deletedAt), ...(target ? [sql`${productServiceSuppliers.publicId} <> ${target.publicId}`] : [])));
      }
      const payload = { productServiceId: product.publicId, supplierId: supplier.publicId, supplierSku: toOptionalString(args.supplierSku), costPrice: args.costPrice ?? null, leadTimeDays: args.leadTimeDays ?? null, minimumOrderQty: args.minimumOrderQty ?? null, isPrimary, notes: toOptionalString(args.notes) };
      const saved = await saveLink({ db: tx, session, args }, SUPPLIER_LINK, product, target, expectedVersion, payload);
      const result = await mapSupplierLink(tx, saved);
      return { result};
    },
  );
});

const deleteProductSupplier = defineHandler("productSuppliers.deleteProductSupplier", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      return { result: await deleteLink({ db: tx, session, args }, SUPPLIER_LINK, product, args.linkId, expectedVersion) };
    },
  );
});

export const productCatalogLinkHandlers = {
  "productComponents.listProductComponents": listProductComponents,
  "productComponents.upsertProductComponent": upsertProductComponent,
  "productComponents.deleteProductComponent": deleteProductComponent,
  "productBundles.listBundleComponents": listBundleComponents,
  "productBundles.upsertBundleComponent": upsertBundleComponent,
  "productBundles.deleteBundleComponent": deleteBundleComponent,
  "productSuppliers.listProductSuppliers": listProductSuppliers,
  "productSuppliers.listSupplierProducts": listSupplierProducts,
  "productSuppliers.upsertProductSupplier": upsertProductSupplier,
  "productSuppliers.deleteProductSupplier": deleteProductSupplier,
} satisfies RpcTable<RpcHandler>;
