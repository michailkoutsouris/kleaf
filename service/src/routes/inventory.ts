// Inventory on the business file (ADR-0002): categories, items with their item
// suppliers and mandatory location, stock movements (with the serial or lot
// detail of tracked items, ./tracking.ts), transfers between locations, the
// low-stock list, stock counts and the count-due list.
import { RECENT_LIST_DEFAULT } from "../../../src/shared/field-limits";
import { roundQuantity } from "../../../src/shared/rounding";
import { and, desc, eq, isNull } from "drizzle-orm";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";

import { logEntityActivity } from "../local/activity";
import { runBulkChange } from "../local/bulk";
import type { LocalDb as Db } from "../local/database";
import { checkImportRows as checkRows, FieldError, importAmount, runImport, type ImportRequest } from "../local/imports";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { assertStockAvailable, isLowStock, movementDelta, moveStock, recordOpeningStock, supplierPrices } from "../local/stock";
import { inventoryCategories, inventoryItems, inventoryItemSuppliers, inventoryStockCountItems, inventoryStockCounts, inventoryStockMovements, inventorySuppliers, type InventoryItem as Item, type InventoryStockMovement as Movement, createStamp } from "../local/schema";
import { COUNT_DUE_DAYS, isActiveStatus } from "../../../src/shared/vocabularies";
import { HttpError } from "../lib/rpc-error";
import { openingStockCells } from "../../../src/shared/rpc-schemas/inventory";
import { importLocationMatcher, optionalLocation, requireLocation, resolveLocation } from "./locations";
import { readSettings, requireTaxGroup } from "../local/business-settings";
import { roundMoney } from "../../../src/shared/rounding";
import {
  applyTrackedDecrease,
  applyTrackedIncrease,
  itemTrackingMode,
  requestedDetail,
  transferTracked,
} from "../local/stock";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { assertVersion, findForUpsert, findLive, softDelete, updateVersioned, type HistoryCtx, recordNotFound, asEntered } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";
import { matchesFields, SEARCH_FIELDS } from "../../../src/shared/search";
import { dateInTimeZone, daysBetween } from "../../../src/shared/business-dates";

type Category = typeof inventoryCategories.$inferSelect;
type Count = typeof inventoryStockCounts.$inferSelect;
type CountItem = typeof inventoryStockCountItems.$inferSelect;


function categoryResponse(c: Category, itemCount: number) {
  return {
    id: c.publicId,
    name: c.name,
    description: c.description ?? undefined,
    parentId: c.parentCategoryId ?? undefined,
    sortOrder: c.sortOrder ?? 0,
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
      const requestedId = args.id ? normalizePublicId(args.id) : null;
      const parentId = args.parentId ? normalizePublicId(args.parentId) : null;
      const parent = parentId ? await findLive(tx, inventoryCategories, parentId) : null;
      if (parentId && !parent) throw recordNotFound("inventory_category");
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
        sortOrder: args.sortOrder ?? 0,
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
          ...createStamp(now),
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
    await softDelete({ db: tx, session, args }, inventoryCategories, { id: args.id, expectedVersion, entityType: "inventory_category" });
    return { result: { success: true } };
  }));

function mapMovement(m: Movement, itemPublicId?: string) {
  return {
    id: m.publicId,
    itemId: itemPublicId,
    movementType: m.movementType,
    quantity: m.quantity ?? 0,
    stockBefore: m.stockBefore ?? undefined,
    stockAfter: m.stockAfter ?? undefined,
    unitCost: m.unitCost ?? undefined,
    costBasis: m.costBasis ?? undefined,
    referenceType: m.referenceType ?? undefined,
    referenceId: m.referenceId ?? undefined,
    batchNumber: m.batchNumber ?? undefined,
    expiryDate: m.expiryDate ?? undefined,
    notes: m.notes ?? undefined,
    createdAt: m.createdAt,
  };
}

function itemBase(
  item: Item,
  related: {
    category?: { publicId: string; name: string } | null;
    primarySupplier?: { publicId: string; name: string } | null;
  },
) {
  const currentStock = item.currentStock ?? 0;
  const cat = related.category;
  const sup = related.primarySupplier;
  return {
    id: item.publicId,
    sku: item.sku,
    barcode: item.barcode ?? undefined,
    name: item.name,
    description: item.description ?? undefined,
    categoryId: cat?.publicId ?? undefined,
    categoryName: cat?.name ?? undefined,
    locationId: item.locationId ?? undefined,
    unit: item.unit ?? DEFAULT_UNIT,
    costPrice: item.costPrice ?? 0,
    sellingPrice: item.sellingPrice ?? undefined,
    wholesalePrice: item.wholesalePrice ?? undefined,
    currentStock,
    minimumStock: item.minimumStock ?? 0,
    reorderQuantity: item.reorderQuantity ?? 1,
    primarySupplierId: sup?.publicId ?? undefined,
    primarySupplierName: sup?.name ?? undefined,
    weightKg: item.weightKg ?? undefined,
    status: item.isActive === false ? ("inactive" as const) : ("active" as const),
    trackStock: item.trackStock !== false,
    allowNegativeStock: Boolean(item.allowNegativeStock),
    trackingMode: item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : null,
    warrantyMonths: item.warrantyMonths ?? null,
    taxGroupId: item.taxGroupId ?? null,
    notes: item.notes ?? undefined,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    version: item.version,
    lowStock: isLowStock(item),
  };
}

/**
 * An item's supplier links, the preferred one first. The item names its preferred supplier; a link's own
 * flag only says which one is meant where that supplier has two (a piece and a box).
 */
async function itemSuppliers(db: Db, item: Item) {
  const [links, supRows] = await Promise.all([
    db
      .select()
      .from(inventoryItemSuppliers)
      .where(and(eq(inventoryItemSuppliers.inventoryItemId, item.publicId), isNull(inventoryItemSuppliers.deletedAt))),
    db.select().from(inventorySuppliers).where(isNull(inventorySuppliers.deletedAt)),
  ]);
  const byId = new Map(supRows.map((s) => [s.publicId, s]));
  const live = links.filter((l) => byId.has(l.supplierId));
  const ofPreferred = live.filter((l) => l.supplierId === item.primarySupplierId);
  const preferred = ofPreferred.find((l) => l.isPrimary) ?? ofPreferred[0];
  return live
    .sort((l, r) => Number(r === preferred) - Number(l === preferred))
    .map((l) => ({
      id: l.publicId,
      supplierId: l.supplierId,
      supplierName: byId.get(l.supplierId)?.name ?? undefined,
      supplierSku: l.supplierSku ?? undefined,
      costPrice: l.costPrice ?? undefined,
      leadTimeDays: l.leadTimeDays ?? undefined,
      minimumOrderQty: l.minimumOrderQty ?? undefined,
      isPrimary: l === preferred,
    }));
}

/** The last written first: one save can write several movements in the same millisecond. */
const newestFirst = [desc(inventoryStockMovements.createdAt), desc(asEntered)];

/** An item's last 20 stock movements, newest first. */
async function recentMovementsOf(db: Db, itemPublicId: string) {
  const moves = await db
    .select()
    .from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.inventoryItemId, itemPublicId), isNull(inventoryStockMovements.deletedAt)))
    .orderBy(...newestFirst)
    .limit(20);
  return moves.map((m) => mapMovement(m, itemPublicId));
}

async function mapInventoryItem(db: Db, item: Item, opts?: { includeSuppliers?: boolean; includeMovements?: boolean }) {
  const [cat, sup] = await Promise.all([
    item.categoryId ? findLive(db, inventoryCategories, item.categoryId) : null,
    item.primarySupplierId ? findLive(db, inventorySuppliers, item.primarySupplierId) : null,
  ]);
  const base = itemBase(item, {
    category: cat ? { publicId: cat.publicId, name: cat.name } : null,
    primarySupplier: sup ? { publicId: sup.publicId, name: sup.name } : null,
  });

  const [suppliers, recentMovements] = await Promise.all([
    opts?.includeSuppliers ? itemSuppliers(db, item) : undefined,
    opts?.includeMovements ? recentMovementsOf(db, item.publicId) : undefined,
  ]);
  return { ...base, suppliers, recentMovements };
}


export const listInventoryItems = defineHandler("inventory.listInventoryItems", async ({ db, args }) => {
  // A whole list: every live item unless the caller asks for fewer.
  const limit = args.limit;
  const q = args.q?.trim() ?? "";

  const [allItems, cats, sups] = await Promise.all([
    liveItems(db),
    db.select().from(inventoryCategories),
    db.select().from(inventorySuppliers).where(isNull(inventorySuppliers.deletedAt)),
  ]);

  let items = allItems;
  if (args.categoryId) items = items.filter((i) => i.categoryId === normalizePublicId(String(args.categoryId)));
  if (args.supplierId) items = items.filter((i) => i.primarySupplierId === normalizePublicId(String(args.supplierId)));
  if (args.status) {
    const wantActive = isActiveStatus(args.status);
    items = items.filter((i) => (i.isActive !== false) === wantActive);
  }
  if (args.lowStock) {
    items = items.filter(isLowStock);
  }
  if (q) {
    items = items.filter((i) => matchesFields(SEARCH_FIELDS.inventoryItem({ ...i, id: i.publicId }), q));
  }

  const catById = new Map(cats.map((c) => [c.publicId, c]));
  const supById = new Map(sups.map((s) => [s.publicId, s]));

  const mapped = items
    .sort((l, r) => l.name.localeCompare(r.name))
    .slice(0, limit)
    .map((i) => {
      const cat = i.categoryId ? catById.get(i.categoryId) : null;
      const sup = i.primarySupplierId ? supById.get(i.primarySupplierId) : null;
      return itemBase(i, {
        category: cat && cat.deletedAt == null ? { publicId: cat.publicId, name: cat.name } : null,
        primarySupplier: sup && sup.deletedAt == null ? { publicId: sup.publicId, name: sup.name } : null,
      });
    });

  return mapped;
});

const getInventoryItem = defineHandler("inventory.getInventoryItem", async ({ db, args }) => {
  const item = await findLive(db, inventoryItems, String(args.id));
  if (!item) return null;
  return mapInventoryItem(db, item, { includeSuppliers: true, includeMovements: true });
});

/** What an inventory item save stores from its arguments; the caller resolves its category and primary supplier. */
function itemFields(args: Record<string, any>, existing: Item | null, currency: string) {
  return {
    sku: String(args.sku ?? "").trim(),
    barcode: toOptionalString(args.barcode),
    name: String(args.name ?? "").trim(),
    description: toOptionalString(args.description),
    categoryId: null as string | null,
    primarySupplierId: null as string | null,
    unit: toOptionalString(args.unit) ?? DEFAULT_UNIT,
    // Money fields round to the business currency; quantity columns round on save.
    costPrice: roundMoney(args.costPrice ?? 0, currency),
    sellingPrice: args.sellingPrice == null ? null : roundMoney(args.sellingPrice, currency),
    wholesalePrice: args.wholesalePrice == null ? null : roundMoney(args.wholesalePrice, currency),
    currentStock: args.currentStock ?? existing?.currentStock ?? 0,
    minimumStock: args.minimumStock ?? 0,
    reorderQuantity: args.reorderQuantity ?? 1,
    weightKg: args.weightKg ?? null,
    trackStock: args.trackStock !== false,
    allowNegativeStock: Boolean(args.allowNegativeStock),
    notes: toOptionalString(args.notes),
    // An edit without a status or a tracking mode keeps the item's.
    isActive: args.status == null && existing ? existing.isActive : isActiveStatus(args.status),
    trackingMode: itemTrackingMode(args.trackingMode === undefined ? (existing ?? {}) : args),
    warrantyMonths:
      args.warrantyMonths === undefined ? (existing?.warrantyMonths ?? null) : args.warrantyMonths,
  };
}

/**
 * Creates an inventory item with fields built by `itemFields` (the save's
 * rules), records its opening stock movement when the caller passes one, and
 * logs it to History: an item save and an opening-stock import row both create
 * one this way. `publicId` is the id the caller proposed, if any.
 */
async function insertInventoryItem(
  ctx: HistoryCtx,
  fields: ReturnType<typeof itemFields> & { locationId: string; taxGroupId?: string | null },
  opening: Parameters<typeof recordOpeningStock>[2] | null,
  publicId?: string,
): Promise<Item> {
  // Tracked stock enters only through movements carrying serial or lot detail.
  if (fields.trackingMode && fields.currentStock !== 0) {
    throw new HttpError(400, "Tracked items start at 0 stock — receive units with serial/lot detail");
  }
  const [saved] = await ctx.db.insert(inventoryItems).values({
    publicId: publicId ?? allocatePublicId(ctx.db, "inventoryItems"),
    ...createStamp(Date.now()),
    ...fields,
  }).returning();
  if (opening) await recordOpeningStock(ctx.db, saved!, opening);
  await logEntityActivity(ctx, { action: "create", entityType: "inventory_item", before: null, after: saved! });
  return saved!;
}

const upsertInventoryItem = defineHandler("inventory.upsertInventoryItem", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(args.id) : null;
      const categoryId = args.categoryId ? normalizePublicId(args.categoryId) : null;
      const primarySupplierId = args.primarySupplierId ? normalizePublicId(args.primarySupplierId) : null;
      const existing = requestedId ? await findForUpsert(tx, inventoryItems, requestedId, expectedVersion) : null;
      const category = categoryId ? await findLive(tx, inventoryCategories, categoryId) : null;
      if (categoryId && !category) throw recordNotFound("inventory_category");
      const primarySupplier = primarySupplierId ? await findLive(tx, inventorySuppliers, primarySupplierId) : null;
      if (primarySupplierId && !primarySupplier) throw recordNotFound("inventory_supplier");
      const locationId =
        await optionalLocation(tx, args.locationId);
      const { currency } = await readSettings(tx);
      const payload = {
        ...itemFields(args, existing, currency),
        categoryId: category?.publicId ?? null,
        primarySupplierId: primarySupplier?.publicId ?? null,
        taxGroupId:
          args.taxGroupId === undefined ? (existing?.taxGroupId ?? null) : await requireTaxGroup(tx, args.taxGroupId),
      };
      if (existing) {
        // Read before its stock moved: that is the conflict to tell, not the old stock it carries.
        assertVersion(existing, expectedVersion);
        const stock = existing.currentStock ?? 0;
        if (payload.trackingMode !== itemTrackingMode(existing) && stock !== 0) {
          throw new HttpError(409, "Tracking mode can only change while the item's stock is 0");
        }
        if (itemTrackingMode(existing) && payload.currentStock !== stock) {
          throw new HttpError(409, '"{{item}}" is serial/lot-tracked: change its stock with a movement carrying serial/lot detail', { item: existing.name });
        }
        // Stock changes only through movements, so that every change of it shows in the item's stock history.
        if (payload.currentStock !== stock) {
          throw new HttpError(409, 'Change the stock of "{{item}}" with a stock movement or a count, not by editing the item', { item: existing.name });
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
        await insertInventoryItem(
          { db: tx, session, args },
          { ...payload, locationId: locationId ?? (await resolveLocation(tx, undefined)) },
          payload.currentStock > 0 ? { movementType: "initial", unitCost: payload.costPrice, referenceType: "manual", referenceId: null } : null,
          publicId,
        );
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
          const linked = await findLive(tx, inventorySuppliers, supplierInput.supplierId);
          if (!linked) throw recordNotFound("inventory_supplier");
          await tx.insert(inventoryItemSuppliers).values({ publicId: allocatePublicId(tx, "inventoryItemSuppliers"),
            inventoryItemId: publicId,
            supplierId: linked.publicId,
            supplierSku: toOptionalString(supplierInput.supplierSku),
            costPrice: supplierInput.costPrice === undefined ? null : roundMoney(supplierInput.costPrice ?? 0, currency),
            leadTimeDays: supplierInput.leadTimeDays ?? null,
            minimumOrderQty:
              supplierInput.minimumOrderQty === undefined ? null : (supplierInput.minimumOrderQty ?? 1),
            isPrimary: Boolean(supplierInput.isPrimary),
            ...createStamp(now),
          });
        }
      }
      const item = await findLive(tx, inventoryItems, publicId);
      if (!item) throw new HttpError(500, "Item could not be saved");
      if (existing) {
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "inventory_item", before: existing, after: item });
      }
      return { result: await mapInventoryItem(tx, item, { includeSuppliers: true, includeMovements: true }) };
    },
  );
});

const deleteInventoryItem = defineHandler("inventory.deleteInventoryItem", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, inventoryItems, { id: args.id, expectedVersion, entityType: "inventory_item" });
    return { result: { success: true } };
  }));

/** inventory.updateInventoryItems: a category, main supplier, tax group, status or price on many items at once. A price is the item's alone, never that of the product sold from it. */
const updateInventoryItems = defineHandler("inventory.updateInventoryItems", async ({ pool, session, args }) =>
  runBulkChange({ pool, session, args }, {
    table: inventoryItems,
    entityType: "inventory_item_bulk",
    fields: async (tx) => {
      const { categoryId, primarySupplierId, taxGroupId, status } = args.set ?? {};
      const category = categoryId ? await findLive(tx, inventoryCategories, categoryId) : undefined;
      if (category === null) throw recordNotFound("inventory_category");
      const supplier = primarySupplierId ? await findLive(tx, inventorySuppliers, primarySupplierId) : undefined;
      if (supplier === null) throw recordNotFound("inventory_supplier");
      return {
        categoryId: category?.publicId,
        primarySupplierId: supplier?.publicId,
        taxGroupId: taxGroupId ? await requireTaxGroup(tx, taxGroupId) : undefined,
        isActive: status ? isActiveStatus(status) : undefined,
      };
    },
  }));

const listStockMovements = defineHandler("inventory.listStockMovements", async ({ db, args }) => {
  const limit = args.limit ?? RECENT_LIST_DEFAULT.stockMovements;
  let itemFilter: ReturnType<typeof eq> | undefined;
  if (args.itemId) {
    const item = await findLive(db, inventoryItems, args.itemId);
    if (!item) return [];
    itemFilter = eq(inventoryStockMovements.inventoryItemId, item.publicId);
  }
  const movements = await db
    .select()
    .from(inventoryStockMovements)
    .where(and(isNull(inventoryStockMovements.deletedAt), itemFilter))
    .orderBy(...newestFirst)
    .limit(limit);
  return movements.map((m) => mapMovement(m, m.inventoryItemId));
});

const createStockMovement = defineHandler("inventory.createStockMovement", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const item = await findLive(tx, inventoryItems, args.itemId);
      if (!item) throw recordNotFound("inventory_item");
      const movementType = args.movementType;
      const stockBefore = item.currentStock ?? 0;
      const stockChange = movementDelta(movementType, args.quantity);
      const stockAfter = roundQuantity(stockBefore + stockChange);
      assertStockAvailable(item, stockAfter);
      const referenceType = args.referenceType ?? "manual";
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
              consumeStatus: "removed",
              refType: referenceType,
              refId: referenceId,
              today: session.today,
            });

      const { currency } = await readSettings(tx);
      const { movement } = await moveStock(tx, item, {
        movementType,
        delta: stockChange,
        expectedVersion,
        unitCost: args.unitCost !== undefined ? (args.unitCost == null ? null : roundMoney(args.unitCost, currency)) : item.costPrice,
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

const listSupplierPrices = defineHandler("inventory.listSupplierPrices", async ({ db, args }) =>
  [...supplierPrices(db, normalizePublicId(args.supplierId))].map(([itemId, costPrice]) => ({ itemId, costPrice })));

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
  const { quantity } = args;
  if (quantity <= 0) {
    throw new HttpError(400, "Quantity must be a positive number");
  }
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const source = await findLive(tx, inventoryItems, args.itemId);
      if (!source) throw recordNotFound("inventory_item");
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
      // (its storage notes), holding what the transfer brings.
      const {
        id: _id, publicId: _publicId, createdAt: _createdAt, updatedAt: _updatedAt, version: _version, deletedAt: _deletedAt,
        notes: _notes, ...copy
      } = source;
      const now = Date.now();
      const destination = existingDestination ?? (await tx.insert(inventoryItems).values({
        ...copy,
        publicId: allocatePublicId(tx, "inventoryItems"),
        ...createStamp(now),
        locationId: toLocationId,
        currentStock: quantity,
        isActive: true,
      }).returning())[0]!;
      const destinationPublicId = destination.publicId;
      if (!existingDestination) {
        // The copy is bought from the same suppliers, at the same prices.
        const links = await tx.select().from(inventoryItemSuppliers).where(and(eq(inventoryItemSuppliers.inventoryItemId, source.publicId), isNull(inventoryItemSuppliers.deletedAt))).orderBy(asEntered);
        for (const { id: _link, publicId: _linkId, ...link } of links) {
          await tx.insert(inventoryItemSuppliers).values({ ...link, publicId: allocatePublicId(tx, "inventoryItemSuppliers"), inventoryItemId: destinationPublicId, ...createStamp(now) });
        }
      }
      // Refused here, before the serials or lots move, when the source lacks the stock.
      assertStockAvailable(source, roundQuantity((source.currentStock ?? 0) - quantity));
      // The same serials or lots leave the source and arrive at the destination.
      const trackingDetail = transferTracked(tx, {
        sourceItem: source,
        destItem: destination,
        quantity,
        detail: requestedDetail(args),
        refId: outMovementId,
      });
      const transfer = { unitCost: source.costPrice, referenceType: "transfer" as const, referenceId: outMovementId, trackingDetail, notes };
      await moveStock(tx, source, { ...transfer, movementType: "transfer_out", delta: -quantity, expectedVersion, movementId: outMovementId });
      if (existingDestination) await moveStock(tx, destination, { ...transfer, movementType: "transfer_in", delta: quantity });
      else await recordOpeningStock(tx, destination, { ...transfer, movementType: "transfer_in" });
      const updatedSource = (await findLive(tx, inventoryItems, source.publicId))!;
      const updatedDestination = (await findLive(tx, inventoryItems, destinationPublicId))!;
      // Transfers move stock across two items (and possibly serials/lots); undo cannot safely split them apart.
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "inventory_item", before: source, after: updatedSource, reversible: false },
      );
      await logEntityActivity(
        { db: tx, session, args },
        existingDestination
          ? { action: "update", entityType: "inventory_item", before: existingDestination, after: updatedDestination, reversible: false }
          : { action: "create", entityType: "inventory_item", before: null, after: updatedDestination, reversible: false },
      );
      return {
        result: {
          sourceItemId: updatedSource.publicId,
          sourceStock: updatedSource.currentStock ?? 0,
          destinationItemId: updatedDestination.publicId,
          destinationStock: updatedDestination.currentStock ?? 0,
          destinationCreated: !existingDestination,
          transferReference: outMovementId,
        },
      };
    },
  );
});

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
    locationId: count.locationId ?? undefined,
    completedAt: count.completedAt ?? undefined,
    notes: count.notes ?? undefined,
    createdAt: count.createdAt,
    updatedAt: count.updatedAt,
    items: items.map((i) => mapStockCountItem(i, count.publicId)),
  };
}

const listStockCounts = defineHandler("inventory.listStockCounts", async ({ db, args }) => {
  const limit = args.limit ?? RECENT_LIST_DEFAULT.stockCounts;
  const counts = await db
    .select()
    .from(inventoryStockCounts)
    .where(and(isNull(inventoryStockCounts.deletedAt)));
  const recent = counts
    .sort(
      (l, r) => (r.completedAt ?? r.updatedAt) - (l.completedAt ?? l.updatedAt),
    )
    .slice(0, limit);
  return Promise.all(recent.map((c) => mapStockCount(db, c)));
});

/** A reconciled count, its items and movements; a first run also returns the items it changed. */
type ReconcileResult = {
  stockCount: Awaited<ReturnType<typeof mapStockCount>>;
  countItems: ReturnType<typeof mapStockCountItem>[];
  movements: ReturnType<typeof mapMovement>[];
  inventoryItems?: Awaited<ReturnType<typeof mapInventoryItem>>[];
};

/**
 * Reconciles a count of one or more items: each item's stock becomes the
 * counted quantity, with one adjustment movement per item whose stock changed.
 * Serial- and lot-tracked items are refused: their registers are the stock truth.
 */
const reconcileStockCount = defineHandler("inventory.reconcileStockCount", async ({ session, args, pool }) => {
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
      if (inputItems.length === 0) throw new HttpError(400, "At least one counted item is required");
      // A count changes items, not itself: each counted item carries its own version.
      if (expectedVersion != null) throw new HttpError(400, "A count takes each counted item's expectedVersion, not one for the count");
      const countedItemIds = new Set<string>();
      for (const input of inputItems) {
        const itemId = safeNormalizePublicId(input.itemId) ?? String(input.itemId);
        if (countedItemIds.has(itemId)) throw new HttpError(400, "Item {{item}} appears more than once", { item: String(input.itemId) });
        countedItemIds.add(itemId);
      }
      const prepared: { input: any; item: Item }[] = [];
      for (const input of inputItems) {
        const item = await findLive(tx, inventoryItems, String(input.itemId));
        if (!item) throw recordNotFound("inventory_item");
        if (itemTrackingMode(item)) {
          throw new HttpError(409, '"{{item}}" is serial/lot-tracked: adjust it with a stock movement carrying serial/lot detail, not a count', {
            item: item.name,
          });
        }
        // A count sets the stock where the item is kept: counted for another place it would overwrite this one's.
        if (args.locationId && item.locationId && normalizePublicId(args.locationId) !== item.locationId) {
          throw new HttpError(409, '"{{item}}" is kept at another location than the one counted', { item: item.name });
        }
        prepared.push({ input, item });
      }

      const now = Date.now();
      const countPublicId = allocatePublicId(tx, "inventoryStockCounts");
      // The counted location: the one given, else the (first) counted item's.
      const locationId = await resolveLocation(tx, args.locationId, prepared[0].item.locationId);
      await tx.insert(inventoryStockCounts).values({
        publicId: countPublicId,
        countNumber: toOptionalString(args.countNumber) ?? countPublicId,
        locationId,
        completedAt: now,
        notes: toOptionalString(args.notes),
        ...createStamp(now),
      });
      const count = (await findLive(tx, inventoryStockCounts, countPublicId))!;
      const mappedMovements: ReturnType<typeof mapMovement>[] = [];
      const mappedInventoryItems: Awaited<ReturnType<typeof mapInventoryItem>>[] = [];

      for (const { input, item } of prepared) {
        const expectedQuantity = item.currentStock ?? 0;
        const countedQuantity = roundQuantity(input.countedQuantity);
        const varianceQuantity = roundQuantity(countedQuantity - expectedQuantity);
        await tx.insert(inventoryStockCountItems).values({
          publicId: allocatePublicId(tx, "inventoryStockCountItems"),
          stockCountId: count.publicId,
          inventoryItemId: item.publicId,
          expectedQuantity,
          countedQuantity,
          varianceQuantity,
          status: "reconciled",
          notes: toOptionalString(input.notes),
          ...createStamp(now),
        });
        let movementId: string | undefined;
        if (varianceQuantity !== 0) {
          const { movement } = await moveStock(tx, item, {
            movementType: "adjustment",
            delta: varianceQuantity,
            expectedVersion: input.expectedVersion,
            unitCost: item.costPrice,
            referenceType: "stock_count",
            referenceId: count.publicId,
            notes: toOptionalString(input.notes) ?? toOptionalString(args.notes),
          });
          mappedMovements.push(mapMovement(movement, item.publicId));
          movementId = movement.publicId;
        } else {
          assertVersion(item, input.expectedVersion);
        }
        const patched = await findLive(tx, inventoryItems, item.publicId);
        if (patched) {
          mappedInventoryItems.push(await mapInventoryItem(tx, patched, { includeSuppliers: true, includeMovements: true }));
        }
        await logEntityActivity(
          { db: tx, session, args },
          // As a movement by hand: its undo moves the very units it did.
          { action: "update", entityType: "inventory_item", before: item, after: { ...patched, movementId } },
        );
      }

      const stockCount = await mapStockCount(tx, count);
      return {
        result: { stockCount, countItems: stockCount.items, movements: mappedMovements, inventoryItems: mappedInventoryItems },
      };
    },
  );
});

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
      name: item?.name ?? values.name,
      quantity,
      costPrice: item ? item.costPrice ?? 0 : costPrice,
      unit: item?.unit ?? values.unit ?? null,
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
        const { currency } = await readSettings(tx);
        const existing = itemId ? await findLive(tx, inventoryItems, itemId) : null;
        const unitCost = roundMoney(fields.costPrice, currency);
        const opening = { movementType: "initial" as const, unitCost, referenceType: "import" as const, referenceId: String(args.clientMutationId) };
        if (!existing) {
          const fieldsWithStock = itemFields({ ...fields, costPrice: unitCost, currentStock: quantity }, null, currency);
          return (await insertInventoryItem({ db: tx, session, args }, { ...fieldsWithStock, locationId }, opening)).publicId;
        }
        await moveStock(tx, existing, { ...opening, delta: quantity - (existing.currentStock ?? 0) });
        const item = await findLive(tx, inventoryItems, existing.publicId);
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "inventory_item", before: existing, after: item });
        return existing.publicId;
      },
    },
  );
});

/**
 * Cycle counting: active items that track stock and are due for a count, never
 * counted or last counted `days` or more business days ago (by the business
 * date, not the clock: a count stays fresh all its last day), longest-waiting first.
 * Serial- and lot-tracked items are left out: counts cannot adjust them.
 */
function countDueItems(
  items: ReadonlyArray<Pick<Item, "publicId" | "name" | "sku" | "currentStock" | "isActive" | "trackStock" | "trackingMode" | "deletedAt">>,
  counts: ReadonlyArray<Pick<Count, "publicId" | "completedAt" | "createdAt" | "deletedAt">>,
  countItems: ReadonlyArray<Pick<CountItem, "stockCountId" | "inventoryItemId" | "deletedAt">>,
  days: number,
  { today, timeZone }: { today: string; timeZone: string },
) {
  const countAt = new Map<string, number>();
  for (const c of counts) {
    if (c.deletedAt == null) countAt.set(c.publicId, c.completedAt ?? c.createdAt ?? 0);
  }
  const lastCounted = new Map<string, number>();
  for (const ci of countItems) {
    const at = ci.deletedAt == null ? countAt.get(ci.stockCountId) : undefined;
    if (at && at > (lastCounted.get(ci.inventoryItemId) ?? 0)) lastCounted.set(ci.inventoryItemId, at);
  }
  const daysSince = (at: number) => daysBetween(dateInTimeZone(timeZone, at), today);
  return items
    .filter(
      (i) =>
        i.deletedAt == null &&
        i.isActive !== false &&
        i.trackStock !== false &&
        !itemTrackingMode(i) &&
        (!lastCounted.has(i.publicId) || daysSince(lastCounted.get(i.publicId)!) >= days),
    )
    .map((i) => {
      const at = lastCounted.get(i.publicId);
      return {
        id: i.publicId,
        name: i.name,
        sku: i.sku,
        currentStock: i.currentStock ?? 0,
        lastCountedAt: at ?? null,
        daysSinceCount: at ? daysSince(at) : null,
      };
    })
    .sort((a, b) => (a.lastCountedAt ?? 0) - (b.lastCountedAt ?? 0));
}

const listCountDueItems = defineHandler("inventory.listCountDueItems", async ({ db, session, args }) => {
  const days = args.days ?? COUNT_DUE_DAYS;
  const [items, counts, countItems] = await Promise.all([
    liveItems(db),
    db.select().from(inventoryStockCounts),
    db.select().from(inventoryStockCountItems),
  ]);
  return countDueItems(items, counts, countItems, days, session);
});

export const inventoryHandlers = {
  "inventory.listInventoryCategories": listInventoryCategories,
  "inventory.upsertInventoryCategory": upsertInventoryCategory,
  "inventory.deleteInventoryCategory": deleteInventoryCategory,
  "inventory.listInventoryItems": listInventoryItems,
  "inventory.getInventoryItem": getInventoryItem,
  "inventory.upsertInventoryItem": upsertInventoryItem,
  "inventory.updateInventoryItems": updateInventoryItems,
  "inventory.deleteInventoryItem": deleteInventoryItem,
  "inventory.listStockMovements": listStockMovements,
  "inventory.createStockMovement": createStockMovement,
  "inventory.transferStock": transferStock,
  "inventory.listLowStockItems": listLowStockItems,
  "inventory.listSupplierPrices": listSupplierPrices,
  "inventory.listStockCounts": listStockCounts,
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listCountDueItems": listCountDueItems,
  "inventory.getOpeningStockImportPreview": getOpeningStockImportPreview,
  "inventory.importOpeningStock": importOpeningStock,
} satisfies RpcTable<RpcHandler>;
