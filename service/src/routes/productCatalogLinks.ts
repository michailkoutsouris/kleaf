// Catalog links on the business file: an item's inventory components, a
// bundle's items and an item's suppliers.
import { and, eq, isNull, sql } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import {
  inventoryItems,
  inventorySuppliers,
  productInventoryComponents,
  productsServices,
  productServiceBundleComponents,
  productServiceSuppliers,
} from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler } from "./types";

type Product = typeof productsServices.$inferSelect;
type InvItem = typeof inventoryItems.$inferSelect;
type Component = typeof productInventoryComponents.$inferSelect;
type BundleLink = typeof productServiceBundleComponents.$inferSelect;
type SupplierLink = typeof productServiceSuppliers.$inferSelect;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const exists = (db: Db, table: any, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.publicId, c))).limit(1)
    .then((r) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any) =>
  allocatePublicId(name, (c) => exists(db, table, c));

async function getProduct(db: Db, pid: string): Promise<Product | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getInvItem(db: Db, pid: string): Promise<InvItem | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(inventoryItems)
    .where(and(eq(inventoryItems.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getSupplier(db: Db, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getRowByPublicId<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table)
    .where(and(eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}

async function getAnyRowByPublicId<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table)
    .where(and(eq(table.publicId, norm))).limit(1);
  return rows[0] ? (rows[0] as T) : null;
}

async function bumpProductParent(db: Db, product: Product, now: number) {
  const rows = await db.update(productsServices).set({ updatedAt: now, version: atomicVersionIncrement(productsServices.version) }).where(and(eq(productsServices.publicId, product.publicId), eq(productsServices.version, product.version), isNull(productsServices.deletedAt))).returning();
  return resolveConditionalWrite({ updated: rows, expectedVersion: product.version, loadCurrent: () => getProduct(db, product.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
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
    unit: inv.unitOfMeasure ?? "pcs",
    currentStock: Number(inv.currentStock ?? 0),
    itemCostPrice: Number(inv.costPrice ?? 0),
    quantityRequired,
    unitCost,
    wastePercent,
    notes: c.notes ?? undefined,
    totalCost: quantityRequired * unitCost * (1 + wastePercent / 100),
  };
}

const listProductComponents: RpcHandler = async ({ db, session, args }) => {
  const product = await getProduct(db, String(args.productId));
  if (!product) throw new HttpError(404, "Product not found");
  assertComponentsEditable(product);
  const comps = (await db.select().from(productInventoryComponents)
    .where(and(eq(productInventoryComponents.productServiceId, product.publicId))))
    .filter((c) => c.deletedAt == null)
    .sort((l, r) => l.publicId.localeCompare(r.publicId));
  const mapped = [];
  for (const c of comps) {
    const inv = await getInvItem(db, c.inventoryItemId);
    if (!inv) continue;
    mapped.push(mapComponent(c, inv));
  }
  return {
    productId: String(args.productId),
    components: mapped,
    totalComponentCost: mapped.reduce((s, c) => s + (c.totalCost ?? 0), 0),
  };
};

const upsertProductComponent: RpcHandler = async ({ pool, session, args }) => {
  return runMutation(
    { pool, operationName: "productComponents.upsertProductComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const product = await getProduct(tx, String(args.productId));
      if (!product) throw new HttpError(404, "Product not found");
      assertComponentsEditable(product);
      const inv = await getInvItem(tx, String(args.inventoryItemId));
      if (!inv) throw new HttpError(404, "Inventory item not found");
      const all = await tx.select().from(productInventoryComponents).where(and(eq(productInventoryComponents.productServiceId, product.publicId)));
      let target = args.id ? await getAnyRowByPublicId<Component>(tx, productInventoryComponents, String(args.id)) : all.find((row) => row.deletedAt == null && row.inventoryItemId === inv.publicId) ?? null;
      if (target && target.productServiceId !== product.publicId) throw new HttpError(404, "Component not found");
      const now = Date.now();
      const payload = { inventoryItemId: inv.publicId, quantityRequired: Number(args.quantityRequired ?? 0), unitCost: args.unitCost ?? Number(inv.costPrice ?? 0), wastagePercent: args.wastePercent ?? 0, notes: toOptionalString(args.notes) };
      const publicId = target?.publicId ?? (args.id ? normalizePublicId(String(args.id)) : await alloc(tx, productInventoryComponents, "productInventoryComponents"));
      let saved: Component;
      if (target) {
        const rows = await tx.update(productInventoryComponents).set({ ...payload, updatedAt: now, version: atomicVersionIncrement(productInventoryComponents.version) }).where(and(eq(productInventoryComponents.publicId, publicId), eq(productInventoryComponents.version, expectedVersion ?? target.version), isNull(productInventoryComponents.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? target.version, loadCurrent: () => getAnyRowByPublicId<Component>(tx, productInventoryComponents, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(productInventoryComponents).values({ publicId, productServiceId: product.publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload });
        saved = (await getRowByPublicId<Component>(tx, productInventoryComponents, publicId))!;
      }
      await bumpProductParent(tx, product, now);
      await logEntityActivity({ db: tx, session, args }, target ? { action: "update", entityType: "product_component", before: target, after: saved } : { action: "create", entityType: "product_component", before: null, after: saved });
      const result = mapComponent(saved, inv);
      return { result};
    },
  );
};

const deleteProductComponent: RpcHandler = async ({ pool, session, args }) => {
  return runMutation(
    { pool, operationName: "productComponents.deleteProductComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const product = await getProduct(tx, String(args.productId));
      if (!product) throw new HttpError(404, "Product not found");
      assertComponentsEditable(product);
      const comp = await getAnyRowByPublicId<Component>(tx, productInventoryComponents, String(args.componentId));
      if (!comp || comp.productServiceId !== product.publicId) throw new HttpError(404, "Component not found");
      const result = { success: true };
      if (comp.deletedAt != null) return { result};
      const now = Date.now();
      const rows = await tx.update(productInventoryComponents).set({ deletedAt: now, updatedAt: now, version: atomicVersionIncrement(productInventoryComponents.version) }).where(and(eq(productInventoryComponents.publicId, comp.publicId), eq(productInventoryComponents.version, expectedVersion ?? comp.version), isNull(productInventoryComponents.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? comp.version, loadCurrent: () => getAnyRowByPublicId<Component>(tx, productInventoryComponents, comp.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await bumpProductParent(tx, product, now);
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "product_component", before: comp, after: null });
      return { result};
    },
  );
};

// ── bundle components ───────────────────────────────────────────────────────

async function mapBundleLink(db: Db, link: BundleLink) {
  const child = await getProduct(db, link.childProductServiceId);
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

const listBundleComponents: RpcHandler = async ({ db, session, args }) => {
  const product = await getProduct(db, String(args.productId));
  if (!product) throw new HttpError(404, "Catalog item not found");
  const links = (await db.select().from(productServiceBundleComponents)
    .where(and(eq(productServiceBundleComponents.parentProductServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapBundleLink(db, l)));
};

const upsertBundleComponent: RpcHandler = async ({ pool, session, args }) => {
  const quantityRequired = Number(args.quantityRequired ?? 0);
  if (!Number.isFinite(quantityRequired) || quantityRequired <= 0) {
    throw new HttpError(400, "Bundle item quantity must be greater than zero");
  }
  return runMutation(
    { pool, operationName: "productBundles.upsertBundleComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const product = await getProduct(tx, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      if (product.itemType !== "bundle") throw new HttpError(409, "Only bundle catalog items can define bundle items");
      const child = await getProduct(tx, String(args.childProductId));
      if (!child) throw new HttpError(404, "Child product not found");
      if (child.publicId === product.publicId) throw new HttpError(409, "A bundle cannot include itself");
      if (child.itemType === "bundle") throw new HttpError(409, "Nested bundles are not supported yet");
      const all = await tx.select().from(productServiceBundleComponents).where(and(eq(productServiceBundleComponents.parentProductServiceId, product.publicId)));
      const target = args.id ? await getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, String(args.id)) : all.find((row) => row.deletedAt == null && row.childProductServiceId === child.publicId) ?? null;
      if (target && target.parentProductServiceId !== product.publicId) throw new HttpError(404, "Bundle item not found");
      const now = Date.now();
      const payload = { parentProductServiceId: product.publicId, childProductServiceId: child.publicId, quantityRequired, notes: toOptionalString(args.notes) };
      const publicId = target?.publicId ?? (args.id ? normalizePublicId(String(args.id)) : await alloc(tx, productServiceBundleComponents, "productServiceBundleComponents"));
      let saved: BundleLink;
      if (target) {
        const rows = await tx.update(productServiceBundleComponents).set({ ...payload, updatedAt: now, version: atomicVersionIncrement(productServiceBundleComponents.version) }).where(and(eq(productServiceBundleComponents.publicId, publicId), eq(productServiceBundleComponents.version, expectedVersion ?? target.version), isNull(productServiceBundleComponents.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? target.version, loadCurrent: () => getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(productServiceBundleComponents).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload });
        saved = (await getRowByPublicId<BundleLink>(tx, productServiceBundleComponents, publicId))!;
      }
      await bumpProductParent(tx, product, now);
      await logEntityActivity({ db: tx, session, args }, target ? { action: "update", entityType: "bundle_component", before: target, after: saved } : { action: "create", entityType: "bundle_component", before: null, after: saved });
      const result = await mapBundleLink(tx, saved);
      return { result};
    },
  );
};

const deleteBundleComponent: RpcHandler = async ({ pool, session, args }) => {
  return runMutation(
    { pool, operationName: "productBundles.deleteBundleComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const product = await getProduct(tx, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      const link = await getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, String(args.componentId));
      if (!link || link.parentProductServiceId !== product.publicId) throw new HttpError(404, "Bundle item not found");
      const result = { success: true };
      if (link.deletedAt != null) return { result};
      const now = Date.now();
      const rows = await tx.update(productServiceBundleComponents).set({ deletedAt: now, updatedAt: now, version: atomicVersionIncrement(productServiceBundleComponents.version) }).where(and(eq(productServiceBundleComponents.publicId, link.publicId), eq(productServiceBundleComponents.version, expectedVersion ?? link.version), isNull(productServiceBundleComponents.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? link.version, loadCurrent: () => getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, link.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await bumpProductParent(tx, product, now);
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "bundle_component", before: link, after: null });
      return { result};
    },
  );
};

// ── product↔supplier links ──────────────────────────────────────────────────

async function mapSupplierLink(db: Db, link: SupplierLink) {
  const product = await getProduct(db, link.productServiceId);
  const supplier = await getSupplier(db, link.supplierId);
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

const listProductSuppliers: RpcHandler = async ({ db, session, args }) => {
  const product = await getProduct(db, String(args.productId));
  if (!product) throw new HttpError(404, "Catalog item not found");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.productServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null)
    .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false));
  return Promise.all(links.map((l) => mapSupplierLink(db, l)));
};

const listSupplierProducts: RpcHandler = async ({ db, session, args }) => {
  const supplier = await getSupplier(db, String(args.supplierId));
  if (!supplier) throw new HttpError(404, "Supplier not found");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.supplierId, supplier.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapSupplierLink(db, l)));
};

const upsertProductSupplier: RpcHandler = async ({ pool, session, args }) => {
  const isPrimary = Boolean(args.isPrimary);
  return runMutation(
    { pool, operationName: "productSuppliers.upsertProductSupplier", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const product = await getProduct(tx, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      const supplier = await getSupplier(tx, String(args.supplierId));
      if (!supplier) throw new HttpError(404, "Supplier not found");
      const all = await tx.select().from(productServiceSuppliers).where(and(eq(productServiceSuppliers.productServiceId, product.publicId)));
      const target = args.id ? await getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, String(args.id)) : all.find((row) => row.deletedAt == null && row.supplierId === supplier.publicId) ?? null;
      if (target && target.productServiceId !== product.publicId) throw new HttpError(404, "Supplier link not found");
      const now = Date.now();
      if (isPrimary) {
        await tx.update(productServiceSuppliers).set({ isPrimary: false, updatedAt: now, version: atomicVersionIncrement(productServiceSuppliers.version) }).where(and(eq(productServiceSuppliers.productServiceId, product.publicId), isNull(productServiceSuppliers.deletedAt), ...(target ? [sql`${productServiceSuppliers.publicId} <> ${target.publicId}`] : [])));
      }
      const payload = { productServiceId: product.publicId, supplierId: supplier.publicId, supplierSku: toOptionalString(args.supplierSku), costPrice: args.costPrice ?? null, leadTimeDays: args.leadTimeDays ?? null, minimumOrderQty: args.minimumOrderQty ?? null, isPrimary, notes: toOptionalString(args.notes) };
      const publicId = target?.publicId ?? (args.id ? normalizePublicId(String(args.id)) : await alloc(tx, productServiceSuppliers, "productServiceSuppliers"));
      let saved: SupplierLink;
      if (target) {
        const rows = await tx.update(productServiceSuppliers).set({ ...payload, updatedAt: now, version: atomicVersionIncrement(productServiceSuppliers.version) }).where(and(eq(productServiceSuppliers.publicId, publicId), eq(productServiceSuppliers.version, expectedVersion ?? target.version), isNull(productServiceSuppliers.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? target.version, loadCurrent: () => getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, isPrimary: record.isPrimary, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(productServiceSuppliers).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload });
        saved = (await getRowByPublicId<SupplierLink>(tx, productServiceSuppliers, publicId))!;
      }
      await bumpProductParent(tx, product, now);
      await logEntityActivity({ db: tx, session, args }, target ? { action: "update", entityType: "product_supplier", before: target, after: saved } : { action: "create", entityType: "product_supplier", before: null, after: saved });
      const result = await mapSupplierLink(tx, saved);
      return { result};
    },
  );
};

const deleteProductSupplier: RpcHandler = async ({ pool, session, args }) => {
  return runMutation(
    { pool, operationName: "productSuppliers.deleteProductSupplier", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const product = await getProduct(tx, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      const link = await getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, String(args.linkId));
      if (!link || link.productServiceId !== product.publicId) throw new HttpError(404, "Supplier link not found");
      const result = { success: true };
      if (link.deletedAt != null) return { result};
      const now = Date.now();
      const rows = await tx.update(productServiceSuppliers).set({ deletedAt: now, updatedAt: now, version: atomicVersionIncrement(productServiceSuppliers.version) }).where(and(eq(productServiceSuppliers.publicId, link.publicId), eq(productServiceSuppliers.version, expectedVersion ?? link.version), isNull(productServiceSuppliers.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? link.version, loadCurrent: () => getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, link.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await bumpProductParent(tx, product, now);
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "product_supplier", before: link, after: null });
      return { result};
    },
  );
};

export const productCatalogLinkHandlers: Record<string, RpcHandler> = {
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
};

export const productCatalogLinkMutations = [
  "productComponents.upsertProductComponent",
  "productComponents.deleteProductComponent",
  "productBundles.upsertBundleComponent",
  "productBundles.deleteBundleComponent",
  "productSuppliers.upsertProductSupplier",
  "productSuppliers.deleteProductSupplier",
];
