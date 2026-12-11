// Inventory on the business file (ADR-0002): categories, items with their item
// suppliers and mandatory location, stock movements (with the serial or lot
// detail of tracked items, ./tracking.ts), transfers between locations, the
// low-stock list, stock counts and the count-due list.
import { and, eq, isNull } from "drizzle-orm";

import { iso, toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { checkImportRows as checkRows, FieldError, importAmount, runImport, type ImportRequest } from "../local/imports";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { assertStockAvailable, isLowStock, movementDelta, moveStock, recordOpeningStock } from "../local/stock";
import {
  inventoryCategories,
  inventoryItems,
  inventoryItemSuppliers,
  inventoryStockCountItems,
  inventoryStockCounts,
  inventoryStockMovements,
  inventorySuppliers,
  locations,
  roundTo,
  type InventoryItem as Item,
  type InventoryStockMovement as Movement,
} from "../local/schema";
import { COUNT_DUE_DAYS } from "../../../src/shared/vocabularies";
import { HttpError } from "../lib/rpc-error";
import { openingStockCells } from "../validation/inventory";
import { importLocationMatcher, optionalLocation, requireLocation, resolveLocation } from "./locations";
import { requireTaxGroup } from "../local/business-settings";
import {
  applyTrackedDecrease,
  applyTrackedIncrease,
  itemTrackingMode,
  requestedDetail,
  transferTracked,
} from "./tracking";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { assertVersion, findForUpsert, findLive, softDelete, updateVersioned } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";

type Category = typeof inventoryCategories.$inferSelect;
type Count = typeof inventoryStockCounts.$inferSelect;
type CountItem = typeof inventoryStockCountItems.$inferSelect;


// ── categories ──────────────────────────────────────────────────────────────

function categoryResponse(c: Category, itemCount: number) {
  return {
    id: c.publicId,
    name: c.name,
    description: c.description ?? undefined,
    parentId: c.parentCategoryId ?? undefined,
    sortOrder: Number(c.sortOrder ?? 0),
    itemCount,
    version: c.version,
  };
}

const liveItems = (db: Db) =>
  db
    .select()
    .from(inventoryItems)
    .where(and(isNull(inventoryItems.deletedAt)));

async function mapCategory(db: Db, c: Category) {
  const items = await liveItems(db);
  return categoryResponse(c, items.filter((i) => i.categoryId === c.publicId).length);
}

const listInventoryCategories = defineHandler("inventory.listInventoryCategories", async ({ db }) => {
  const [cats, items] = await Promise.all([
    db.select().from(inventoryCategories),
    liveItems(db),
  ]);
  return cats
    .filter((c) => c.deletedAt == null)
    .map((c) => categoryResponse(c, items.filter((i) => i.categoryId === c.publicId).length))
    .sort((l, r) => (l.sortOrder !== r.sortOrder ? l.sortOrder - r.sortOrder : l.name.localeCompare(r.name)));
});

const upsertInventoryCategory = defineHandler("inventory.upsertInventoryCategory", async ({ pool, session, args }) => {
  const name: string = args.name;
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      const parentId = args.parentId ? normalizePublicId(String(args.parentId)) : null;
      const parent = parentId ? await findLive(tx, inventoryCategories, parentId) : null;
      if (parentId && !parent) throw new HttpError(404, "Parent category not found");
      // A parent that is the category itself or one of its own subcategories would make a loop.
      for (let ancestor = parent, seen = new Set<string>(); requestedId && ancestor && !seen.has(ancestor.publicId); ) {
        if (ancestor.publicId === requestedId) throw new HttpError(409, "A category cannot sit under itself or one of its subcategories");
        seen.add(ancestor.publicId);
        ancestor = ancestor.parentCategoryId ? await findLive(tx, inventoryCategories, ancestor.parentCategoryId) : null;
      }
      const payload = {
        name,
        description: toOptionalString(args.description),
        parentCategoryId: parent?.publicId ?? null,
        sortOrder: Number(args.sortOrder ?? 0),
      };
      const existingCategory = requestedId ? await findForUpsert(tx, inventoryCategories, requestedId, expectedVersion) : null;
      const publicId =
        existingCategory?.publicId ??
        requestedId ??
        allocatePublicId(tx, "inventoryCategories");
      if (existingCategory) {
        await updateVersioned(tx, inventoryCategories, existingCategory, expectedVersion, payload);
      } else {
        const now = Date.now();
        await tx.insert(inventoryCategories).values({
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
          ...payload,
        });
      }
      const category = await findLive(tx, inventoryCategories, publicId);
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
      };
    },
  );
});

const deleteInventoryCategory = defineHandler("inventory.deleteInventoryCategory", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, inventoryCategories, { id: args.id, expectedVersion, what: "Category", entityType: "inventory_category" });
    return { result: { success: true } };
  }));

// ── items + stock ─────────────────────────────────────────────────────────

const finite = (v: unknown, f: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : f;
};
// The same rounding the money() and quantity() columns apply on save.
const sanitizeMoney = (v: unknown, f = 0) => roundTo(finite(v, f), 2);
const sanitizeQuantity = (v: unknown, f = 0) => roundTo(finite(v, f), 3);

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
  };
}

function itemBase(
  item: Item,
  related: {
    category?: { publicId: string; name: string } | null;
    primarySupplier?: { publicId: string; companyName: string } | null;
  },
) {
  const currentStock = Number(item.currentStock ?? 0);
  const cat = related.category;
  const sup = related.primarySupplier;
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
    reorderQuantity: Number(item.reorderQuantity ?? 1),
    primarySupplierId: sup?.publicId ?? undefined,
    primarySupplierName: sup?.companyName ?? undefined,
    location: item.warehouseLocation ?? undefined,
    weightKg: item.weightKg ?? undefined,
    status: item.isActive === false ? ("inactive" as const) : ("active" as const),
    trackStock: item.trackStock !== false,
    allowNegativeStock: Boolean(item.allowNegativeStock),
    trackingMode: item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : null,
    warrantyMonths: item.warrantyMonths ?? null,
    taxGroupId: item.taxGroupId ?? null,
    notes: item.storageNotes ?? undefined,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt ?? item.createdAt),
    version: item.version,
    lowStock: isLowStock(item),
  };
}

/** An item's supplier links, the primary one first. */
async function itemSuppliers(db: Db, itemPublicId: string) {
  const [links, supRows] = await Promise.all([
    db
      .select()
      .from(inventoryItemSuppliers)
      .where(and(eq(inventoryItemSuppliers.inventoryItemId, itemPublicId), isNull(inventoryItemSuppliers.deletedAt))),
    db.select().from(inventorySuppliers),
  ]);
  const byId = new Map(supRows.map((s) => [s.publicId, s]));
  return links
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

/** An item's last 20 stock movements, newest first. */
async function recentMovementsOf(db: Db, itemPublicId: string) {
  const moves = await db
    .select()
    .from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.inventoryItemId, itemPublicId), isNull(inventoryStockMovements.deletedAt)));
  return moves
    .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
    .slice(0, 20)
    .map((m) => mapMovement(m, itemPublicId));
}

async function mapInventoryItem(db: Db, item: Item, opts?: { includeSuppliers?: boolean; includeMovements?: boolean }) {
  const [cat, sup] = await Promise.all([
    item.categoryId ? findLive(db, inventoryCategories, item.categoryId) : null,
    item.primarySupplierId ? findLive(db, inventorySuppliers, item.primarySupplierId) : null,
  ]);
  const base = itemBase(item, {
    category: cat ? { publicId: cat.publicId, name: cat.name } : null,
    primarySupplier: sup ? { publicId: sup.publicId, companyName: sup.companyName } : null,
  });

  const [suppliers, recentMovements] = await Promise.all([
    opts?.includeSuppliers ? itemSuppliers(db, item.publicId) : undefined,
    opts?.includeMovements ? recentMovementsOf(db, item.publicId) : undefined,
  ]);
  return { ...base, suppliers, recentMovements };
}


export const listInventoryItems = defineHandler("inventory.listInventoryItems", async ({ db, args }) => {
  const limit = args.limit ?? 500;
  const q = String(args.q ?? "").trim().toLowerCase();

  const [allItems, cats, sups] = await Promise.all([
    liveItems(db),
    db.select().from(inventoryCategories),
    db.select().from(inventorySuppliers),
  ]);

  let items = allItems;
  if (args.categoryId) items = items.filter((i) => i.categoryId === normalizePublicId(String(args.categoryId)));
  if (args.supplierId) items = items.filter((i) => i.primarySupplierId === normalizePublicId(String(args.supplierId)));
  if (args.status) {
    const wantActive = args.status === "active";
    items = items.filter((i) => (i.isActive !== false) === wantActive);
  }
  if (args.lowStock) {
    items = items.filter(isLowStock);
  }
  if (q) {
    items = items.filter((i) => [i.itemName, i.sku, i.barcode].filter(Boolean).join(" ").toLowerCase().includes(q));
  }

  const catById = new Map(cats.map((c) => [c.publicId, c]));
  const supById = new Map(sups.map((s) => [s.publicId, s]));

  const mapped = items
    .sort((l, r) => l.itemName.localeCompare(r.itemName))
    .slice(0, limit)
    .map((i) => {
      const cat = i.categoryId ? catById.get(i.categoryId) : null;
      const sup = i.primarySupplierId ? supById.get(i.primarySupplierId) : null;
      return itemBase(i, {
        category: cat && cat.deletedAt == null ? { publicId: cat.publicId, name: cat.name } : null,
        primarySupplier: sup && sup.deletedAt == null ? { publicId: sup.publicId, companyName: sup.companyName } : null,
      });
    });

  return mapped;
});

/**
 * Stock levels per item and location, for an agent grant (spec story 131): the
 * inventory list's quantities with an allow-list of fields, so no cost, selling
 * or other price leaves it. By name, then location.
 */
const listStockLevels = defineHandler("inventory.listStockLevels", async (ctx) => {
  const { db, args } = ctx;
  const [items, places] = await Promise.all([
    listInventoryItems({ ...ctx, args: { q: args.query } }) as Promise<ReturnType<typeof itemBase>[]>,
    db.select().from(locations),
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
    .slice(0, args.limit ?? 20);
});

const getInventoryItem = defineHandler("inventory.getInventoryItem", async ({ db, args }) => {
  const item = await findLive(db, inventoryItems, String(args.id));
  if (!item) return null;
  return mapInventoryItem(db, item, { includeSuppliers: true, includeMovements: true });
});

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

const upsertInventoryItem = defineHandler("inventory.upsertInventoryItem", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      const categoryId = args.categoryId ? normalizePublicId(String(args.categoryId)) : null;
      const primarySupplierId = args.primarySupplierId ? normalizePublicId(String(args.primarySupplierId)) : null;
      const existing = requestedId ? await findForUpsert(tx, inventoryItems, requestedId, expectedVersion) : null;
      const category = categoryId ? await findLive(tx, inventoryCategories, categoryId) : null;
      if (categoryId && !category) throw new HttpError(404, "Category not found");
      const primarySupplier = primarySupplierId ? await findLive(tx, inventorySuppliers, primarySupplierId) : null;
      if (primarySupplierId && !primarySupplier) throw new HttpError(404, "Primary supplier not found");
      const locationId =
        await optionalLocation(tx, args.locationId);
      const payload = {
        ...itemFields(args, existing),
        categoryId: category?.publicId ?? null,
        primarySupplierId: primarySupplier?.publicId ?? null,
        taxGroupId:
          args.taxGroupId === undefined ? (existing?.taxGroupId ?? null) : await requireTaxGroup(tx, args.taxGroupId),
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
        allocatePublicId(tx, "inventoryItems");
      const now = Date.now();
      if (existing) {
        await updateVersioned(tx, inventoryItems, existing, expectedVersion, {
          ...payload,
          ...(locationId !== undefined ? { locationId } : {}),
        });
      } else {
        await tx.insert(inventoryItems).values({
          publicId,
          createdAt: now,
          locationId: locationId ?? (await resolveLocation(tx, undefined)),
          ...buildCreateSyncFields({ now }),
          ...payload,
        });
      }
      // The item suppliers sent replace the item's.
      if (Array.isArray(args.suppliers)) {
        await tx
          .update(inventoryItemSuppliers)
          .set({
            deletedAt: now,
            updatedAt: now,
            version: NEXT_VERSION,
          })
          .where(
            and(
              eq(inventoryItemSuppliers.inventoryItemId, publicId),
              isNull(inventoryItemSuppliers.deletedAt),
            ),
          );
        for (const supplierInput of args.suppliers) {
          const linked = await findLive(tx, inventorySuppliers, String(supplierInput.supplierId));
          if (!linked) throw new HttpError(404, "Supplier not found");
          await tx.insert(inventoryItemSuppliers).values({ publicId: allocatePublicId(tx, "inventoryItemSuppliers"),
            inventoryItemId: publicId,
            supplierId: linked.publicId,
            supplierSku: toOptionalString(supplierInput.supplierSku),
            costPrice: supplierInput.costPrice !== undefined ? sanitizeMoney(supplierInput.costPrice, 0) : null,
            leadTimeDays: supplierInput.leadTimeDays ?? null,
            minimumOrderQty:
              supplierInput.minimumOrderQty !== undefined ? sanitizeQuantity(supplierInput.minimumOrderQty, 1) : null,
            isPrimary: Boolean(supplierInput.isPreferred),
            createdAt: now,
            ...buildCreateSyncFields({ now }),
          });
        }
      }
      if (!existing && payload.currentStock > 0) {
        await recordOpeningStock(tx, { publicId, currentStock: payload.currentStock }, {
          movementType: "initial",
          unitCost: payload.costPrice,
          referenceType: "manual",
          referenceId: null,
        });
      }
      const item = await findLive(tx, inventoryItems, publicId);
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
      };
    },
  );
});

const deleteInventoryItem = defineHandler("inventory.deleteInventoryItem", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, inventoryItems, { id: args.id, expectedVersion, what: "Item", entityType: "inventory_item" });
    return { result: { success: true } };
  }));

const listStockMovements = defineHandler("inventory.listStockMovements", async ({ db, args }) => {
  const limit = args.limit ?? 100;
  let itemFilter: ReturnType<typeof eq> | undefined;
  if (args.itemId) {
    const item = await findLive(db, inventoryItems, String(args.itemId));
    if (!item) return [];
    itemFilter = eq(inventoryStockMovements.inventoryItemId, item.publicId);
  }
  const movements = await db
    .select()
    .from(inventoryStockMovements)
    .where(and(isNull(inventoryStockMovements.deletedAt), itemFilter));
  return movements
    .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
    .slice(0, limit)
    .map((m) => mapMovement(m, m.inventoryItemId));
});

const createStockMovement = defineHandler("inventory.createStockMovement", async ({ pool, session, args }) => {
  const movementPublicId = safeNormalizePublicId(args.id) ?? "";
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      // A movement id that already exists is the same movement sent again.
      if (movementPublicId) {
        const existing = await findLive(tx, inventoryStockMovements, movementPublicId);
        if (existing) {
          return {
            result: mapMovement(existing, existing.inventoryItemId),
          };
        }
      }

      const item = await findLive(tx, inventoryItems, String(args.itemId));
      if (!item) throw new HttpError(404, "Item not found");
      const movementType = args.movementType;
      const stockBefore = Number(item.currentStock ?? 0);
      const stockChange = movementDelta(movementType, Number(args.quantity ?? 0));
      const stockAfter = sanitizeQuantity(stockBefore + stockChange);
      assertStockAvailable(item, stockAfter);
      const referenceType = toOptionalString(args.referenceType) ?? "manual";
      const referenceId = toOptionalString(args.referenceId);
      const trackingDetail = !itemTrackingMode(item)
        ? undefined
        : stockChange >= 0
          ? applyTrackedIncrease(tx, {
              item,
              quantity: stockChange,
              detail: requestedDetail(args),
              sourceType: referenceType,
              sourceId: referenceId,
            })
          : applyTrackedDecrease(tx, {
              item,
              quantity: -stockChange,
              detail: requestedDetail(args),
              autoPick: false,
              consumeStatus: movementType === "sale" ? "sold" : "removed",
              refType: referenceType,
              refId: referenceId,
              today: session.today,
            });

      const { movement } = await moveStock(tx, item, {
        movementType,
        delta: stockChange,
        expectedVersion,
        movementId: movementPublicId || undefined,
        unitCost: args.unitCost !== undefined ? args.unitCost : item.costPrice,
        referenceType,
        referenceId: referenceId ?? null,
        batchNumber: toOptionalString(args.batchNumber),
        expiryDate: toOptionalString(args.expiryDate),
        trackingDetail,
        notes: toOptionalString(args.notes),
      });

      await logEntityActivity(
        { db: tx, session, args },
        {
          action: "update",
          entityType: "inventory_item",
          before: item,
          // The movement's id lets History undo move back exactly its serials or lots.
          after: { ...(await findLive(tx, inventoryItems, item.publicId)), movementId: movement.publicId },
        },
      );
      return {
        result: mapMovement(movement, item.publicId),
      };
    },
  );
});

/** Active items that track stock and sit at or below their reorder point. */
const listLowStockItems = defineHandler("inventory.listLowStockItems", async ({ db }) => {
  const items = await liveItems(db);
  const low = items.filter(isLowStock);
  return Promise.all(low.map((i) => mapInventoryItem(db, i)));
});

/**
 * Inter-location stock transfer. Items belong to ONE location, so a transfer
 * decrements the source item and increments (or creates) the sibling item, same
 * SKU, at the destination location. Both sides get linked transfer_out /
 * transfer_in movements (referenceId = the out-movement id), in one transaction.
 */
const transferStock = defineHandler("inventory.transferStock", async ({ session, args, pool }) => {
  const quantity = Math.abs(Number(args.quantity ?? 0));
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new HttpError(400, "Quantity must be a positive number");
  }
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const source = await findLive(tx, inventoryItems, String(args.itemId));
      if (!source) throw new HttpError(404, "Item not found");
      const toLocationId = await requireLocation(tx, args.toLocationId);
      if (source.locationId === toLocationId) {
        throw new HttpError(409, "The item is already at that location");
      }
      const [existingDestination] = await tx
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.sku, source.sku),
            eq(inventoryItems.locationId, toLocationId),
            isNull(inventoryItems.deletedAt),
          ),
        )
        .limit(1);
      const notes = toOptionalString(args.notes);
      const outMovementId = allocatePublicId(tx, "inventoryStockMovements");
      // A destination without the item gets a copy of it, minus what belongs to the source's place
      // (bin, storage notes, reserved stock), holding what the transfer brings.
      const {
        id: _id, publicId: _publicId, createdAt: _createdAt, updatedAt: _updatedAt, version: _version, deletedAt: _deletedAt,
        warehouseLocation: _bin, storageNotes: _storageNotes, reservedStock: _reserved, ...copy
      } = source;
      const now = Date.now();
      const destination = existingDestination ?? (await tx.insert(inventoryItems).values({
        ...copy,
        publicId: allocatePublicId(tx, "inventoryItems"),
        createdAt: now,
        ...buildCreateSyncFields({ now }),
        locationId: toLocationId,
        currentStock: quantity,
        isActive: true,
      }).returning())[0]!;
      const destinationPublicId = destination.publicId;
      // Refused here, before the serials or lots move, when the source lacks the stock.
      assertStockAvailable(source, sanitizeQuantity(Number(source.currentStock ?? 0) - quantity));
      // The same serials or lots leave the source and arrive at the destination.
      const trackingDetail = transferTracked(tx, {
        sourceItem: source,
        destItem: destination,
        quantity,
        detail: requestedDetail(args),
        refId: outMovementId,
      });
      const transfer = { unitCost: source.costPrice, referenceType: "transfer", referenceId: outMovementId, trackingDetail, notes };
      await moveStock(tx, source, { ...transfer, movementType: "transfer_out", delta: -quantity, expectedVersion, movementId: outMovementId });
      if (existingDestination) await moveStock(tx, destination, { ...transfer, movementType: "transfer_in", delta: quantity });
      else await recordOpeningStock(tx, destination, { ...transfer, movementType: "transfer_in" });
      const updatedSource = (await findLive(tx, inventoryItems, source.publicId))!;
      const updatedDestination = (await findLive(tx, inventoryItems, destinationPublicId))!;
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
          destinationCreated: !existingDestination,
          transferReference: outMovementId,
        },
      };
    },
  );
});

// ── stock counts ────────────────────────────────────────────────────────────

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

const liveCountItems = (db: Db, countPublicId: string) =>
  db
    .select()
    .from(inventoryStockCountItems)
    .where(
      and(
        eq(inventoryStockCountItems.stockCountId, countPublicId),
        isNull(inventoryStockCountItems.deletedAt),
      ),
    );

async function mapStockCount(db: Db, count: Count) {
  const items = await liveCountItems(db, count.publicId);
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

const listStockCounts = defineHandler("inventory.listStockCounts", async ({ db, args }) => {
  const limit = args.limit ?? 100;
  const counts = await db
    .select()
    .from(inventoryStockCounts)
    .where(and(isNull(inventoryStockCounts.deletedAt)));
  const recent = counts
    .sort(
      (l, r) => Number(r.completedAt ?? r.updatedAt ?? r.createdAt) - Number(l.completedAt ?? l.updatedAt ?? l.createdAt),
    )
    .slice(0, limit);
  return Promise.all(recent.map((c) => mapStockCount(db, c)));
});

/**
 * Reconciles a count of one or more items: each item's stock becomes the
 * counted quantity, with one adjustment movement per item whose stock changed.
 * The count's public id (`id`) is its identity: sending it again returns the
 * stored count and changes nothing. Serial- and lot-tracked items are refused:
 * their registers are the stock truth.
 */
/** A reconciled count, its items and movements; a first run also returns the items it changed. */
type ReconcileResult = {
  stockCount: Awaited<ReturnType<typeof mapStockCount>>;
  countItems: ReturnType<typeof mapStockCountItem>[];
  movements: ReturnType<typeof mapMovement>[];
  inventoryItems?: Awaited<ReturnType<typeof mapInventoryItem>>[];
};

const reconcileStockCount = defineHandler("inventory.reconcileStockCount", async ({ session, args, pool }) => {
  const countPublicId = String(args.id ?? "").trim();
  if (!countPublicId) throw new HttpError(400, "Stock count ID is required");
  const inputItems: any[] = Array.isArray(args.items) ? args.items : [];
  for (const input of inputItems) {
    const counted = Number(input.countedQuantity);
    if (!Number.isFinite(counted) || counted < 0) {
      throw new HttpError(400, "Counted quantity must be zero or greater");
    }
  }
  return await runMutation<ReconcileResult>(
    { pool, args },
    async ({ tx, expectedVersion }) => {
      const existingCount = await findLive(tx, inventoryStockCounts, countPublicId);
      if (existingCount) {
        const [countItems, movements] = await Promise.all([
          liveCountItems(tx, existingCount.publicId),
          tx
            .select()
            .from(inventoryStockMovements)
            .where(
              and(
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
        };
      }

      if (inputItems.length === 0) throw new HttpError(400, "At least one counted item is required");
      // One version cannot stand for several items: each counted item carries its own.
      if (expectedVersion != null && inputItems.length > 1) {
        throw new HttpError(400, "A count of several items takes each item's expectedVersion, not one for the count");
      }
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
        const item = await findLive(tx, inventoryItems, String(input.itemId));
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
      const locationId = await resolveLocation(tx, args.locationId, prepared[0].item.locationId);
      await tx.insert(inventoryStockCounts).values({
        publicId: countPublicId,
        countNumber: toOptionalString(args.countNumber) ?? countPublicId,
        countType: toOptionalString(args.countType) ?? "single_item",
        status: toOptionalString(args.status) ?? "reconciled",
        locationId,
        completedAt: now,
        notes: toOptionalString(args.notes),
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
      const count = (await findLive(tx, inventoryStockCounts, countPublicId))!;
      const mappedMovements: ReturnType<typeof mapMovement>[] = [];
      const mappedInventoryItems: Awaited<ReturnType<typeof mapInventoryItem>>[] = [];

      for (const { input, item } of prepared) {
        const expectedQuantity = Number(item.currentStock ?? 0);
        const countedQuantity = sanitizeQuantity(input.countedQuantity);
        const varianceQuantity = sanitizeQuantity(countedQuantity - expectedQuantity);
        const itemExpectedVersion = input.expectedVersion ?? expectedVersion;
        await tx.insert(inventoryStockCountItems).values({
          publicId: String(input.countItemId),
          stockCountId: count.publicId,
          inventoryItemId: item.publicId,
          expectedQuantity,
          countedQuantity,
          varianceQuantity,
          status: "reconciled",
          notes: toOptionalString(input.notes),
          createdAt: now,
          ...buildCreateSyncFields({ now }),
        });
        if (varianceQuantity !== 0) {
          const { movement } = await moveStock(tx, item, {
            movementType: "adjustment",
            delta: varianceQuantity,
            expectedVersion: itemExpectedVersion == null ? undefined : Number(itemExpectedVersion),
            movementId: input.movementId ? String(input.movementId) : undefined,
            unitCost: item.costPrice,
            referenceType: "stock_count",
            referenceId: count.publicId,
            notes: toOptionalString(input.notes) ?? toOptionalString(args.notes),
          });
          mappedMovements.push(mapMovement(movement, item.publicId));
        } else {
          assertVersion(item, itemExpectedVersion == null ? undefined : Number(itemExpectedVersion));
        }
        const patched = await findLive(tx, inventoryItems, item.publicId);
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
      };
    },
  );
});

// ── opening stock from a file ──────────────────────────────────────────────

const OPENING_STOCK_FIELDS = ["sku", "name", "quantity", "costPrice", "unit", "location"] as const;

/**
 * Checks every row of an opening stock import. Its item is the live one with
 * the row's SKU at the row's location (the one it names, else the default), or
 * a new item, which needs a name. An item that already has stock movements is
 * refused: an import never overwrites stock.
 */
async function checkOpeningStock(db: Db, args: Record<string, any>) {
  const location = await importLocationMatcher(db);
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
const getOpeningStockImportPreview = defineHandler("inventory.getOpeningStockImportPreview", async ({ db, args }) => {
  const { records, errors } = await checkOpeningStock(db, args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
});

/**
 * inventory.importOpeningStock: each row's stock as one initial stock movement
 * (reference "import", the import's client mutation id), creating the item when
 * it has none, in one write transaction, or nothing. Undoing the import from
 * History removes those movements and puts the stock back (./local/reverse.ts).
 */
const importOpeningStock = defineHandler("inventory.importOpeningStock", async ({ pool, session, args }) => {
  return await runImport(
    { pool, session, args },
    {
      entityType: "opening_stock_import",
      check: (tx) => checkOpeningStock(tx, args),
      write: async (tx, { itemId, quantity, locationId, locationName: _shown, ...fields }) => {
        const now = Date.now();
        const existing = itemId ? await findLive(tx, inventoryItems, itemId) : null;
        const opening = { movementType: "initial" as const, unitCost: fields.costPrice, referenceType: "import", referenceId: String(args.clientMutationId) };
        let publicId: string;
        if (existing) {
          publicId = existing.publicId;
          await moveStock(tx, existing, { ...opening, delta: quantity - Number(existing.currentStock ?? 0) });
        } else {
          const [created] = await tx.insert(inventoryItems).values({
            publicId: allocatePublicId(tx, "inventoryItems"),
            createdAt: now,
            locationId,
            ...buildCreateSyncFields({ now }),
            ...itemFields({ ...fields, currentStock: quantity }, null),
          }).returning();
          publicId = created!.publicId;
          await recordOpeningStock(tx, created!, opening);
        }
        const item = await findLive(tx, inventoryItems, publicId);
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
});

/**
 * Cycle counting: active items that track stock and are due for a count, never
 * counted or last counted more than `days` ago, longest-waiting first.
 * Serial- and lot-tracked items are left out: counts cannot adjust them.
 */
function countDueItems(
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

const listCountDueItems = defineHandler("inventory.listCountDueItems", async ({ db, args }) => {
  const days = args.days ?? COUNT_DUE_DAYS;
  const [items, counts, countItems] = await Promise.all([
    liveItems(db),
    db.select().from(inventoryStockCounts),
    db.select().from(inventoryStockCountItems),
  ]);
  return countDueItems(items, counts, countItems, days);
});

export const inventoryHandlers = {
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
} satisfies RpcTable<RpcHandler>;
