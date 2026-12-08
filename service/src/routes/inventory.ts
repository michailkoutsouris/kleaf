// Inventory on the business file (ADR-0002): categories, items with their item
// suppliers and mandatory location, stock movements (with the serial or lot
// detail of tracked items, ./tracking.ts), transfers between locations, the
// low-stock list, stock counts and the count-due list.
import { and, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { businessToday } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { guardDelete } from "../local/deleteGuard";
import { checkImportRows as checkRows, FieldError, importAmount, runImport, type ImportRequest } from "../local/imports";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import {
  inventoryCategories,
  inventoryItems,
  inventoryItemSuppliers,
  inventoryStockCountItems,
  inventoryStockCounts,
  inventoryStockMovements,
  inventorySuppliers,
  locations,
  productsServices,
  roundTo,
  type InventoryItem as Item,
  type InventoryStockMovement as Movement,
} from "../local/schema";
import { HttpError } from "../session";
import { openingStockCells } from "../validation/inventory";
import { importLocationMatcher, requireLocation, resolveRequiredLocation } from "./locations";
import { requireTaxGroup } from "./settings";
import {
  applyTrackedDecrease,
  applyTrackedIncrease,
  itemTrackingMode,
  requestedDetail,
  transferTracked,
  type TrackingDetail,
} from "./tracking";
import type { LocalRpcHandler as RpcHandler } from "./types";

type Category = typeof inventoryCategories.$inferSelect;
type Count = typeof inventoryStockCounts.$inferSelect;
type CountItem = typeof inventoryStockCountItems.$inferSelect;

const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();

/** Whether a public id is already used in this table, for allocatePublicId. */
const publicIdTaken =
  (
    db: Db,
    table: typeof inventoryCategories | typeof inventoryItems | typeof inventoryItemSuppliers | typeof inventoryStockMovements,
    organizationId: string,
  ) =>
  async (candidate: string) =>
    (
      await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.organizationId, organizationId), eq(table.publicId, candidate)))
        .limit(1)
    ).length > 0;

async function getSupplier(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [s] = await db
    .select()
    .from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.organizationId, orgId), eq(inventorySuppliers.publicId, norm)))
    .limit(1);
  return s && s.deletedAt == null ? s : null;
}

async function getCategory(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [c] = await db
    .select()
    .from(inventoryCategories)
    .where(and(eq(inventoryCategories.organizationId, orgId), eq(inventoryCategories.publicId, norm)))
    .limit(1);
  return c && c.deletedAt == null ? c : null;
}

// ── categories ──────────────────────────────────────────────────────────────

function categoryResponse(c: Category, itemCount: number) {
  return {
    id: c.publicId,
    name: c.name,
    description: c.description ?? undefined,
    parentId: c.parentCategoryId ?? undefined,
    sortOrder: Number(c.sortOrder ?? 0),
    itemCount,
  };
}

const liveItems = (db: Db, orgId: string) =>
  db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), isNull(inventoryItems.deletedAt)));

async function mapCategory(db: Db, c: Category) {
  const items = await liveItems(db, c.organizationId);
  return categoryResponse(c, items.filter((i) => i.categoryId === c.publicId).length);
}

const listInventoryCategories: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [cats, items] = await Promise.all([
    db.select().from(inventoryCategories).where(eq(inventoryCategories.organizationId, orgId)),
    liveItems(db, orgId),
  ]);
  return cats
    .filter((c) => c.deletedAt == null)
    .map((c) => categoryResponse(c, items.filter((i) => i.categoryId === c.publicId).length))
    .sort((l, r) => (l.sortOrder !== r.sortOrder ? l.sortOrder - r.sortOrder : l.name.localeCompare(r.name)));
};

const upsertInventoryCategory: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Category name is required");
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.upsertInventoryCategory",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "serializable",
        versionPolicy: args.id ? "optional" : "not-applicable",
        externalEffects: "none",
      },
    },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      const parentId = args.parentId ? normalizePublicId(String(args.parentId)) : null;
      await lockMutationResources(tx, [
        { table: "inventory_categories", publicId: requestedId ?? String(args.syncId ?? args.clientMutationId) },
        ...(parentId ? [{ table: "inventory_categories", publicId: parentId }] : []),
      ]);
      const parent = parentId ? await getCategory(tx, organizationId, parentId) : null;
      if (parentId && !parent) throw new HttpError(404, "Parent category not found");
      if (requestedId && parent?.publicId === requestedId) {
        throw new HttpError(409, "A category cannot be its own parent");
      }
      const payload = {
        name,
        description: toOptionalString(args.description),
        parentCategoryId: parent?.publicId ?? null,
        sortOrder: Number(args.sortOrder ?? 0),
        isActive: true as const,
      };
      const existingCategory = requestedId ? await getCategory(tx, organizationId, requestedId) : null;
      const publicId =
        existingCategory?.publicId ??
        requestedId ??
        (await allocatePublicId("inventoryCategories", publicIdTaken(tx, inventoryCategories, organizationId)));
      if (existingCategory) {
        const updated = await tx
          .update(inventoryCategories)
          .set({
            ...payload,
            deletedAt: null,
            deletedByUserId: null,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            updatedAt: Date.now(),
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryCategories.version),
          })
          .where(
            and(
              eq(inventoryCategories.organizationId, organizationId),
              eq(inventoryCategories.id, existingCategory.id),
              isNull(inventoryCategories.deletedAt),
              ...(expectedVersion == null ? [] : [eq(inventoryCategories.version, expectedVersion)]),
            ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => getCategory(tx, organizationId, publicId),
            safeCurrent: (current) => ({ id: current.publicId, name: current.name, version: current.version }),
          });
        }
      } else {
        const now = Date.now();
        await tx.insert(inventoryCategories).values({
          organizationId,
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
          ...payload,
        });
      }
      const category = await getCategory(tx, organizationId, publicId);
      if (!category) throw new HttpError(500, "Category could not be saved");
      const result = await mapCategory(tx, category);
      await logEntityActivity(
        { db: tx, session, args },
        existingCategory
          ? { action: "update", entityType: "inventory_category", before: existingCategory, after: category }
          : { action: "create", entityType: "inventory_category", before: null, after: category },
      );
      return {
        result,
        touchedSyncIds: [String(category.syncId ?? args.syncId ?? category.publicId)],
        entityKinds: ["inventoryCategories"],
      };
    },
  );
};

const deleteInventoryCategory: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId, userId } = session;
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.deleteInventoryCategory",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "inventory_categories", publicId }]);
      const category = await getCategory(tx, organizationId, publicId);
      if (!category) throw new HttpError(404, "Category not found");
      const now = Date.now();
      guardDelete(tx, organizationId, "inventory_category", category.publicId, args.cascade === true, { userId }, now);
      const deleted = await tx
        .update(inventoryCategories)
        .set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryCategories.version),
        })
        .where(
          and(
            eq(inventoryCategories.organizationId, organizationId),
            eq(inventoryCategories.id, category.id),
            isNull(inventoryCategories.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventoryCategories.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: deleted,
          expectedVersion,
          loadCurrent: async () => category,
          safeCurrent: (current) => ({
            id: current.publicId,
            name: current.name,
            version: current.version,
            deletedAt: current.deletedAt,
          }),
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "inventory_category", before: category, after: null },
      );
      return {
        result: { success: true },
        touchedSyncIds: [String(category.syncId ?? args.syncId ?? category.publicId)],
        entityKinds: ["inventoryCategories", "inventoryItems"],
      };
    },
  );
};

// ── items + stock ─────────────────────────────────────────────────────────

const finite = (v: unknown, f: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : f;
};
// The same rounding the money() and quantity() columns apply on save.
const sanitizeMoney = (v: unknown, f = 0) => roundTo(finite(v, f), 2);
const sanitizeQuantity = (v: unknown, f = 0) => roundTo(finite(v, f), 3);

async function getItem(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [i] = await db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), eq(inventoryItems.publicId, norm)))
    .limit(1);
  return i && i.deletedAt == null ? i : null;
}

// Catalog link (productsServices) for an inventory item, by publicId FK.
async function getLinkedCatalog(db: Db, orgId: string, itemPublicId: string) {
  const rows = await db
    .select()
    .from(productsServices)
    .where(
      and(eq(productsServices.organizationId, orgId), eq(productsServices.linkedInventoryItemPublicId, itemPublicId)),
    );
  return rows.find((r) => r.deletedAt == null) ?? null;
}

function mapMovement(m: Movement, itemPublicId?: string) {
  return {
    id: m.publicId,
    itemId: itemPublicId,
    movementType: m.movementType,
    quantity: Number(m.quantity ?? 0),
    stockBefore: m.stockBefore ?? undefined,
    stockAfter: m.stockAfter ?? undefined,
    unitCost: m.unitCost ?? undefined,
    referenceType: m.referenceType ?? undefined,
    referenceId: m.referenceId ?? undefined,
    batchNumber: m.batchNumber ?? undefined,
    expiryDate: m.expiryDate ?? undefined,
    notes: m.notes ?? undefined,
    createdAt: iso(m.createdAt),
    createdBy: undefined,
  };
}

function itemBase(
  item: Item,
  related: {
    category?: { publicId: string; name: string } | null;
    primarySupplier?: { publicId: string; companyName: string } | null;
    linkedCatalog?: typeof productsServices.$inferSelect | null;
  },
) {
  const currentStock = Number(item.currentStock ?? 0);
  const reorderPoint = Number(item.minimumStock ?? 0);
  const cat = related.category;
  const sup = related.primarySupplier;
  const lc = related.linkedCatalog;
  return {
    id: item.publicId,
    sku: item.sku,
    barcode: item.barcode ?? undefined,
    name: item.itemName,
    description: item.itemDescription ?? undefined,
    categoryId: cat?.publicId ?? undefined,
    categoryName: cat?.name ?? undefined,
    locationId: item.locationId ?? undefined,
    unit: item.unitOfMeasure ?? DEFAULT_UNIT,
    costPrice: Number(item.costPrice ?? 0),
    sellingPrice: item.retailPrice ?? undefined,
    wholesalePrice: item.wholesalePrice ?? undefined,
    currentStock,
    reservedStock: Number(item.reservedStock ?? 0),
    minimumStock: Number(item.minimumStock ?? 0),
    reorderPoint,
    reorderQuantity: Number(item.reorderQuantity ?? 1),
    primarySupplierId: sup?.publicId ?? undefined,
    primarySupplierName: sup?.companyName ?? undefined,
    location: item.warehouseLocation ?? undefined,
    weightKg: item.weightKg ?? undefined,
    status: item.isActive === false ? "inactive" : "active",
    trackStock: item.trackStock !== false,
    allowNegativeStock: Boolean(item.allowNegativeStock),
    trackingMode: item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : null,
    warrantyMonths: item.warrantyMonths ?? null,
    taxGroupId: item.taxGroupId ?? null,
    notes: item.storageNotes ?? undefined,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt ?? item.createdAt),
    version: item.version,
    lowStock: item.trackStock === false ? false : currentStock <= reorderPoint,
    isSellable: Boolean(lc && lc.isActive !== false),
    linkedCatalogItemId: lc?.publicId ?? undefined,
    linkedCatalogItemName: lc?.customName ?? undefined,
    linkedCatalogSummary: lc
      ? {
          id: lc.publicId,
          customName: lc.customName,
          templateId: lc.templatePublicId,
          itemType: lc.itemType ?? "product",
          isActive: lc.isActive !== false,
          isMadeInHouse: Boolean(lc.isMadeInHouse),
        }
      : undefined,
  };
}

async function mapInventoryItem(db: Db, item: Item, opts?: { includeSuppliers?: boolean; includeMovements?: boolean }) {
  const orgId = item.organizationId;
  const [cat, sup, linkedCatalog] = await Promise.all([
    item.categoryId ? getCategory(db, orgId, item.categoryId) : null,
    item.primarySupplierId ? getSupplier(db, orgId, item.primarySupplierId) : null,
    getLinkedCatalog(db, orgId, item.publicId),
  ]);
  const base = itemBase(item, {
    category: cat ? { publicId: cat.publicId, name: cat.name } : null,
    primarySupplier: sup ? { publicId: sup.publicId, companyName: sup.companyName } : null,
    linkedCatalog,
  });

  let suppliers: unknown[] | undefined;
  if (opts?.includeSuppliers) {
    const [links, supRows] = await Promise.all([
      db
        .select()
        .from(inventoryItemSuppliers)
        .where(
          and(
            eq(inventoryItemSuppliers.organizationId, orgId),
            eq(inventoryItemSuppliers.inventoryItemId, item.publicId),
            isNull(inventoryItemSuppliers.deletedAt),
          ),
        ),
      db.select().from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    ]);
    const byId = new Map(supRows.map((s) => [s.publicId, s]));
    suppliers = links
      .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false))
      .map((l) => ({
        id: l.publicId,
        supplierId: l.supplierId,
        supplierName: byId.get(l.supplierId)?.companyName ?? undefined,
        supplierSku: l.supplierSku ?? undefined,
        costPrice: l.costPrice ?? undefined,
        leadTimeDays: l.leadTimeDays ?? undefined,
        minimumOrderQty: l.minimumOrderQty ?? undefined,
        isPreferred: Boolean(l.isPrimary),
      }));
  }

  let recentMovements: unknown[] | undefined;
  if (opts?.includeMovements) {
    const moves = await db
      .select()
      .from(inventoryStockMovements)
      .where(
        and(
          eq(inventoryStockMovements.organizationId, orgId),
          eq(inventoryStockMovements.inventoryItemId, item.publicId),
          isNull(inventoryStockMovements.deletedAt),
        ),
      );
    recentMovements = moves
      .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
      .slice(0, 20)
      .map((m) => mapMovement(m, item.publicId));
  }

  return { ...base, suppliers, recentMovements };
}

async function createMovementRecord(
  db: Db,
  organizationId: string,
  itemPublicId: string,
  input: {
    movementType: string;
    quantity: number;
    stockBefore?: number;
    stockAfter?: number;
    unitCost?: number | null;
    referenceType?: string;
    referenceId?: string | number;
    batchNumber?: string;
    expiryDate?: string;
    trackingDetail?: TrackingDetail;
    notes?: string;
    publicId?: string;
    syncId?: string;
  },
) {
  const now = Date.now();
  const publicId =
    input.publicId ??
    (await allocatePublicId("inventoryStockMovements", publicIdTaken(db, inventoryStockMovements, organizationId)));
  await db.insert(inventoryStockMovements).values({
    organizationId,
    publicId,
    inventoryItemId: itemPublicId,
    movementType: input.movementType,
    quantity: sanitizeQuantity(input.quantity),
    stockBefore: input.stockBefore ?? null,
    stockAfter: input.stockAfter ?? null,
    unitCost: input.unitCost ?? null,
    referenceType: input.referenceType,
    referenceId: input.referenceId !== undefined && input.referenceId !== null ? String(input.referenceId) : null,
    batchNumber: toOptionalString(input.batchNumber),
    expiryDate: toOptionalString(input.expiryDate),
    trackingDetail: input.trackingDetail?.serials || input.trackingDetail?.lots ? input.trackingDetail : null,
    notes: toOptionalString(input.notes),
    createdAt: now,
    ...buildCreateSyncFields({ now, syncId: input.syncId ?? publicId }),
  });
  const [row] = await db
    .select()
    .from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.organizationId, organizationId), eq(inventoryStockMovements.publicId, publicId)))
    .limit(1);
  return row ?? null;
}

const DEFAULT_UNIT = "pcs";

const listInventoryItems: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 500)), 1), 500);
  const q = String(args.q ?? "").trim().toLowerCase();

  const [allItems, cats, sups, catalog] = await Promise.all([
    liveItems(db, orgId),
    db.select().from(inventoryCategories).where(eq(inventoryCategories.organizationId, orgId)),
    db.select().from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    db.select().from(productsServices).where(eq(productsServices.organizationId, orgId)),
  ]);

  let items = allItems;
  if (args.categoryId) items = items.filter((i) => i.categoryId === normalizePublicId(String(args.categoryId)));
  if (args.supplierId) items = items.filter((i) => i.primarySupplierId === normalizePublicId(String(args.supplierId)));
  if (args.status) {
    const wantActive = args.status === "active";
    items = items.filter((i) => (i.isActive !== false) === wantActive);
  }
  if (args.lowStock) {
    items = items.filter((i) => Number(i.currentStock ?? 0) <= Number(i.minimumStock ?? 0));
  }
  if (q) {
    items = items.filter((i) => [i.itemName, i.sku, i.barcode].filter(Boolean).join(" ").toLowerCase().includes(q));
  }

  const catById = new Map(cats.map((c) => [c.publicId, c]));
  const supById = new Map(sups.map((s) => [s.publicId, s]));
  const catalogByItem = new Map(
    catalog
      .filter((c) => c.deletedAt == null && c.linkedInventoryItemPublicId)
      .map((c) => [c.linkedInventoryItemPublicId!, c]),
  );

  let mapped = items
    .sort((l, r) => l.itemName.localeCompare(r.itemName))
    .slice(0, limit)
    .map((i) => {
      const cat = i.categoryId ? catById.get(i.categoryId) : null;
      const sup = i.primarySupplierId ? supById.get(i.primarySupplierId) : null;
      return itemBase(i, {
        category: cat && cat.deletedAt == null ? { publicId: cat.publicId, name: cat.name } : null,
        primarySupplier: sup && sup.deletedAt == null ? { publicId: sup.publicId, companyName: sup.companyName } : null,
        linkedCatalog: catalogByItem.get(i.publicId) ?? null,
      });
    });

  if (args.sellable !== undefined) {
    mapped = mapped.filter((m) => (args.sellable ? m.isSellable : !m.isSellable));
  }
  return mapped;
};

/**
 * Stock levels per item and location, for an agent grant (spec story 131): the
 * inventory list's quantities with an allow-list of fields, so no cost, selling
 * or other price leaves it. By name, then location.
 */
const listStockLevels: RpcHandler = async (ctx) => {
  const { db, session, args } = ctx;
  const [items, places] = await Promise.all([
    listInventoryItems({ ...ctx, args: { q: args.query } }) as Promise<ReturnType<typeof itemBase>[]>,
    db.select().from(locations).where(eq(locations.organizationId, session.organizationId)),
  ]);
  const placeName = new Map(places.map((p) => [p.publicId, p.name]));
  return items
    .map((item) => ({
      id: item.id,
      sku: item.sku,
      name: item.name,
      unit: item.unit,
      location: item.locationId ? { id: item.locationId, name: placeName.get(item.locationId) ?? null } : null,
      quantityOnHand: item.currentStock,
    }))
    .sort((l, r) => l.name.localeCompare(r.name) || (l.location?.name ?? "").localeCompare(r.location?.name ?? ""))
    .slice(0, Number(args.limit ?? 20));
};

const getInventoryItem: RpcHandler = async ({ db, session, args }) => {
  const item = await getItem(db, session.organizationId, String(args.id));
  if (!item) return null;
  return mapInventoryItem(db, item, { includeSuppliers: true, includeMovements: true });
};

/** What an inventory item save stores from its arguments; the caller resolves its category and primary supplier. */
function itemFields(args: Record<string, any>, existing: Item | null) {
  return {
    sku: String(args.sku ?? "").trim(),
    barcode: toOptionalString(args.barcode),
    itemName: String(args.name ?? "").trim(),
    itemDescription: toOptionalString(args.description),
    categoryId: null as string | null,
    primarySupplierId: null as string | null,
    unitOfMeasure: toOptionalString(args.unit) ?? DEFAULT_UNIT,
    costPrice: sanitizeMoney(args.costPrice, 0),
    retailPrice: args.sellingPrice !== undefined ? sanitizeMoney(args.sellingPrice, 0) : null,
    wholesalePrice: args.wholesalePrice !== undefined ? sanitizeMoney(args.wholesalePrice, 0) : null,
    currentStock: sanitizeQuantity(args.currentStock, 0),
    reservedStock: 0,
    minimumStock: sanitizeQuantity(args.minimumStock, 0),
    reorderQuantity: sanitizeQuantity(args.reorderQuantity, 1),
    warehouseLocation: toOptionalString(args.location),
    weightKg: args.weightKg ?? null,
    trackStock: args.trackStock !== false,
    allowNegativeStock: Boolean(args.allowNegativeStock),
    storageNotes: toOptionalString(args.notes),
    isActive: (args.status ?? "active") === "active",
    // An edit without a tracking mode keeps the item's.
    trackingMode: itemTrackingMode(args.trackingMode === undefined ? (existing ?? {}) : args),
    warrantyMonths:
      args.warrantyMonths === undefined
        ? (existing?.warrantyMonths ?? null)
        : args.warrantyMonths == null
          ? null
          : Math.max(0, Math.trunc(Number(args.warrantyMonths))),
  };
}

const upsertInventoryItem: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const sku = String(args.sku ?? "").trim();
  const name = String(args.name ?? "").trim();
  if (!sku) throw new HttpError(400, "SKU is required");
  if (!name) throw new HttpError(400, "Item name is required");
  if (args.sellable?.enabled && args.sellingPrice === undefined)
    throw new HttpError(400, "Selling price is required for sellable inventory items");
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.upsertInventoryItem",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "serializable",
        versionPolicy: args.id ? "optional" : "not-applicable",
        externalEffects: "none",
      },
    },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      const categoryId = args.categoryId ? normalizePublicId(String(args.categoryId)) : null;
      const primarySupplierId = args.primarySupplierId ? normalizePublicId(String(args.primarySupplierId)) : null;
      await lockMutationResources(tx, [
        { table: "inventory_items", publicId: requestedId ?? String(args.syncId ?? args.clientMutationId) },
      ]);
      const existing = requestedId ? await getItem(tx, organizationId, requestedId) : null;
      const category = categoryId ? await getCategory(tx, organizationId, categoryId) : null;
      if (categoryId && !category) throw new HttpError(404, "Category not found");
      const primarySupplier = primarySupplierId ? await getSupplier(tx, organizationId, primarySupplierId) : null;
      if (primarySupplierId && !primarySupplier) throw new HttpError(404, "Primary supplier not found");
      const locationId =
        args.locationId != null && String(args.locationId).trim() !== ""
          ? await requireLocation(tx, organizationId, args.locationId)
          : undefined;
      const payload = {
        ...itemFields(args, existing),
        categoryId: category?.publicId ?? null,
        primarySupplierId: primarySupplier?.publicId ?? null,
        taxGroupId:
          args.taxGroupId === undefined ? (existing?.taxGroupId ?? null) : await requireTaxGroup(tx, organizationId, args.taxGroupId),
      };
      // Tracked stock enters only through movements carrying serial or lot detail.
      if (!existing && payload.trackingMode && payload.currentStock !== 0) {
        throw new HttpError(400, "Tracked items start at 0 stock — receive units with serial/lot detail");
      }
      if (existing) {
        const stock = Number(existing.currentStock ?? 0);
        if (payload.trackingMode !== itemTrackingMode(existing) && stock !== 0) {
          throw new HttpError(409, "Tracking mode can only change while the item's stock is 0");
        }
        if (itemTrackingMode(existing) && payload.currentStock !== stock) {
          throw new HttpError(409, `"${existing.itemName}" is serial/lot-tracked — change its stock with a movement carrying serial/lot detail`);
        }
      }
      const publicId =
        existing?.publicId ??
        requestedId ??
        (await allocatePublicId("inventoryItems", publicIdTaken(tx, inventoryItems, organizationId)));
      const now = Date.now();
      if (existing) {
        const updated = await tx
          .update(inventoryItems)
          .set({
            ...payload,
            ...(locationId !== undefined ? { locationId } : {}),
            deletedAt: null,
            deletedByUserId: null,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryItems.version),
          })
          .where(
            and(
              eq(inventoryItems.organizationId, organizationId),
              eq(inventoryItems.id, existing.id),
              isNull(inventoryItems.deletedAt),
              ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
            ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => getItem(tx, organizationId, publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              sku: current.sku,
              name: current.itemName,
              version: current.version,
            }),
          });
        }
      } else {
        if (expectedVersion != null) throw new HttpError(409, "The inventory item no longer exists");
        await tx.insert(inventoryItems).values({
          organizationId,
          publicId,
          createdAt: now,
          locationId: locationId ?? (await resolveRequiredLocation(tx, organizationId, undefined)),
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
          ...payload,
        });
      }
      // The item suppliers sent replace the item's.
      if (Array.isArray(args.suppliers)) {
        await tx
          .update(inventoryItemSuppliers)
          .set({
            deletedAt: now,
            deletedByUserId: userId,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryItemSuppliers.version),
          })
          .where(
            and(
              eq(inventoryItemSuppliers.organizationId, organizationId),
              eq(inventoryItemSuppliers.inventoryItemId, publicId),
              isNull(inventoryItemSuppliers.deletedAt),
            ),
          );
        for (const supplierInput of args.suppliers) {
          const linked = await getSupplier(tx, organizationId, String(supplierInput.supplierId));
          if (!linked) throw new HttpError(404, "Supplier not found");
          await tx.insert(inventoryItemSuppliers).values({
            organizationId,
            publicId: await allocatePublicId(
              "inventoryItemSuppliers",
              publicIdTaken(tx, inventoryItemSuppliers, organizationId),
            ),
            inventoryItemId: publicId,
            supplierId: linked.publicId,
            supplierSku: toOptionalString(supplierInput.supplierSku),
            costPrice: supplierInput.costPrice !== undefined ? sanitizeMoney(supplierInput.costPrice, 0) : null,
            leadTimeDays: supplierInput.leadTimeDays ?? null,
            minimumOrderQty:
              supplierInput.minimumOrderQty !== undefined ? sanitizeQuantity(supplierInput.minimumOrderQty, 1) : null,
            isPrimary: Boolean(supplierInput.isPreferred),
            createdAt: now,
            ...buildCreateSyncFields({ now, userId }),
          });
        }
      }
      if (!existing && payload.currentStock > 0) {
        await createMovementRecord(tx, organizationId, publicId, {
          movementType: "initial",
          quantity: payload.currentStock,
          stockBefore: 0,
          stockAfter: payload.currentStock,
          unitCost: payload.costPrice,
          referenceType: "manual",
          notes: "Initial stock",
        });
      }
      const item = await getItem(tx, organizationId, publicId);
      if (!item) throw new HttpError(500, "Item could not be saved");
      const result = await mapInventoryItem(tx, item, { includeSuppliers: true, includeMovements: true });
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "inventory_item", before: existing, after: item }
          : { action: "create", entityType: "inventory_item", before: null, after: item },
      );
      return {
        result,
        touchedSyncIds: [String(item.syncId ?? args.syncId ?? item.publicId)],
        entityKinds: ["inventoryItems", "inventoryItemSuppliers", "inventoryStockMovements"],
      };
    },
  );
};

const deleteInventoryItem: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId, userId } = session;
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.deleteInventoryItem",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "inventory_items", publicId }]);
      const item = await getItem(tx, organizationId, publicId);
      if (!item) throw new HttpError(404, "Item not found");
      const now = Date.now();
      guardDelete(tx, organizationId, "inventory_item", item.publicId, args.cascade === true, { userId }, now);
      const tombstone = (table: typeof inventoryItemSuppliers | typeof inventoryStockMovements) =>
        tx
          .update(table)
          .set({
            deletedAt: now,
            deletedByUserId: userId,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(table.version),
          })
          .where(
            and(
              eq(table.organizationId, organizationId),
              eq(table.inventoryItemId, item.publicId),
              isNull(table.deletedAt),
            ),
          );
      await tombstone(inventoryItemSuppliers);
      await tombstone(inventoryStockMovements);
      const deleted = await tx
        .update(inventoryItems)
        .set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryItems.version),
        })
        .where(
          and(
            eq(inventoryItems.organizationId, organizationId),
            eq(inventoryItems.id, item.id),
            isNull(inventoryItems.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: deleted,
          expectedVersion,
          loadCurrent: async () => item,
          safeCurrent: (current) => ({
            id: current.publicId,
            sku: current.sku,
            version: current.version,
            deletedAt: current.deletedAt,
          }),
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "inventory_item", before: item, after: null },
      );
      return {
        result: { success: true },
        touchedSyncIds: [String(item.syncId ?? args.syncId ?? item.publicId)],
        entityKinds: ["inventoryItems", "inventoryItemSuppliers", "inventoryStockMovements"],
      };
    },
  );
};

const listStockMovements: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 200);
  let itemFilter: ReturnType<typeof eq> | undefined;
  if (args.itemId) {
    const item = await getItem(db, orgId, String(args.itemId));
    if (!item) return [];
    itemFilter = eq(inventoryStockMovements.inventoryItemId, item.publicId);
  }
  const movements = await db
    .select()
    .from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.organizationId, orgId), isNull(inventoryStockMovements.deletedAt), itemFilter));
  return movements
    .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
    .slice(0, limit)
    .map((m) => mapMovement(m, m.inventoryItemId));
};

const createStockMovement: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const movementPublicId = safeNormalizePublicId(args.syncId) ?? "";
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.createStockMovement",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "serializable",
        versionPolicy: "optional",
        externalEffects: "none",
      },
    },
    async ({ tx, expectedVersion }) => {
      // A movement id that already exists is the same movement sent again.
      if (movementPublicId) {
        const [existing] = await tx
          .select()
          .from(inventoryStockMovements)
          .where(
            and(
              eq(inventoryStockMovements.organizationId, organizationId),
              eq(inventoryStockMovements.publicId, movementPublicId),
            ),
          )
          .limit(1);
        if (existing && existing.deletedAt == null) {
          return {
            result: mapMovement(existing, existing.inventoryItemId),
            touchedSyncIds: [String(existing.syncId ?? movementPublicId)],
            entityKinds: ["inventoryItems", "inventoryStockMovements"],
          };
        }
      }

      const item = await getItem(tx, organizationId, String(args.itemId));
      if (!item) throw new HttpError(404, "Item not found");
      const movementType = String(args.movementType ?? "");
      const stockBefore = Number(item.currentStock ?? 0);
      let stockChange = Number(args.quantity ?? 0);
      if (["out", "sale", "damaged", "expired"].includes(movementType)) {
        stockChange = -Math.abs(stockChange);
      } else if (["in", "return", "initial"].includes(movementType)) {
        stockChange = Math.abs(stockChange);
      }
      const stockAfter = sanitizeQuantity(stockBefore + stockChange);
      if (stockAfter < 0 && !item.allowNegativeStock && item.trackStock !== false) {
        throw new HttpError(409, "Insufficient stock");
      }
      const referenceType = toOptionalString(args.referenceType) ?? "manual";
      const referenceId = toOptionalString(args.referenceId);
      const trackingDetail = !itemTrackingMode(item)
        ? undefined
        : stockChange >= 0
          ? applyTrackedIncrease(tx, {
              organizationId,
              item,
              quantity: stockChange,
              detail: requestedDetail(args),
              sourceType: referenceType,
              sourceId: referenceId,
            })
          : applyTrackedDecrease(tx, {
              organizationId,
              item,
              quantity: -stockChange,
              detail: requestedDetail(args),
              autoPick: false,
              consumeStatus: movementType === "sale" ? "sold" : "removed",
              refType: referenceType,
              refId: referenceId,
              today: businessToday(session),
            });

      const now = Date.now();
      const updated = await tx
        .update(inventoryItems)
        .set({
          currentStock: stockAfter,
          version: atomicVersionIncrement(inventoryItems.version),
          updatedByUserId: userId,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventoryItems.id, item.id),
            ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => getItem(tx, organizationId, item.publicId),
          safeCurrent: (current) => ({
            id: current.publicId,
            currentStock: current.currentStock,
            version: current.version,
            deletedAt: current.deletedAt,
          }),
        });
      }

      const movement = await createMovementRecord(tx, organizationId, item.publicId, {
        movementType,
        quantity: stockChange,
        stockBefore,
        stockAfter,
        unitCost: args.unitCost !== undefined ? args.unitCost : item.costPrice,
        referenceType,
        referenceId,
        batchNumber: toOptionalString(args.batchNumber),
        expiryDate: toOptionalString(args.expiryDate),
        trackingDetail,
        notes: toOptionalString(args.notes),
        publicId: movementPublicId || undefined,
        syncId: movementPublicId || undefined,
      });

      await logEntityActivity(
        { db: tx, session, args },
        {
          action: "update",
          entityType: "inventory_item",
          before: item,
          after: await getItem(tx, organizationId, item.publicId),
        },
      );
      return {
        result: movement ? mapMovement(movement, item.publicId) : null,
        touchedSyncIds: [String(item.syncId ?? args.syncId ?? item.publicId)],
        entityKinds: ["inventoryItems", "inventoryStockMovements"],
      };
    },
  );
};

/** Active items that track stock and sit at or below their reorder point. */
const listLowStockItems: RpcHandler = async ({ db, session }) => {
  const items = await liveItems(db, session.organizationId);
  const low = items.filter(
    (i) => i.isActive !== false && i.trackStock !== false && Number(i.currentStock ?? 0) <= Number(i.minimumStock ?? 0),
  );
  return Promise.all(low.map((i) => mapInventoryItem(db, i)));
};

/**
 * Inter-location stock transfer. Items belong to ONE location, so a transfer
 * decrements the source item and increments (or creates) the sibling item, same
 * SKU, at the destination location. Both sides get linked transfer_out /
 * transfer_in movements (referenceId = the out-movement id), in one transaction.
 */
const transferStock: RpcHandler = async ({ db, session, args, pool }) => {
  const { organizationId, userId } = session;
  const quantity = Math.abs(Number(args.quantity ?? 0));
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new HttpError(400, "Quantity must be a positive number");
  }
  const sourceHint = await getItem(db, organizationId, String(args.itemId));
  if (!sourceHint) throw new HttpError(404, "Item not found");
  await requireLocation(db, organizationId, args.toLocationId);
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.transferStock",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "serializable",
        versionPolicy: "optional",
        externalEffects: "none",
      },
    },
    async ({ tx, expectedVersion }) => {
      const source = await getItem(tx, organizationId, sourceHint.publicId);
      if (!source) throw new HttpError(404, "Item not found");
      const toLocationId = await requireLocation(tx, organizationId, args.toLocationId);
      if (source.locationId === toLocationId) {
        throw new HttpError(409, "The item is already at that location");
      }
      const sourceBefore = Number(source.currentStock ?? 0);
      const sourceAfter = sanitizeQuantity(sourceBefore - quantity);
      if (sourceAfter < 0 && !source.allowNegativeStock && source.trackStock !== false) {
        throw new HttpError(409, "Insufficient stock");
      }
      const [destination] = await tx
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.organizationId, organizationId),
            eq(inventoryItems.sku, source.sku),
            eq(inventoryItems.locationId, toLocationId),
            isNull(inventoryItems.deletedAt),
          ),
        )
        .limit(1);
      const now = Date.now();
      const notes = toOptionalString(args.notes);
      const destinationPublicId =
        destination?.publicId ??
        (await allocatePublicId("inventoryItems", publicIdTaken(tx, inventoryItems, organizationId)));
      const outMovementId = await allocatePublicId(
        "inventoryStockMovements",
        publicIdTaken(tx, inventoryStockMovements, organizationId),
      );
      const sourceUpdated = await tx
        .update(inventoryItems)
        .set({
          currentStock: sourceAfter,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryItems.version),
        })
        .where(
          and(
            eq(inventoryItems.organizationId, organizationId),
            eq(inventoryItems.id, source.id),
            isNull(inventoryItems.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: sourceUpdated,
          expectedVersion,
          loadCurrent: () => getItem(tx, organizationId, source.publicId),
          safeCurrent: (current) => ({ id: current.publicId, version: current.version, stock: current.currentStock }),
        });
      }

      const destBefore = Number(destination?.currentStock ?? 0);
      if (destination) {
        await tx
          .update(inventoryItems)
          .set({
            currentStock: sanitizeQuantity(destBefore + quantity),
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryItems.version),
          })
          .where(
            and(
              eq(inventoryItems.organizationId, organizationId),
              eq(inventoryItems.id, destination.id),
              isNull(inventoryItems.deletedAt),
            ),
          );
      } else {
        await tx.insert(inventoryItems).values({
          organizationId,
          publicId: destinationPublicId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: destinationPublicId }),
          sku: source.sku,
          barcode: source.barcode,
          barcodeType: source.barcodeType,
          itemName: source.itemName,
          itemNameEn: source.itemNameEn,
          itemDescription: source.itemDescription,
          categoryId: source.categoryId,
          primarySupplierId: source.primarySupplierId,
          locationId: toLocationId,
          unitOfMeasure: source.unitOfMeasure,
          costPrice: source.costPrice,
          retailPrice: source.retailPrice,
          wholesalePrice: source.wholesalePrice,
          currentStock: quantity,
          minimumStock: source.minimumStock,
          reorderQuantity: source.reorderQuantity,
          weightKg: source.weightKg,
          trackStock: source.trackStock,
          allowNegativeStock: source.allowNegativeStock,
          trackingMode: source.trackingMode,
          warrantyMonths: source.warrantyMonths,
          isActive: true,
        });
      }
      // The same serials or lots leave the source and arrive at the destination.
      const trackingDetail = transferTracked(tx, {
        organizationId,
        sourceItem: source,
        destItem: { ...source, publicId: destinationPublicId },
        quantity,
        detail: requestedDetail(args),
        refId: outMovementId,
      });
      await createMovementRecord(tx, organizationId, source.publicId, {
        movementType: "transfer_out",
        quantity: -quantity,
        stockBefore: sourceBefore,
        stockAfter: sourceAfter,
        unitCost: source.costPrice,
        referenceType: "transfer",
        referenceId: outMovementId,
        trackingDetail,
        notes,
        publicId: outMovementId,
      });
      await createMovementRecord(tx, organizationId, destinationPublicId, {
        movementType: "transfer_in",
        quantity,
        stockBefore: destBefore,
        stockAfter: destBefore + quantity,
        unitCost: source.costPrice,
        referenceType: "transfer",
        referenceId: outMovementId,
        trackingDetail,
        notes,
      });
      const updatedSource = (await getItem(tx, organizationId, source.publicId))!;
      const updatedDestination = (await getItem(tx, organizationId, destinationPublicId))!;
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "inventory_item", before: source, after: updatedSource },
      );
      return {
        result: {
          sourceItemId: updatedSource.publicId,
          sourceStock: Number(updatedSource.currentStock ?? 0),
          destinationItemId: updatedDestination.publicId,
          destinationStock: Number(updatedDestination.currentStock ?? 0),
          destinationCreated: !destination,
          transferReference: outMovementId,
        },
        entityKinds: ["inventoryItems", "inventoryStockMovements"],
        touchedSyncIds: [
          String(updatedSource.syncId ?? updatedSource.publicId),
          String(updatedDestination.syncId ?? updatedDestination.publicId),
        ],
      };
    },
  );
};

// ── stock counts ────────────────────────────────────────────────────────────

async function getStockCount(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [c] = await db
    .select()
    .from(inventoryStockCounts)
    .where(and(eq(inventoryStockCounts.organizationId, orgId), eq(inventoryStockCounts.publicId, norm)))
    .limit(1);
  return c && c.deletedAt == null ? c : null;
}

function mapStockCountItem(ci: CountItem, countPublicId: string) {
  return {
    id: ci.publicId,
    stockCountId: countPublicId,
    itemId: ci.inventoryItemId,
    expectedQuantity: ci.expectedQuantity ?? undefined,
    countedQuantity: ci.countedQuantity ?? undefined,
    varianceQuantity: ci.varianceQuantity ?? undefined,
    status: ci.status ?? undefined,
    notes: ci.notes ?? undefined,
  };
}

const liveCountItems = (db: Db, orgId: string, countPublicId: string) =>
  db
    .select()
    .from(inventoryStockCountItems)
    .where(
      and(
        eq(inventoryStockCountItems.organizationId, orgId),
        eq(inventoryStockCountItems.stockCountId, countPublicId),
        isNull(inventoryStockCountItems.deletedAt),
      ),
    );

async function mapStockCount(db: Db, count: Count) {
  const items = await liveCountItems(db, count.organizationId, count.publicId);
  return {
    id: count.publicId,
    countNumber: count.countNumber ?? undefined,
    countType: count.countType ?? undefined,
    status: count.status ?? undefined,
    locationId: count.locationId ?? undefined,
    scheduledAt: count.scheduledAt ? iso(count.scheduledAt) : undefined,
    completedAt: count.completedAt ? iso(count.completedAt) : undefined,
    notes: count.notes ?? undefined,
    createdAt: iso(count.createdAt),
    updatedAt: iso(count.updatedAt ?? count.createdAt),
    items: items.map((i) => mapStockCountItem(i, count.publicId)),
  };
}

const listStockCounts: RpcHandler = async ({ db, session, args }) => {
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 200);
  const counts = await db
    .select()
    .from(inventoryStockCounts)
    .where(and(eq(inventoryStockCounts.organizationId, session.organizationId), isNull(inventoryStockCounts.deletedAt)));
  const recent = counts
    .sort(
      (l, r) => Number(r.completedAt ?? r.updatedAt ?? r.createdAt) - Number(l.completedAt ?? l.updatedAt ?? l.createdAt),
    )
    .slice(0, limit);
  return Promise.all(recent.map((c) => mapStockCount(db, c)));
};

/**
 * Reconciles a count of one or more items: each item's stock becomes the
 * counted quantity, with one adjustment movement per item whose stock changed.
 * The count's public id (`syncId`) is its identity: sending it again returns the
 * stored count and changes nothing. Serial- and lot-tracked items are refused:
 * their registers are the stock truth.
 */
const reconcileStockCount: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId, userId } = session;
  const countPublicId = String(args.syncId ?? "").trim();
  if (!countPublicId) throw new HttpError(400, "Stock count ID is required");
  const inputItems: any[] = Array.isArray(args.items) ? args.items : [];
  for (const input of inputItems) {
    const counted = Number(input.countedQuantity);
    if (!Number.isFinite(counted) || counted < 0) {
      throw new HttpError(400, "Counted quantity must be zero or greater");
    }
  }
  return await runOrgMutation<Record<string, unknown>>(
    {
      pool,
      organizationId,
      operationName: "inventory.reconcileStockCount",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const entityKinds = ["inventoryItems", "inventoryStockCounts", "inventoryStockCountItems", "inventoryStockMovements"];
      const existingCount = await getStockCount(tx, organizationId, countPublicId);
      if (existingCount) {
        const [countItems, movements] = await Promise.all([
          liveCountItems(tx, organizationId, existingCount.publicId),
          tx
            .select()
            .from(inventoryStockMovements)
            .where(
              and(
                eq(inventoryStockMovements.organizationId, organizationId),
                eq(inventoryStockMovements.referenceType, "stock_count"),
                eq(inventoryStockMovements.referenceId, existingCount.publicId),
                isNull(inventoryStockMovements.deletedAt),
              ),
            ),
        ]);
        return {
          result: {
            stockCount: await mapStockCount(tx, existingCount),
            countItems: countItems.map((item) => mapStockCountItem(item, existingCount.publicId)),
            movements: movements.map((movement) => mapMovement(movement, movement.inventoryItemId)),
          },
          touchedSyncIds: [String(existingCount.syncId ?? existingCount.publicId)],
          entityKinds,
        };
      }

      if (inputItems.length === 0) throw new HttpError(400, "At least one counted item is required");
      const countedItemIds = new Set<string>();
      const countItemIds = new Set<string>();
      const movementIds = new Set<string>();
      for (const input of inputItems) {
        const itemId = safeNormalizePublicId(input.itemId) ?? String(input.itemId);
        const countItemId = String(input.countItemId);
        const movementId = input.movementId ? String(input.movementId) : null;
        if (countedItemIds.has(itemId)) throw new HttpError(400, `Item ${input.itemId} appears more than once`);
        if (countItemIds.has(countItemId)) throw new HttpError(400, `Duplicate count item ${countItemId}`);
        if (movementId && movementIds.has(movementId)) throw new HttpError(400, `Duplicate stock movement ${movementId}`);
        countedItemIds.add(itemId);
        countItemIds.add(countItemId);
        if (movementId) movementIds.add(movementId);
      }
      const prepared: { input: any; item: Item }[] = [];
      for (const input of inputItems) {
        const item = await getItem(tx, organizationId, String(input.itemId));
        if (!item) throw new HttpError(404, "Item not found");
        if (itemTrackingMode(item)) {
          throw new HttpError(
            409,
            `"${item.itemName}" is serial/lot-tracked — adjust it with a stock movement carrying serial/lot detail, not a count`,
          );
        }
        prepared.push({ input, item });
      }

      const now = Date.now();
      // The counted location: the one given, else the (first) counted item's.
      const locationId =
        args.locationId != null && String(args.locationId).trim() !== ""
          ? await requireLocation(tx, organizationId, args.locationId)
          : (prepared[0].item.locationId ?? (await resolveRequiredLocation(tx, organizationId, undefined)));
      await tx.insert(inventoryStockCounts).values({
        organizationId,
        publicId: countPublicId,
        countNumber: toOptionalString(args.countNumber) ?? countPublicId,
        countType: toOptionalString(args.countType) ?? "single_item",
        status: toOptionalString(args.status) ?? "reconciled",
        locationId,
        completedAt: now,
        notes: toOptionalString(args.notes),
        createdByUserId: userId,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId, syncId: countPublicId }),
      });
      const count = (await getStockCount(tx, organizationId, countPublicId))!;
      const mappedMovements: ReturnType<typeof mapMovement>[] = [];
      const mappedInventoryItems: unknown[] = [];

      for (const { input, item } of prepared) {
        const expectedQuantity = Number(item.currentStock ?? 0);
        const countedQuantity = sanitizeQuantity(input.countedQuantity);
        const varianceQuantity = sanitizeQuantity(countedQuantity - expectedQuantity);
        const itemExpectedVersion = input.expectedVersion ?? (prepared.length === 1 ? expectedVersion : undefined);
        const updated = await tx
          .update(inventoryItems)
          .set({
            currentStock: countedQuantity,
            version: atomicVersionIncrement(inventoryItems.version),
            updatedByUserId: userId,
            updatedAt: now,
          })
          .where(
            and(
              eq(inventoryItems.id, item.id),
              ...(itemExpectedVersion == null ? [] : [eq(inventoryItems.version, Number(itemExpectedVersion))]),
            ),
          )
          .returning();
        if (itemExpectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion: Number(itemExpectedVersion),
            loadCurrent: () => getItem(tx, organizationId, item.publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              currentStock: current.currentStock,
              version: current.version,
              deletedAt: current.deletedAt,
            }),
          });
        }
        await tx.insert(inventoryStockCountItems).values({
          organizationId,
          publicId: String(input.countItemId),
          stockCountId: count.publicId,
          inventoryItemId: item.publicId,
          expectedQuantity,
          countedQuantity,
          varianceQuantity,
          status: "reconciled",
          notes: toOptionalString(input.notes),
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: String(input.countItemId) }),
        });
        if (varianceQuantity !== 0) {
          const movement = await createMovementRecord(tx, organizationId, item.publicId, {
            movementType: "adjustment",
            quantity: varianceQuantity,
            stockBefore: expectedQuantity,
            stockAfter: countedQuantity,
            unitCost: item.costPrice,
            referenceType: "stock_count",
            referenceId: count.publicId,
            notes: toOptionalString(input.notes) ?? toOptionalString(args.notes),
            publicId: input.movementId ? String(input.movementId) : undefined,
            syncId: input.movementId ? String(input.movementId) : undefined,
          });
          if (movement) mappedMovements.push(mapMovement(movement, item.publicId));
        }
        const patched = await getItem(tx, organizationId, item.publicId);
        if (patched) {
          mappedInventoryItems.push(await mapInventoryItem(tx, patched, { includeSuppliers: true, includeMovements: true }));
        }
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "inventory_item", before: item, after: patched },
        );
      }

      const stockCount = await mapStockCount(tx, count);
      return {
        result: { stockCount, countItems: stockCount.items, movements: mappedMovements, inventoryItems: mappedInventoryItems },
        touchedSyncIds: [
          String(count.syncId ?? count.publicId),
          ...stockCount.items.map((item) => item.id),
          ...mappedMovements.map((movement) => movement.id),
        ],
        entityKinds,
      };
    },
  );
};

// ── opening stock from a file ──────────────────────────────────────────────

const OPENING_STOCK_FIELDS = ["sku", "name", "quantity", "costPrice", "unit", "location"] as const;

/**
 * Checks every row of an opening stock import. Its item is the live one with
 * the row's SKU at the row's location (the one it names, else the default), or
 * a new item, which needs a name. An item that already has stock movements is
 * refused: an import never overwrites stock.
 */
async function checkOpeningStock(db: Db, orgId: string, args: Record<string, any>) {
  const location = await importLocationMatcher(db, orgId);
  const seen = new Set<string>();
  return checkRows(args as ImportRequest, OPENING_STOCK_FIELDS, openingStockCells, async (values) => {
    if (!values.sku) throw new FieldError("sku", "SKU is required");
    if (values.quantity == null) throw new FieldError("quantity", "Quantity is required");
    const quantity = importAmount(values, "quantity", "Quantity must be a number of 0 or more")!;
    const costPrice = importAmount(values, "costPrice", "Cost price must be a number of 0 or more") ?? 0;
    const { locationId, locationName } = location(values.location);
    const [item] = await db
      .select()
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.organizationId, orgId),
          eq(inventoryItems.sku, values.sku),
          eq(inventoryItems.locationId, locationId),
          isNull(inventoryItems.deletedAt),
        ),
      )
      .limit(1);
    if (!item && !values.name) throw new FieldError("name", "Item name is required for a new item");
    // Tracked stock enters only through movements carrying serial or lot detail.
    if (item && itemTrackingMode(item)) throw new FieldError("sku", "This item is serial/lot-tracked, so its stock is left as it is");
    const identity = JSON.stringify([values.sku, locationId]);
    if (seen.has(identity)) throw new FieldError("sku", "This item is in the file more than once");
    seen.add(identity);
    const [movement] = item
      ? await db
          .select({ id: inventoryStockMovements.id })
          .from(inventoryStockMovements)
          .where(
            and(
              eq(inventoryStockMovements.organizationId, orgId),
              eq(inventoryStockMovements.inventoryItemId, item.publicId),
              isNull(inventoryStockMovements.deletedAt),
            ),
          )
          .limit(1)
      : [];
    if (movement) throw new FieldError("sku", "This item already has stock movements, so its stock is left as it is");
    return {
      sku: values.sku,
      name: item?.itemName ?? values.name,
      quantity,
      costPrice: item ? Number(item.costPrice ?? 0) : costPrice,
      unit: item?.unitOfMeasure ?? values.unit ?? null,
      locationId,
      locationName,
      itemId: item?.publicId ?? null,
    };
  });
}

/** inventory.getOpeningStockImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getOpeningStockImportPreview: RpcHandler = async ({ db, session, args }) => {
  const { records, errors } = await checkOpeningStock(db, session.organizationId, args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
};

/**
 * inventory.importOpeningStock: each row's stock as one initial stock movement
 * (reference "import", the import's client mutation id), creating the item when
 * it has none, in one write transaction, or nothing. Undoing the import from
 * History removes those movements and puts the stock back (./local/reverse.ts).
 */
const importOpeningStock: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return await runImport(
    { pool, session, args },
    {
      operationName: "inventory.importOpeningStock",
      entityType: "opening_stock_import",
      entityKinds: ["inventoryItems", "inventoryStockMovements"],
      check: (tx) => checkOpeningStock(tx, orgId, args),
      write: async (tx, { itemId, quantity, locationId, locationName: _shown, ...fields }) => {
        const now = Date.now();
        const existing = itemId ? await getItem(tx, orgId, itemId) : null;
        const publicId =
          existing?.publicId ?? (await allocatePublicId("inventoryItems", publicIdTaken(tx, inventoryItems, orgId)));
        if (existing) {
          await tx
            .update(inventoryItems)
            .set({ currentStock: quantity, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(inventoryItems.version) })
            .where(eq(inventoryItems.id, existing.id));
        } else {
          await tx.insert(inventoryItems).values({
            organizationId: orgId,
            publicId,
            createdAt: now,
            locationId,
            ...buildCreateSyncFields({ now, userId, syncId: publicId }),
            ...itemFields({ ...fields, currentStock: quantity }, null),
          });
        }
        await createMovementRecord(tx, orgId, publicId, {
          movementType: "initial",
          quantity,
          stockBefore: Number(existing?.currentStock ?? 0),
          stockAfter: quantity,
          unitCost: fields.costPrice,
          referenceType: "import",
          referenceId: String(args.clientMutationId),
          notes: "Opening stock",
        });
        const item = await getItem(tx, orgId, publicId);
        await logEntityActivity(
          { db: tx, session, args },
          existing
            ? { action: "update", entityType: "inventory_item", before: existing, after: item }
            : { action: "create", entityType: "inventory_item", after: item },
        );
        return publicId;
      },
    },
  );
};

/**
 * Cycle counting: active items that track stock and are due for a count, never
 * counted or last counted more than `days` ago, longest-waiting first.
 * Serial- and lot-tracked items are left out: counts cannot adjust them.
 */
export function countDueItems(
  items: ReadonlyArray<Pick<Item, "publicId" | "itemName" | "sku" | "currentStock" | "isActive" | "trackStock" | "trackingMode" | "deletedAt">>,
  counts: ReadonlyArray<Pick<Count, "publicId" | "completedAt" | "createdAt" | "deletedAt">>,
  countItems: ReadonlyArray<Pick<CountItem, "stockCountId" | "inventoryItemId" | "deletedAt">>,
  days: number,
  now = Date.now(),
) {
  const countAt = new Map<string, number>();
  for (const c of counts) {
    if (c.deletedAt == null) countAt.set(c.publicId, Number(c.completedAt ?? c.createdAt ?? 0));
  }
  const lastCounted = new Map<string, number>();
  for (const ci of countItems) {
    const at = ci.deletedAt == null ? countAt.get(ci.stockCountId) : undefined;
    if (at && at > (lastCounted.get(ci.inventoryItemId) ?? 0)) lastCounted.set(ci.inventoryItemId, at);
  }
  const cutoff = now - days * 86_400_000;
  return items
    .filter(
      (i) =>
        i.deletedAt == null &&
        i.isActive !== false &&
        i.trackStock !== false &&
        !itemTrackingMode(i) &&
        (lastCounted.get(i.publicId) ?? 0) < cutoff,
    )
    .map((i) => {
      const at = lastCounted.get(i.publicId);
      return {
        id: i.publicId,
        name: i.itemName,
        sku: i.sku,
        currentStock: Number(i.currentStock ?? 0),
        lastCountedAt: at ?? null,
        daysSinceCount: at ? Math.floor((now - at) / 86_400_000) : null,
      };
    })
    .sort((a, b) => (a.lastCountedAt ?? 0) - (b.lastCountedAt ?? 0));
}

const listCountDueItems: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const days = Math.min(365, Math.max(1, Math.trunc(Number(args.days)) || 90));
  const [items, counts, countItems] = await Promise.all([
    liveItems(db, orgId),
    db.select().from(inventoryStockCounts).where(eq(inventoryStockCounts.organizationId, orgId)),
    db.select().from(inventoryStockCountItems).where(eq(inventoryStockCountItems.organizationId, orgId)),
  ]);
  return countDueItems(items, counts, countItems, days);
};

export const inventoryHandlers: Record<string, RpcHandler> = {
  "inventory.listInventoryCategories": listInventoryCategories,
  "inventory.upsertInventoryCategory": upsertInventoryCategory,
  "inventory.deleteInventoryCategory": deleteInventoryCategory,
  "inventory.listInventoryItems": listInventoryItems,
  "inventory.getInventoryItem": getInventoryItem,
  "inventory.upsertInventoryItem": upsertInventoryItem,
  "inventory.deleteInventoryItem": deleteInventoryItem,
  "inventory.listStockMovements": listStockMovements,
  "inventory.createStockMovement": createStockMovement,
  "inventory.transferStock": transferStock,
  "inventory.listLowStockItems": listLowStockItems,
  "inventory.listStockCounts": listStockCounts,
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listCountDueItems": listCountDueItems,
  "inventory.listStockLevels": listStockLevels,
  "inventory.getOpeningStockImportPreview": getOpeningStockImportPreview,
  "inventory.importOpeningStock": importOpeningStock,
};

export const inventoryMutations = [
  "inventory.upsertInventoryCategory",
  "inventory.deleteInventoryCategory",
  "inventory.upsertInventoryItem",
  "inventory.deleteInventoryItem",
  "inventory.createStockMovement",
  "inventory.transferStock",
  "inventory.reconcileStockCount",
  "inventory.importOpeningStock",
];
