import { and, eq, isNull, sql } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  inventoryItems,
  inventorySuppliers,
  productInventoryComponents,
  productsServices,
  productServiceBundleComponents,
  productServiceSuppliers,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Product = typeof productsServices.$inferSelect;
type InvItem = typeof inventoryItems.$inferSelect;
type Component = typeof productInventoryComponents.$inferSelect;
type BundleLink = typeof productServiceBundleComponents.$inferSelect;
type SupplierLink = typeof productServiceSuppliers.$inferSelect;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const exists = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1)
    .then((r) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) =>
  allocatePublicId(name, (c) => exists(db, table, orgId, c));

async function getProduct(db: Db, orgId: string, pid: string): Promise<Product | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getInvItem(db: Db, orgId: string, pid: string): Promise<InvItem | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), eq(inventoryItems.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getSupplier(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.organizationId, orgId), eq(inventorySuppliers.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getRowByPublicId<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, orgId: string, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}

async function getAnyRowByPublicId<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, orgId: string, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return rows[0] ? (rows[0] as T) : null;
}

async function bumpProductParent(db: Db, orgId: string, product: Product, userId: string, now: number) {
  const rows = await db.update(productsServices).set({ updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productsServices.version) }).where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, product.publicId), eq(productsServices.version, product.version), isNull(productsServices.deletedAt))).returning();
  return resolveConditionalWrite({ updated: rows, expectedVersion: product.version, loadCurrent: () => getProduct(db, orgId, product.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
}

function assertComponentsEditable(p: Product) {
  if (p.linkedInventoryItemId) throw new HttpError(409, "Inventory-managed catalog items cannot define components here");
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
    unit: inv.unitOfMeasure ?? "τεμ.",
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
  const orgId = session.organizationId;
  const product = await getProduct(db, orgId, String(args.productId));
  if (!product) throw new HttpError(404, "Product not found");
  assertComponentsEditable(product);
  const comps = (await db.select().from(productInventoryComponents)
    .where(and(eq(productInventoryComponents.organizationId, orgId), eq(productInventoryComponents.productServiceId, product.publicId))))
    .filter((c) => c.deletedAt == null)
    .sort((l, r) => l.publicId.localeCompare(r.publicId));
  const mapped = [];
  for (const c of comps) {
    const inv = await getInvItem(db, orgId, c.inventoryItemId);
    if (!inv) continue;
    mapped.push(mapComponent(c, inv));
  }
  return {
    productId: String(args.productId),
    components: mapped,
    totalComponentCost: mapped.reduce((s, c) => s + (c.totalCost ?? 0), 0),
  };
};

const upsertProductComponent: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "productComponents.upsertProductComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "products_services", publicId: String(args.productId) }, { table: "inventory_items", publicId: String(args.inventoryItemId) }, ...(args.id ? [{ table: "product_inventory_components", publicId: String(args.id) }] : [])]);
      const product = await getProduct(tx, orgId, String(args.productId));
      if (!product) throw new HttpError(404, "Product not found");
      assertComponentsEditable(product);
      const inv = await getInvItem(tx, orgId, String(args.inventoryItemId));
      if (!inv) throw new HttpError(404, "Inventory item not found");
      const all = await tx.select().from(productInventoryComponents).where(and(eq(productInventoryComponents.organizationId, orgId), eq(productInventoryComponents.productServiceId, product.publicId)));
      let target = args.id ? await getAnyRowByPublicId<Component>(tx, productInventoryComponents, orgId, String(args.id)) : all.find((row) => row.deletedAt == null && row.inventoryItemId === inv.publicId) ?? null;
      if (target && target.productServiceId !== product.publicId) throw new HttpError(404, "Component not found");
      const now = Date.now();
      const payload = { inventoryItemId: inv.publicId, quantityRequired: Number(args.quantityRequired ?? 0), unitCost: args.unitCost ?? Number(inv.costPrice ?? 0), wastagePercent: args.wastePercent ?? 0, notes: toOptionalString(args.notes) };
      const publicId = target?.publicId ?? (args.id ? normalizePublicId(String(args.id)) : await alloc(tx, productInventoryComponents, "productInventoryComponents", orgId));
      let saved: Component;
      if (target) {
        const rows = await tx.update(productInventoryComponents).set({ ...payload, ...(args.syncId ? { syncId: args.syncId } : {}), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productInventoryComponents.version) }).where(and(eq(productInventoryComponents.organizationId, orgId), eq(productInventoryComponents.publicId, publicId), eq(productInventoryComponents.version, expectedVersion ?? target.version), isNull(productInventoryComponents.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? target.version, loadCurrent: () => getAnyRowByPublicId<Component>(tx, productInventoryComponents, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(productInventoryComponents).values({ organizationId: orgId, publicId, productServiceId: product.publicId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload });
        saved = (await getRowByPublicId<Component>(tx, productInventoryComponents, orgId, publicId))!;
      }
      await bumpProductParent(tx, orgId, product, userId, now);
      await logEntityActivity({ db: tx, session, args }, target ? { action: "update", entityType: "product_component", before: target, after: saved } : { action: "create", entityType: "product_component", before: null, after: saved });
      const result = mapComponent(saved, inv);
      return { result, touchedSyncIds: [String(saved.syncId ?? saved.publicId), String(product.syncId ?? product.publicId)], entityKinds: ["productInventoryComponents", "productsServices"] };
    },
  );
};

const deleteProductComponent: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "productComponents.deleteProductComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "products_services", publicId: String(args.productId) }, { table: "product_inventory_components", publicId: String(args.componentId) }]);
      const product = await getProduct(tx, orgId, String(args.productId));
      if (!product) throw new HttpError(404, "Product not found");
      assertComponentsEditable(product);
      const comp = await getAnyRowByPublicId<Component>(tx, productInventoryComponents, orgId, String(args.componentId));
      if (!comp || comp.productServiceId !== product.publicId) throw new HttpError(404, "Component not found");
      const result = { success: true };
      if (comp.deletedAt != null) return { result, touchedSyncIds: [String(comp.syncId ?? comp.publicId)], entityKinds: ["productInventoryComponents"] };
      const now = Date.now();
      const rows = await tx.update(productInventoryComponents).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productInventoryComponents.version) }).where(and(eq(productInventoryComponents.organizationId, orgId), eq(productInventoryComponents.publicId, comp.publicId), eq(productInventoryComponents.version, expectedVersion ?? comp.version), isNull(productInventoryComponents.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? comp.version, loadCurrent: () => getAnyRowByPublicId<Component>(tx, productInventoryComponents, orgId, comp.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await bumpProductParent(tx, orgId, product, userId, now);
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "product_component", before: comp, after: null });
      return { result, touchedSyncIds: [String(comp.syncId ?? comp.publicId), String(product.syncId ?? product.publicId)], entityKinds: ["productInventoryComponents", "productsServices"] };
    },
  );
};

const getProductComponentCost: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const product = await getProduct(db, orgId, String(args.productId));
  if (!product) throw new HttpError(404, "Product not found");
  assertComponentsEditable(product);
  const comps = (await db.select().from(productInventoryComponents)
    .where(and(eq(productInventoryComponents.organizationId, orgId), eq(productInventoryComponents.productServiceId, product.publicId))))
    .filter((c) => c.deletedAt == null);
  const mapped = [];
  for (const c of comps) {
    const inv = await getInvItem(db, orgId, c.inventoryItemId);
    if (!inv) continue;
    mapped.push(mapComponent(c, inv));
  }
  return {
    productId: String(args.productId),
    productName: product.customName || product.templateName || "",
    componentCount: mapped.length,
    totalComponentCost: mapped.reduce((s, c) => s + (c.totalCost ?? 0), 0),
  };
};

const getInventoryItemUsage: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const inv = await getInvItem(db, orgId, String(args.itemId));
  if (!inv) throw new HttpError(404, "Inventory item not found");
  const links = (await db.select().from(productInventoryComponents)
    .where(and(eq(productInventoryComponents.organizationId, orgId), eq(productInventoryComponents.inventoryItemId, inv.publicId))))
    .filter((l) => l.deletedAt == null);
  const used = [];
  for (const l of links) {
    const product = await getProduct(db, orgId, l.productServiceId);
    if (!product) continue;
    used.push({
      productId: product.publicId,
      productName: product.customName || product.templateName || "",
      quantityRequired: Number(l.quantityRequired ?? 0),
      unitCost: Number(l.unitCost ?? inv.costPrice ?? 0),
      wastePercent: Number(l.wastagePercent ?? 0),
    });
  }
  return {
    inventoryItemId: String(args.itemId),
    inventoryItemName: inv.itemName,
    usedInProducts: used.sort((l, r) => String(l.productName).localeCompare(String(r.productName))),
  };
};

// ── bundle components ───────────────────────────────────────────────────────

async function mapBundleLink(db: Db, orgId: string, link: BundleLink) {
  const child = await getProduct(db, orgId, link.childProductServiceId);
  return {
    id: link.publicId,
    childProductId: child?.publicId ?? "",
    childProductName: child?.customName ?? "",
    childProductType: child?.itemType ?? "product",
    childManagedFromInventory: Boolean(child?.linkedInventoryItemId),
    childIsMadeInHouse: Boolean(child?.isMadeInHouse),
    quantityRequired: Number(link.quantityRequired ?? 0),
    notes: link.notes ?? undefined,
  };
}

const listBundleComponents: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const product = await getProduct(db, orgId, String(args.productId));
  if (!product) throw new HttpError(404, "Catalog item not found");
  const links = (await db.select().from(productServiceBundleComponents)
    .where(and(eq(productServiceBundleComponents.organizationId, orgId), eq(productServiceBundleComponents.parentProductServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapBundleLink(db, orgId, l)));
};

const upsertBundleComponent: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const quantityRequired = Number(args.quantityRequired ?? 0);
  if (!Number.isFinite(quantityRequired) || quantityRequired <= 0) {
    throw new HttpError(400, "Bundle item quantity must be greater than zero");
  }
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "productBundles.upsertBundleComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "products_services", publicId: String(args.productId) }, { table: "products_services", publicId: String(args.childProductId) }, ...(args.id ? [{ table: "product_service_bundle_components", publicId: String(args.id) }] : [])]);
      const product = await getProduct(tx, orgId, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      if (product.linkedInventoryItemId) throw new HttpError(409, "Inventory-managed catalog items cannot define bundle items");
      if (product.itemType !== "bundle") throw new HttpError(409, "Only bundle catalog items can define bundle items");
      const child = await getProduct(tx, orgId, String(args.childProductId));
      if (!child) throw new HttpError(404, "Child product not found");
      if (child.publicId === product.publicId) throw new HttpError(409, "A bundle cannot include itself");
      if (child.itemType === "bundle") throw new HttpError(409, "Nested bundles are not supported yet");
      const all = await tx.select().from(productServiceBundleComponents).where(and(eq(productServiceBundleComponents.organizationId, orgId), eq(productServiceBundleComponents.parentProductServiceId, product.publicId)));
      const target = args.id ? await getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, orgId, String(args.id)) : all.find((row) => row.deletedAt == null && row.childProductServiceId === child.publicId) ?? null;
      if (target && target.parentProductServiceId !== product.publicId) throw new HttpError(404, "Bundle item not found");
      const now = Date.now();
      const payload = { parentProductServiceId: product.publicId, childProductServiceId: child.publicId, quantityRequired, notes: toOptionalString(args.notes) };
      const publicId = target?.publicId ?? (args.id ? normalizePublicId(String(args.id)) : await alloc(tx, productServiceBundleComponents, "productServiceBundleComponents", orgId));
      let saved: BundleLink;
      if (target) {
        const rows = await tx.update(productServiceBundleComponents).set({ ...payload, ...(args.syncId ? { syncId: args.syncId } : {}), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productServiceBundleComponents.version) }).where(and(eq(productServiceBundleComponents.organizationId, orgId), eq(productServiceBundleComponents.publicId, publicId), eq(productServiceBundleComponents.version, expectedVersion ?? target.version), isNull(productServiceBundleComponents.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? target.version, loadCurrent: () => getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(productServiceBundleComponents).values({ organizationId: orgId, publicId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload });
        saved = (await getRowByPublicId<BundleLink>(tx, productServiceBundleComponents, orgId, publicId))!;
      }
      await bumpProductParent(tx, orgId, product, userId, now);
      await logEntityActivity({ db: tx, session, args }, target ? { action: "update", entityType: "bundle_component", before: target, after: saved } : { action: "create", entityType: "bundle_component", before: null, after: saved });
      const result = await mapBundleLink(tx, orgId, saved);
      return { result, touchedSyncIds: [String(saved.syncId ?? saved.publicId), String(product.syncId ?? product.publicId)], entityKinds: ["productServiceBundleComponents", "productsServices"] };
    },
  );
};

const deleteBundleComponent: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "productBundles.deleteBundleComponent", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "products_services", publicId: String(args.productId) }, { table: "product_service_bundle_components", publicId: String(args.componentId) }]);
      const product = await getProduct(tx, orgId, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      const link = await getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, orgId, String(args.componentId));
      if (!link || link.parentProductServiceId !== product.publicId) throw new HttpError(404, "Bundle item not found");
      const result = { success: true };
      if (link.deletedAt != null) return { result, touchedSyncIds: [String(link.syncId ?? link.publicId)], entityKinds: ["productServiceBundleComponents"] };
      const now = Date.now();
      const rows = await tx.update(productServiceBundleComponents).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productServiceBundleComponents.version) }).where(and(eq(productServiceBundleComponents.organizationId, orgId), eq(productServiceBundleComponents.publicId, link.publicId), eq(productServiceBundleComponents.version, expectedVersion ?? link.version), isNull(productServiceBundleComponents.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? link.version, loadCurrent: () => getAnyRowByPublicId<BundleLink>(tx, productServiceBundleComponents, orgId, link.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await bumpProductParent(tx, orgId, product, userId, now);
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "bundle_component", before: link, after: null });
      return { result, touchedSyncIds: [String(link.syncId ?? link.publicId), String(product.syncId ?? product.publicId)], entityKinds: ["productServiceBundleComponents", "productsServices"] };
    },
  );
};

// ── product↔supplier links ──────────────────────────────────────────────────

async function mapSupplierLink(db: Db, orgId: string, link: SupplierLink) {
  const product = await getProduct(db, orgId, link.productServiceId);
  const supplier = await getSupplier(db, orgId, link.supplierId);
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
  const orgId = session.organizationId;
  const product = await getProduct(db, orgId, String(args.productId));
  if (!product) throw new HttpError(404, "Catalog item not found");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.organizationId, orgId), eq(productServiceSuppliers.productServiceId, product.publicId))))
    .filter((l) => l.deletedAt == null)
    .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false));
  return Promise.all(links.map((l) => mapSupplierLink(db, orgId, l)));
};

const listSupplierProducts: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const supplier = await getSupplier(db, orgId, String(args.supplierId));
  if (!supplier) throw new HttpError(404, "Supplier not found");
  const links = (await db.select().from(productServiceSuppliers)
    .where(and(eq(productServiceSuppliers.organizationId, orgId), eq(productServiceSuppliers.supplierId, supplier.publicId))))
    .filter((l) => l.deletedAt == null);
  return Promise.all(links.map((l) => mapSupplierLink(db, orgId, l)));
};

const upsertProductSupplier: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const isPrimary = Boolean(args.isPrimary);
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "productSuppliers.upsertProductSupplier", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "products_services", publicId: String(args.productId) }, { table: "inventory_suppliers", publicId: String(args.supplierId) }, { table: "product_service_suppliers:primary", publicId: String(args.productId) }, ...(args.id ? [{ table: "product_service_suppliers", publicId: String(args.id) }] : [])]);
      const product = await getProduct(tx, orgId, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      if (product.linkedInventoryItemId) throw new HttpError(409, "Inventory-managed catalog items are edited from inventory");
      const supplier = await getSupplier(tx, orgId, String(args.supplierId));
      if (!supplier) throw new HttpError(404, "Supplier not found");
      const all = await tx.select().from(productServiceSuppliers).where(and(eq(productServiceSuppliers.organizationId, orgId), eq(productServiceSuppliers.productServiceId, product.publicId)));
      const target = args.id ? await getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, orgId, String(args.id)) : all.find((row) => row.deletedAt == null && row.supplierId === supplier.publicId) ?? null;
      if (target && target.productServiceId !== product.publicId) throw new HttpError(404, "Supplier link not found");
      const now = Date.now();
      if (isPrimary) {
        await tx.update(productServiceSuppliers).set({ isPrimary: false, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productServiceSuppliers.version) }).where(and(eq(productServiceSuppliers.organizationId, orgId), eq(productServiceSuppliers.productServiceId, product.publicId), isNull(productServiceSuppliers.deletedAt), ...(target ? [sql`${productServiceSuppliers.publicId} <> ${target.publicId}`] : [])));
      }
      const payload = { productServiceId: product.publicId, supplierId: supplier.publicId, supplierSku: toOptionalString(args.supplierSku), costPrice: args.costPrice ?? null, leadTimeDays: args.leadTimeDays ?? null, minimumOrderQty: args.minimumOrderQty ?? null, isPrimary, notes: toOptionalString(args.notes) };
      const publicId = target?.publicId ?? (args.id ? normalizePublicId(String(args.id)) : await alloc(tx, productServiceSuppliers, "productServiceSuppliers", orgId));
      let saved: SupplierLink;
      if (target) {
        const rows = await tx.update(productServiceSuppliers).set({ ...payload, ...(args.syncId ? { syncId: args.syncId } : {}), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productServiceSuppliers.version) }).where(and(eq(productServiceSuppliers.organizationId, orgId), eq(productServiceSuppliers.publicId, publicId), eq(productServiceSuppliers.version, expectedVersion ?? target.version), isNull(productServiceSuppliers.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? target.version, loadCurrent: () => getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, isPrimary: record.isPrimary, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(productServiceSuppliers).values({ organizationId: orgId, publicId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload });
        saved = (await getRowByPublicId<SupplierLink>(tx, productServiceSuppliers, orgId, publicId))!;
      }
      await bumpProductParent(tx, orgId, product, userId, now);
      await logEntityActivity({ db: tx, session, args }, target ? { action: "update", entityType: "product_supplier", before: target, after: saved } : { action: "create", entityType: "product_supplier", before: null, after: saved });
      const result = await mapSupplierLink(tx, orgId, saved);
      return { result, touchedSyncIds: [String(saved.syncId ?? saved.publicId), String(product.syncId ?? product.publicId)], entityKinds: ["productServiceSuppliers", "productsServices"] };
    },
  );
};

const deleteProductSupplier: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "productSuppliers.deleteProductSupplier", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "products_services", publicId: String(args.productId) }, { table: "product_service_suppliers", publicId: String(args.linkId) }]);
      const product = await getProduct(tx, orgId, String(args.productId));
      if (!product) throw new HttpError(404, "Catalog item not found");
      const link = await getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, orgId, String(args.linkId));
      if (!link || link.productServiceId !== product.publicId) throw new HttpError(404, "Supplier link not found");
      const result = { success: true };
      if (link.deletedAt != null) return { result, touchedSyncIds: [String(link.syncId ?? link.publicId)], entityKinds: ["productServiceSuppliers"] };
      const now = Date.now();
      const rows = await tx.update(productServiceSuppliers).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(productServiceSuppliers.version) }).where(and(eq(productServiceSuppliers.organizationId, orgId), eq(productServiceSuppliers.publicId, link.publicId), eq(productServiceSuppliers.version, expectedVersion ?? link.version), isNull(productServiceSuppliers.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? link.version, loadCurrent: () => getAnyRowByPublicId<SupplierLink>(tx, productServiceSuppliers, orgId, link.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await bumpProductParent(tx, orgId, product, userId, now);
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "product_supplier", before: link, after: null });
      return { result, touchedSyncIds: [String(link.syncId ?? link.publicId), String(product.syncId ?? product.publicId)], entityKinds: ["productServiceSuppliers", "productsServices"] };
    },
  );
};

export const productCatalogLinkHandlers: Record<string, RpcHandler> = {
  "productComponents.listProductComponents": listProductComponents,
  "productComponents.upsertProductComponent": upsertProductComponent,
  "productComponents.deleteProductComponent": deleteProductComponent,
  "productComponents.getProductComponentCost": getProductComponentCost,
  "productComponents.getInventoryItemUsage": getInventoryItemUsage,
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
