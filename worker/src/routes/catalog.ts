import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { guardDeleteInTransaction } from "../lib/deleteGuard";
import { requireLocation, resolveRequiredLocation } from "./locationsPostgres";
import {
  customerSaleItemStockImpacts,
  customerSaleItems,
  inventoryItems,
  productInventoryComponents,
  productsServices,
  productServiceBundleComponents,
  productServiceSuppliers,
  productServiceTemplates,
} from "../db/schema";
import {
  getSectorByCategoryCode,
  inferItemTypeByCategoryCode,
  normalizeSectorCode,
} from "../lib/naceSectors";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Template = typeof productServiceTemplates.$inferSelect;
type Product = typeof productsServices.$inferSelect;

const VALID_ITEM_TYPES = new Set(["product", "service", "bundle"]);
const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();
const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : f;
};

function normalizeItemType(
  categoryCode: string | undefined,
  itemType: string | undefined,
): string {
  const inferred = inferItemTypeByCategoryCode(categoryCode);
  if (itemType && VALID_ITEM_TYPES.has(itemType)) return inferred || itemType;
  return inferred || "product";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function publicIdExists(db: Db, table: any, orgId: string, candidate: string) {
  const rows = await db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate))).limit(1);
  return rows.length > 0;
}
async function templateExists(db: Db, candidate: string) {
  const rows = await db.select({ id: productServiceTemplates.id }).from(productServiceTemplates)
    .where(eq(productServiceTemplates.publicId, candidate)).limit(1);
  return rows.length > 0;
}

async function getTemplate(db: Db, orgId: string, publicId: string): Promise<Template | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(productServiceTemplates)
    .where(eq(productServiceTemplates.publicId, norm)).limit(1);
  const t = rows[0];
  if (!t || t.deletedAt != null) return null;
  // Global seeds (organizationId NULL) are shared; custom templates belong to
  // exactly one org and are invisible to the rest.
  if (t.organizationId != null && t.organizationId !== orgId) return null;
  return t;
}
async function getProduct(db: Db, orgId: string, publicId: string): Promise<Product | null> {
  const product = await getProductAny(db, orgId, publicId);
  return product?.deletedAt == null ? product : null;
}
async function getProductAny(db: Db, orgId: string, publicId: string): Promise<Product | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getInvItem(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), eq(inventoryItems.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}

function mapTemplate(t: Template) {
  return {
    id: t.publicId,
    categoryCode: t.categoryCode,
    categoryLabel: t.categoryLabel,
    templateName: t.templateName,
    sectorCode: t.sectorCode ?? null,
    sectorLabel: t.sectorLabel ?? null,
    itemType: normalizeItemType(t.categoryCode, t.itemType ?? undefined),
    vatRate: Number(t.vatRate ?? 0),
    unitLabel: t.unitLabel ?? "τεμ.",
    description: t.description ?? undefined,
  };
}

async function mapProduct(db: Db, orgId: string, item: Product) {
  const linked = item.linkedInventoryItemId ? await getInvItem(db, orgId, item.linkedInventoryItemId) : null;
  const supplierLinks = (await db.select().from(productServiceSuppliers)
    .where(and(
      eq(productServiceSuppliers.organizationId, orgId),
      eq(productServiceSuppliers.productServiceId, item.publicId),
    ))).filter((l) => l.deletedAt == null);
  const itemType = normalizeItemType(item.categoryCode ?? undefined, item.itemType ?? undefined);
  const componentCount = itemType === "bundle"
    ? (await db.select({ id: productServiceBundleComponents.id }).from(productServiceBundleComponents)
        .where(and(
          eq(productServiceBundleComponents.organizationId, orgId),
          eq(productServiceBundleComponents.parentProductServiceId, item.publicId),
        )))
        .length
    : (await db.select().from(productInventoryComponents)
        .where(and(
          eq(productInventoryComponents.organizationId, orgId),
          eq(productInventoryComponents.productServiceId, item.publicId),
        )))
        .filter((c) => c.deletedAt == null).length;
  return {
    id: item.publicId,
    templateId: item.templatePublicId,
    customName: item.customName,
    defaultPrice: Number(item.defaultPrice ?? 0),
    vatRate: Number(item.vatRate ?? 0),
    itemType,
    unitLabel: item.unitLabel ?? "τεμ.",
    isActive: item.isActive !== false,
    isPotentialSale: item.isPotentialSale !== false,
    appointmentDurationMinutes: item.appointmentDurationMinutes ?? null,
    bookableOnline: item.bookableOnline === true,
    locationId: item.locationId ?? null,
    notes: item.notes ?? null,
    version: item.version,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt ?? item.createdAt),
    categoryCode: item.categoryCode ?? "",
    categoryLabel: item.categoryLabel ?? "",
    templateName: item.templateName ?? "",
    managedFromInventory: Boolean(item.linkedInventoryItemId),
    linkedInventoryItemId: linked ? linked.publicId : item.linkedInventoryItemPublicId ?? null,
    linkedInventoryItemName: linked ? linked.itemName : null,
    isMadeInHouse: Boolean(item.isMadeInHouse),
    supplierCount: supplierLinks.length,
    compositionType: itemType === "bundle" ? "bundle" : item.isMadeInHouse ? "inventory_components" : "none",
    componentCount,
  };
}

async function createManualTemplate(db: Db, orgId: string, mt: Record<string, any>) {
  const categoryCode = String(mt.categoryCode ?? "").trim();
  const categoryLabel = String(mt.categoryLabel ?? "").trim();
  const templateName = String(mt.templateName ?? "").trim();
  if (!categoryCode || !categoryLabel || !templateName) {
    throw new HttpError(400, "Manual template requires category code, label and name");
  }
  // Reuse an existing active template with the same (categoryCode,
  // templateName) — but only a global seed or this org's own custom template.
  // Matching another tenant's row here would silently share (and let this org
  // reference) their data.
  const candidates = await db.select().from(productServiceTemplates)
    .where(eq(productServiceTemplates.templateName, templateName));
  const dup = candidates.find(
    (t) =>
      t.deletedAt == null &&
      t.categoryCode === categoryCode &&
      (t.organizationId == null || t.organizationId === orgId),
  );
  if (dup) return dup;

  const sector = getSectorByCategoryCode(categoryCode);
  const publicId = await allocatePublicId("productServiceTemplates", (c) => templateExists(db, c));
  const now = Date.now();
  await db.insert(productServiceTemplates).values({
    publicId,
    organizationId: orgId,
    categoryCode,
    categoryLabel,
    templateName,
    sectorCode: sector?.code ?? null,
    sectorLabel: sector?.label ?? null,
    itemType: normalizeItemType(categoryCode, mt.itemType),
    vatRate: money(mt.vatRate, 24),
    unitLabel: toOptionalString(mt.unitLabel) ?? "τεμ.",
    description: toOptionalString(mt.description),
    isCustom: true,
    isActive: true,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  });
  const rows = await db.select().from(productServiceTemplates)
    .where(eq(productServiceTemplates.publicId, publicId)).limit(1);
  return rows[0]!;
}

// ── handlers ────────────────────────────────────────────────────────────────

const listTemplates: RpcHandler = async ({ db, session, args }) => {
  const q = String(args.query ?? "").trim().toLowerCase();
  const sector = normalizeSectorCode(args.sector) ?? undefined;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 2000);

  let templates = (await db.select().from(productServiceTemplates)).filter(
    (t) =>
      t.deletedAt == null &&
      t.isActive !== false &&
      t.isCustom !== true &&
      (t.organizationId == null || t.organizationId === session.organizationId),
  );
  if (args.type) {
    templates = templates.filter((t) => normalizeItemType(t.categoryCode, t.itemType ?? undefined) === args.type);
  }
  if (sector) {
    templates = templates.filter(
      (t) => (t.sectorCode ?? getSectorByCategoryCode(t.categoryCode)?.code) === sector,
    );
  }
  if (q) {
    templates = templates.filter((t) =>
      [t.templateName, t.categoryLabel, t.categoryCode].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  }
  return templates
    .sort((l, r) => l.categoryLabel.localeCompare(r.categoryLabel) || l.templateName.localeCompare(r.templateName))
    .slice(0, limit)
    .map(mapTemplate);
};

const listCatalogItems: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [items, supplierLinks, invComponents, bundleComponents, invItems] = await Promise.all([
    db.select().from(productsServices).where(eq(productsServices.organizationId, orgId)),
    db.select().from(productServiceSuppliers).where(eq(productServiceSuppliers.organizationId, orgId)),
    db.select().from(productInventoryComponents).where(eq(productInventoryComponents.organizationId, orgId)),
    db.select().from(productServiceBundleComponents).where(eq(productServiceBundleComponents.organizationId, orgId)),
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
  ]);
  const active = items
    .filter((i) => i.deletedAt == null)
    .sort((l, r) => {
      const la = l.isActive !== false ? 1 : 0;
      const ra = r.isActive !== false ? 1 : 0;
      return la !== ra ? ra - la : l.customName.localeCompare(r.customName);
    });
  const invByPublic = new Map(invItems.map((i) => [i.publicId, i]));
  const supCount = new Map<string, number>();
  // Buy/cost price per product: the PRIMARY supplier link wins, else the first
  // active supplier link, else (for inventory-managed items) the linked
  // inventory item's cost. Surfaced so sale/quote dialogs can show buy vs sell.
  const primaryCost = new Map<string, number>();
  const anySupplierCost = new Map<string, number>();
  for (const l of supplierLinks) {
    if (l.deletedAt != null) continue;
    supCount.set(l.productServiceId, (supCount.get(l.productServiceId) ?? 0) + 1);
    if (l.costPrice == null) continue;
    const cost = Number(l.costPrice);
    if (l.isPrimary) primaryCost.set(l.productServiceId, cost);
    if (!anySupplierCost.has(l.productServiceId)) anySupplierCost.set(l.productServiceId, cost);
  }
  const compCount = new Map<string, number>();
  for (const c of invComponents) if (c.deletedAt == null) compCount.set(c.productServiceId, (compCount.get(c.productServiceId) ?? 0) + 1);
  const bundleCount = new Map<string, number>();
  for (const c of bundleComponents) if (c.deletedAt == null) bundleCount.set(c.parentProductServiceId, (bundleCount.get(c.parentProductServiceId) ?? 0) + 1);

  return active.map((item) => {
    const linked = item.linkedInventoryItemId ? invByPublic.get(item.linkedInventoryItemId) : null;
    const itemType = normalizeItemType(item.categoryCode ?? undefined, item.itemType ?? undefined);
    return {
      id: item.publicId,
      templateId: item.templatePublicId,
      customName: item.customName,
      defaultPrice: Number(item.defaultPrice ?? 0),
      costPrice:
        primaryCost.get(item.publicId) ??
        anySupplierCost.get(item.publicId) ??
        (linked && linked.deletedAt == null && linked.costPrice != null
          ? Number(linked.costPrice)
          : null),
      vatRate: Number(item.vatRate ?? 0),
      itemType,
      unitLabel: item.unitLabel ?? "τεμ.",
      isActive: item.isActive !== false,
      isPotentialSale: item.isPotentialSale !== false,
      appointmentDurationMinutes: item.appointmentDurationMinutes ?? null,
      bookableOnline: item.bookableOnline === true,
      notes: item.notes ?? null,
      version: item.version,
      createdAt: iso(item.createdAt),
      updatedAt: iso(item.updatedAt ?? item.createdAt),
      categoryCode: item.categoryCode ?? "",
      categoryLabel: item.categoryLabel ?? "",
      templateName: item.templateName ?? "",
      managedFromInventory: Boolean(item.linkedInventoryItemId),
      linkedInventoryItemId: linked && linked.deletedAt == null ? linked.publicId : item.linkedInventoryItemPublicId ?? null,
      linkedInventoryItemName: linked && linked.deletedAt == null ? linked.itemName : null,
      isMadeInHouse: Boolean(item.isMadeInHouse),
      supplierCount: supCount.get(item.publicId) ?? 0,
      compositionType: itemType === "bundle" ? "bundle" : item.isMadeInHouse ? "inventory_components" : "none",
      componentCount: itemType === "bundle" ? bundleCount.get(item.publicId) ?? 0 : compCount.get(item.publicId) ?? 0,
    };
  });
};

const getCatalogItem: RpcHandler = async ({ db, session, args }) => {
  const item = await getProduct(db, session.organizationId, String(args.id));
  return item ? mapProduct(db, session.organizationId, item) : null;
};

const upsertCatalogItem: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const customName = String(args.customName ?? "").trim();
  if (!customName) throw new HttpError(400, "Name is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool,
      organizationId: orgId,
      operationName: "catalog.upsertCatalogItem",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      const manualTemplate = args.manualTemplate as Record<string, any> | undefined;
      const manualTemplateIdentity = manualTemplate
        ? `${String(manualTemplate.categoryCode ?? "").trim()}:${String(manualTemplate.templateName ?? "").trim()}`
        : null;
      if (manualTemplateIdentity) {
        await lockMutationResources(tx, [{
          table: "product_service_templates_manual",
          publicId: manualTemplateIdentity,
        }]);
      }

      let template: Template | null = null;
      if (manualTemplate) {
        template = await createManualTemplate(tx, orgId, manualTemplate);
      } else if (args.templateId !== undefined) {
        template = await getTemplate(tx, orgId, String(args.templateId));
      }
      if (!template || template.isActive === false) {
        throw new HttpError(404, "Template not found or inactive");
      }

      await lockMutationResources(tx, [
        {
          table: "products_services",
          publicId: args.id
            ? normalizePublicId(String(args.id))
            : String(args.syncId ?? args.clientMutationId),
        },
        {
          table: "products_services_template",
          publicId: `${orgId}:${template.publicId}`,
        },
      ]);
      const itemType = normalizeItemType(template.categoryCode, template.itemType ?? undefined);
      const now = Date.now();
      const providedLocationId =
        args.locationId != null && String(args.locationId).trim() !== ""
          ? await requireLocation(tx, orgId, args.locationId)
          : undefined;
      const payload = {
        templateId: template.publicId,
        templatePublicId: template.publicId,
        customName,
        defaultPrice: money(args.defaultPrice, 0),
        vatRate: money(args.vatRate, 0),
        itemType,
        unitLabel: toOptionalString(args.unitLabel) ?? template.unitLabel ?? "τεμ.",
        isActive: args.isActive === undefined ? true : Boolean(args.isActive),
        isPotentialSale: args.isPotentialSale === undefined ? true : Boolean(args.isPotentialSale),
        appointmentDurationMinutes:
          itemType === "service" && Number(args.appointmentDurationMinutes) >= 5
            ? Math.min(1440, Math.trunc(Number(args.appointmentDurationMinutes)))
            : null,
        bookableOnline: itemType === "service" && args.bookableOnline === true,
        isMadeInHouse: Boolean(args.isMadeInHouse),
        notes: toOptionalString(args.notes),
        categoryCode: template.categoryCode,
        categoryLabel: template.categoryLabel,
        templateName: template.templateName,
      };

      const existing = args.id
        ? await getProductAny(tx, orgId, String(args.id))
        : null;
      if (existing?.deletedAt != null) throw new HttpError(409, "Catalog item was deleted");

      let saved: Product;
      if (existing) {
        const updated = await tx.update(productsServices).set({
          ...payload,
          ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
          isPotentialSale: args.isPotentialSale === undefined ? existing.isPotentialSale ?? true : Boolean(args.isPotentialSale),
          linkedInventoryItemId: existing.linkedInventoryItemId,
          linkedInventoryItemPublicId: existing.linkedInventoryItemPublicId,
          ...(args.syncId ? { syncId: args.syncId } : {}),
          version: atomicVersionIncrement(productsServices.version),
          updatedAt: now,
          updatedByUserId: userId,
        }).where(and(
          eq(productsServices.organizationId, orgId),
          eq(productsServices.publicId, existing.publicId),
          isNull(productsServices.deletedAt),
          ...(expectedVersion == null ? [] : [eq(productsServices.version, expectedVersion)]),
        )).returning();
        saved = expectedVersion == null
          ? updated[0]!
          : await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => getProductAny(tx, orgId, existing.publicId),
              safeCurrent: (row) => ({
                id: row.publicId,
                customName: row.customName,
                templateId: row.templatePublicId,
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
      } else {
        const dups = await tx.select().from(productsServices).where(and(
          eq(productsServices.organizationId, orgId),
          eq(productsServices.templatePublicId, template.publicId),
          isNull(productsServices.deletedAt),
        ));
        if (dups.length > 0) throw new HttpError(409, "Template already added to catalog");

        const publicId = args.id
          ? normalizePublicId(String(args.id))
          : await allocatePublicId("productsServices", (candidate) =>
              publicIdExists(tx, productsServices, orgId, candidate));
        const inserted = await tx.insert(productsServices).values({
          organizationId: orgId,
          publicId,
          createdAt: now,
          locationId: providedLocationId ?? (await resolveRequiredLocation(tx, orgId, undefined)),
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
          ...payload,
        }).returning();
        saved = inserted[0]!;
      }

      const result = await mapProduct(tx, orgId, saved);
      await logEntityActivity(
        { db: tx, session, args },
        {
          action: existing ? "update" : "create",
          entityType: "product_service",
          before: existing,
          after: saved,
        },
      );
      return {
        result,
        touchedSyncIds: [String(saved.syncId ?? args.syncId ?? saved.publicId)],
        entityKinds: ["productsServices"],
      };
    });
  } finally {
    if (!pool) await activePool.end();
  }
};

const deleteCatalogItem: RpcHandler = async ({ session, args, pool, env }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool,
      organizationId: orgId,
      operationName: "catalog.deleteCatalogItem",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "products_services", publicId }]);
      const existing = await getProductAny(tx, orgId, publicId);
      if (!existing || existing.deletedAt != null) {
        if (existing && expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => getProductAny(tx, orgId, publicId),
            safeCurrent: (row) => ({
              id: row.publicId,
              customName: row.customName,
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        throw new HttpError(404, "Catalog item not found");
      }

      const now = Date.now();
      await guardDeleteInTransaction(
        tx,
        orgId,
        "product_service",
        publicId,
        args.cascade === true,
        { userId },
        now,
      );
      const updated = await tx.update(productsServices).set({
        deletedAt: now,
        deletedByUserId: userId,
        version: atomicVersionIncrement(productsServices.version),
        updatedAt: now,
        updatedByUserId: userId,
      }).where(and(
        eq(productsServices.organizationId, orgId),
        eq(productsServices.publicId, publicId),
        isNull(productsServices.deletedAt),
        ...(expectedVersion == null ? [] : [eq(productsServices.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => getProductAny(tx, orgId, publicId),
          safeCurrent: (row) => ({
            id: row.publicId,
            customName: row.customName,
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
      }
      const result = { success: true };
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "product_service", before: existing, after: null },
      );
      return {
        result,
        touchedSyncIds: [String(existing.syncId ?? args.syncId ?? publicId)],
        entityKinds: ["productsServices"],
      };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const catalogHandlers: Record<string, RpcHandler> = {
  "catalog.listTemplates": listTemplates,
  "catalog.listCatalogItems": listCatalogItems,
  "catalog.getCatalogItem": getCatalogItem,
  "catalog.upsertCatalogItem": upsertCatalogItem,
  "catalog.deleteCatalogItem": deleteCatalogItem,
};

export const catalogMutations = [
  "catalog.upsertCatalogItem",
  "catalog.deleteCatalogItem",
];
