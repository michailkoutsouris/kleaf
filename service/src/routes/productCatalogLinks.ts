// Catalog links on the business file: an item's inventory components, a
// bundle's items and an item's suppliers.
import { and, eq, isNull, sql } from "drizzle-orm";
import type { EntityType } from "../../../src/shared/entity-types";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, safeNormalizePublicId, type PublicIdTable } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { inventoryItems, inventorySuppliers, productInventoryComponents, productsServices, productServiceBundleComponents, productServiceSuppliers, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, softDelete, updateVersioned, type EntityTable, type HistoryCtx, recordNotFound, asEntered } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";
import { componentCost } from "../../../src/shared/margin";
import { roundMoney } from "../../../src/shared/rounding";
import { readSettings } from "../local/business-settings";

type Product = typeof productsServices.$inferSelect;
type InvItem = typeof inventoryItems.$inferSelect;
type Component = typeof productInventoryComponents.$inferSelect;
type BundleLink = typeof productServiceBundleComponents.$inferSelect;
type SupplierLink = typeof productServiceSuppliers.$inferSelect;

/**
 * An item's dialog saves its supplier links with it, so a link changed elsewhere
 * bumps the item's version and that save is refused. Components and bundle items
 * save on their own, also from inside that dialog, so they leave the item's version alone.
 */
const bumpItem = async <T extends EntityTable>(db: Db, kind: LinkKind<T>, product: Product) => {
  if (kind.savesWithItem) await updateVersioned(db, productsServices, product, undefined, {});
};

/** One kind of catalog item link: its table, its History type (which names it in a refusal) and the item it belongs to. */
type LinkKind<T extends EntityTable> = {
  table: T;
  entityType: EntityType;
  idTable: PublicIdTable;
  owner: (row: T["$inferSelect"]) => string;
  savesWithItem?: true;
};

const COMPONENT: LinkKind<typeof productInventoryComponents> = {
  table: productInventoryComponents, entityType: "product_component",
  idTable: "productInventoryComponents", owner: (row) => row.productServiceId,
};
const BUNDLE_ITEM: LinkKind<typeof productServiceBundleComponents> = {
  table: productServiceBundleComponents, entityType: "bundle_component",
  idTable: "productServiceBundleComponents", owner: (row) => row.parentProductServiceId,
};
const SUPPLIER_LINK: LinkKind<typeof productServiceSuppliers> = {
  table: productServiceSuppliers, entityType: "product_supplier",
  idTable: "productServiceSuppliers", owner: (row) => row.productServiceId, savesWithItem: true,
};

/** The link `id` names, which must belong to `product` (404 otherwise), or the item's live link `match` picks when no id came. */
async function findLink<T extends EntityTable>(
  db: Db,
  kind: LinkKind<T>,
  product: Product,
  id: unknown,
  match?: (row: T["$inferSelect"]) => boolean,
  expectedVersion?: number,
) {
  const row = id
    ? await findForUpsert(db, kind.table, id, expectedVersion)
    : ((await db.select().from(kind.table as SQLiteTable)) as T["$inferSelect"][]).find((r) => r.deletedAt == null && kind.owner(r) === product.publicId && match?.(r)) ?? null;
  if (row && kind.owner(row) !== product.publicId) throw recordNotFound(kind.entityType);
  return row as (T["$inferSelect"] & { publicId: string; version: number; deletedAt: number | null }) | null;
}

/** Saves a link of `product` (updating `target`, or creating one under the requested id) and logs it to History. */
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
    await ctx.db.insert(kind.table).values({ publicId, ...createStamp(now), ...payload } as never);
    saved = (await findLive(ctx.db, kind.table, publicId))!;
  }
  await bumpItem(ctx.db, kind, product);
  await logEntityActivity(ctx, target ? { action: "update", entityType: kind.entityType, before: target, after: saved } : { action: "create", entityType: kind.entityType, before: null, after: saved });
  return saved;
}

/** Deletes a link of `product` through the store (a repeated delete succeeds). */
async function deleteLink<T extends EntityTable>(ctx: HistoryCtx, kind: LinkKind<T>, product: Product, id: unknown, expectedVersion: number | undefined) {
  const row = await findByPublicId(ctx.db, kind.table, id);
  if (!row || kind.owner(row) !== product.publicId) throw recordNotFound(kind.entityType);
  const { deleted } = await softDelete(ctx, kind.table, { id, expectedVersion, entityType: kind.entityType });
  if (deleted) await bumpItem(ctx.db, kind, product);
  return { success: true };
}

type SupplierLinkInput = {
  supplierId: string;
  supplierSku?: string | null;
  costPrice?: number | null;
  leadTimeDays?: number | null;
  minimumOrderQty?: number | null;
  isPrimary?: boolean | null;
};

/**
 * The links an item's save sent replace its supplier links: one link per
 * supplier, the first preferred one stays preferred. Each changed, added or
 * removed link goes through History like a link saved on its own; an
 * unchanged one is left alone, so a save that touched nothing logs nothing.
 */
export async function replaceProductSuppliers(ctx: HistoryCtx, product: Product, sent: readonly SupplierLinkInput[]) {
  // A new link takes a fresh id, never the item's own.
  const linkCtx = { ...ctx, args: { ...ctx.args, id: undefined } };
  const live = await ctx.db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.productServiceId, product.publicId), isNull(productServiceSuppliers.deletedAt)));
  const { currency } = await readSettings(ctx.db);
  const current = async () => (await findLive(ctx.db, productsServices, product.publicId)) ?? product;
  const kept = new Set<string>();
  let primaryTaken = false;
  for (const input of sent) {
    const supplier = await findLive(ctx.db, inventorySuppliers, input.supplierId);
    if (!supplier) throw recordNotFound("inventory_supplier");
    if (kept.has(supplier.publicId)) continue;
    kept.add(supplier.publicId);
    const isPrimary: boolean = Boolean(input.isPrimary) && !primaryTaken;
    primaryTaken ||= isPrimary;
    const payload = {
      productServiceId: product.publicId,
      supplierId: supplier.publicId,
      supplierSku: toOptionalString(input.supplierSku),
      costPrice: input.costPrice == null ? null : roundMoney(input.costPrice, currency),
      leadTimeDays: input.leadTimeDays ?? null,
      minimumOrderQty: input.minimumOrderQty ?? null,
      isPrimary,
    };
    const target = live.find((link) => link.supplierId === supplier.publicId) ?? null;
    const unchanged = target
      && (target.supplierSku ?? null) === payload.supplierSku
      && (target.costPrice ?? null) === payload.costPrice
      && (target.leadTimeDays ?? null) === payload.leadTimeDays
      && (target.minimumOrderQty ?? null) === payload.minimumOrderQty
      && Boolean(target.isPrimary) === isPrimary;
    // Each link bumps the item's version, so each starts from the item as it is now.
    if (!unchanged) await saveLink(linkCtx, SUPPLIER_LINK, await current(), target, undefined, payload);
  }
  for (const link of live) {
    if (!kept.has(link.supplierId)) await deleteLink(linkCtx, SUPPLIER_LINK, await current(), link.publicId, undefined);
  }
}

function assertComponentsEditable(p: Product) {
  if (p.itemType !== "product") throw new HttpError(409, "Only direct product catalog items can define components");
}

function mapComponent(c: Component, inv: InvItem) {
  const quantityRequired = c.quantityRequired ?? 0;
  const unitCost = c.unitCost ?? inv.costPrice ?? 0;
  const wastePercent = c.wastePercent ?? 0;
  return {
    id: c.publicId,
    inventoryItemId: inv.publicId,
    sku: inv.sku,
    itemName: inv.name,
    unit: inv.unit ?? DEFAULT_UNIT,
    currentStock: inv.currentStock ?? 0,
    itemCostPrice: inv.costPrice ?? 0,
    quantityRequired,
    unitCost,
    wastePercent,
    notes: c.notes ?? undefined,
    totalCost: componentCost({ quantityRequired, unitCost, wastePercent }),
    version: c.version,
  };
}

const listProductComponents = defineHandler("productComponents.listProductComponents", async ({ db, args }) => {
  const product = await findLive(db, productsServices, args.productId);
  if (!product) throw recordNotFound("product_service");
  assertComponentsEditable(product);
  const comps = await db.select().from(productInventoryComponents)
    .where(and(eq(productInventoryComponents.productServiceId, product.publicId), isNull(productInventoryComponents.deletedAt)))
    .orderBy(asEntered);
  const mapped = [];
  for (const c of comps) {
    const inv = await findLive(db, inventoryItems, c.inventoryItemId);
    if (!inv) continue;
    mapped.push(mapComponent(c, inv));
  }
  const { currency } = await readSettings(db);
  return {
    productId: args.productId,
    components: mapped,
    totalComponentCost: roundMoney(mapped.reduce((s, c) => s + (c.totalCost ?? 0), 0), currency),
  };
});

const upsertProductComponent = defineHandler("productComponents.upsertProductComponent", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, args.productId);
      if (!product) throw recordNotFound("product_service");
      assertComponentsEditable(product);
      const inv = await findLive(tx, inventoryItems, args.inventoryItemId);
      if (!inv) throw recordNotFound("inventory_item");
      const { currency } = await readSettings(tx);
      const target = await findLink(tx, COMPONENT, product, args.id, (row) => row.inventoryItemId === inv.publicId, expectedVersion);
      const payload = { inventoryItemId: inv.publicId, quantityRequired: args.quantityRequired ?? 0, unitCost: roundMoney(args.unitCost ?? (inv.costPrice ?? 0), currency), wastePercent: args.wastePercent ?? 0, notes: toOptionalString(args.notes) };
      const saved = await saveLink({ db: tx, session, args }, COMPONENT, product, target, expectedVersion, { ...payload, productServiceId: product.publicId });
      const result = mapComponent(saved, inv);
      return { result};
    },
  );
});

const deleteProductComponent = defineHandler("productComponents.deleteProductComponent", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, args.productId);
      if (!product) throw recordNotFound("product_service");
      assertComponentsEditable(product);
      return { result: await deleteLink({ db: tx, session, args }, COMPONENT, product, args.componentId, expectedVersion) };
    },
  );
});

async function mapBundleLink(db: Db, link: BundleLink) {
  const child = await findLive(db, productsServices, link.childProductServiceId);
  return {
    id: link.publicId,
    childProductId: child?.publicId ?? "",
    childProductName: child?.customName ?? "",
    childProductType: child?.itemType ?? "product",
    childIsMadeInHouse: Boolean(child?.isMadeInHouse),
    quantityRequired: link.quantityRequired ?? 0,
    notes: link.notes ?? undefined,
    version: link.version,
  };
}

const listBundleComponents = defineHandler("productBundles.listBundleComponents", async ({ db, args }) => {
  const product = await findLive(db, productsServices, args.productId);
  if (!product) throw recordNotFound("product_service");
  const links = await db.select().from(productServiceBundleComponents)
    .where(and(eq(productServiceBundleComponents.parentProductServiceId, product.publicId), isNull(productServiceBundleComponents.deletedAt)))
    .orderBy(asEntered);
  return Promise.all(links.map((l) => mapBundleLink(db, l)));
});

const upsertBundleComponent = defineHandler("productBundles.upsertBundleComponent", async ({ pool, session, args }) => {
  const quantityRequired = args.quantityRequired ?? 0;
  if (quantityRequired <= 0) {
    throw new HttpError(400, "Bundle item quantity must be greater than zero");
  }
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, args.productId);
      if (!product) throw recordNotFound("product_service");
      if (product.itemType !== "bundle") throw new HttpError(409, "Only bundle catalog items can define bundle items");
      const child = await findLive(tx, productsServices, args.childProductId);
      if (!child) throw recordNotFound("product_service");
      if (child.publicId === product.publicId) throw new HttpError(409, "A bundle cannot include itself");
      if (child.itemType === "bundle") throw new HttpError(409, "Nested bundles are not supported yet");
      const target = await findLink(tx, BUNDLE_ITEM, product, args.id, (row) => row.childProductServiceId === child.publicId, expectedVersion);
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
      const product = await findLive(tx, productsServices, args.productId);
      if (!product) throw recordNotFound("product_service");
      return { result: await deleteLink({ db: tx, session, args }, BUNDLE_ITEM, product, args.componentId, expectedVersion) };
    },
  );
});

async function mapSupplierLink(db: Db, link: SupplierLink) {
  const product = await findLive(db, productsServices, link.productServiceId);
  const supplier = await findLive(db, inventorySuppliers, link.supplierId);
  return {
    id: link.publicId,
    productId: product?.publicId ?? "",
    productName: product?.customName ?? "",
    itemType: product?.itemType ?? "product",
    supplierId: supplier?.publicId ?? "",
    supplierName: supplier?.name ?? "",
    supplierSku: link.supplierSku ?? undefined,
    costPrice: link.costPrice ?? undefined,
    leadTimeDays: link.leadTimeDays ?? undefined,
    minimumOrderQty: link.minimumOrderQty ?? undefined,
    isPrimary: Boolean(link.isPrimary),
    notes: link.notes ?? undefined,
    version: link.version,
  };
}

const listProductSuppliers = defineHandler("productSuppliers.listProductSuppliers", async ({ db, args }) => {
  const product = await findLive(db, productsServices, args.productId);
  if (!product) throw recordNotFound("product_service");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.productServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null)
    .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false));
  return Promise.all(links.map((l) => mapSupplierLink(db, l)));
});

const listSupplierProducts = defineHandler("productSuppliers.listSupplierProducts", async ({ db, args }) => {
  const supplier = await findLive(db, inventorySuppliers, args.supplierId);
  if (!supplier) throw recordNotFound("inventory_supplier");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.supplierId, supplier.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapSupplierLink(db, l)));
});

const upsertProductSupplier = defineHandler("productSuppliers.upsertProductSupplier", async ({ pool, session, args }) => {
  const isPrimary = Boolean(args.isPrimary);
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const product = await findLive(tx, productsServices, args.productId);
      if (!product) throw recordNotFound("product_service");
      const supplier = await findLive(tx, inventorySuppliers, args.supplierId);
      if (!supplier) throw recordNotFound("inventory_supplier");
      const target = await findLink(tx, SUPPLIER_LINK, product, args.id, (row) => row.supplierId === supplier.publicId, expectedVersion);
      const now = Date.now();
      if (isPrimary) {
        await tx.update(productServiceSuppliers).set({ isPrimary: false, updatedAt: now, version: NEXT_VERSION }).where(and(eq(productServiceSuppliers.productServiceId, product.publicId), isNull(productServiceSuppliers.deletedAt), ...(target ? [sql`${productServiceSuppliers.publicId} <> ${target.publicId}`] : [])));
      }
      const { currency } = await readSettings(tx);
      const payload = { productServiceId: product.publicId, supplierId: supplier.publicId, supplierSku: toOptionalString(args.supplierSku), costPrice: args.costPrice == null ? null : roundMoney(args.costPrice, currency), leadTimeDays: args.leadTimeDays ?? null, minimumOrderQty: args.minimumOrderQty ?? null, isPrimary, notes: toOptionalString(args.notes) };
      const saved = await saveLink({ db: tx, session, args }, SUPPLIER_LINK, product, target, expectedVersion, payload);
      const result = await mapSupplierLink(tx, saved);
      return { result};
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
} satisfies RpcTable<RpcHandler>;
