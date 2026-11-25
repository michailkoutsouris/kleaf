// shortcut: the web-era stock counts and count-due list, still on Postgres.
// Inventory items moved to the business file (./inventory.ts); "Lots, expiry
// and stock counts on SQLite" ports these and deletes this file.
import { and, eq } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { requireLocation, resolveRequiredLocation } from "./locationsPostgres";
import { itemTrackingMode, type TrackingDetail } from "./tracking";
import {
  inventoryCategories,
  inventoryItems,
  inventoryItemSuppliers,
  inventoryStockCountItems,
  inventoryStockCounts,
  inventoryStockMovements,
  inventorySuppliers,
  productsServices,
} from "../db/schema";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

const iso = (ms?: number | null) =>
  new Date(Number(ms ?? Date.now())).toISOString();

// FK columns hold the referenced row's publicId (see schema.ts).
// `table` is any org-scoped table exposing id/organizationId/publicId columns.
async function publicIdExists(
  db: Db,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  orgId: string,
  candidate: string,
) {
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate)))
    .limit(1);
  return rows.length > 0;
}

// ── items + stock ─────────────────────────────────────────────────────────

type Item = typeof inventoryItems.$inferSelect;
type Movement = typeof inventoryStockMovements.$inferSelect;
type Count = typeof inventoryStockCounts.$inferSelect;
type CountItem = typeof inventoryStockCountItems.$inferSelect;

const sanitizeQuantity = (v: unknown, f = 0) => {
  const n = Number(v);
  return Math.round((Number.isFinite(n) ? n : f) * 1000) / 1000;
};

async function getItem(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(inventoryItems)
    .where(
      and(
        eq(inventoryItems.organizationId, orgId),
        eq(inventoryItems.publicId, norm),
      ),
    )
    .limit(1);
  const i = rows[0];
  return i && i.deletedAt == null ? i : null;
}

async function getStockCount(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(inventoryStockCounts)
    .where(
      and(
        eq(inventoryStockCounts.organizationId, orgId),
        eq(inventoryStockCounts.publicId, norm),
      ),
    )
    .limit(1);
  const c = rows[0];
  return c && c.deletedAt == null ? c : null;
}

// Catalog link (productsServices) for an inventory item, by publicId FK.
async function getLinkedCatalog(db: Db, itemPublicId: string) {
  const rows = await db
    .select()
    .from(productsServices)
    .where(eq(productsServices.linkedInventoryItemPublicId, itemPublicId));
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

function mapStockCountItem(
  ci: CountItem,
  countPublicId: string,
  itemPublicId?: string,
) {
  return {
    id: ci.publicId,
    stockCountId: countPublicId,
    itemId: itemPublicId ?? "",
    expectedQuantity: ci.expectedQuantity ?? undefined,
    countedQuantity: ci.countedQuantity ?? undefined,
    varianceQuantity: ci.varianceQuantity ?? undefined,
    status: ci.status ?? undefined,
    notes: ci.notes ?? undefined,
  };
}

async function mapStockCount(db: Db, count: Count) {
  const items = await db
    .select()
    .from(inventoryStockCountItems)
    .where(eq(inventoryStockCountItems.stockCountId, count.publicId));
  const visible = items.filter((i) => i.deletedAt == null);
  return {
    id: count.publicId,
    countNumber: count.countNumber ?? undefined,
    countType: count.countType ?? undefined,
    status: count.status ?? undefined,
    scheduledAt: count.scheduledAt ? iso(count.scheduledAt) : undefined,
    completedAt: count.completedAt ? iso(count.completedAt) : undefined,
    notes: count.notes ?? undefined,
    createdAt: iso(count.createdAt),
    updatedAt: iso(count.updatedAt ?? count.createdAt),
    // inventoryItemId already holds the item's publicId (FK convention)
    items: visible.map((i) =>
      mapStockCountItem(i, count.publicId, i.inventoryItemId),
    ),
  };
}

function itemBase(item: Item, related: {
  category?: { publicId: string; name: string } | null;
  primarySupplier?: { publicId: string; companyName: string } | null;
  linkedCatalog?: typeof productsServices.$inferSelect | null;
}) {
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
    unit: item.unitOfMeasure ?? "τεμ.",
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
    notes: item.storageNotes ?? undefined,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt ?? item.createdAt),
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

async function mapInventoryItem(
  db: Db,
  item: Item,
  opts?: { includeSuppliers?: boolean; includeMovements?: boolean },
) {
  const orgId = item.organizationId;
  const [cats, sups, linkedCatalog] = await Promise.all([
    item.categoryId
      ? db.select().from(inventoryCategories).where(
          and(
            eq(inventoryCategories.organizationId, orgId),
            eq(inventoryCategories.publicId, item.categoryId),
          ),
        ).limit(1)
      : Promise.resolve([]),
    item.primarySupplierId
      ? db.select().from(inventorySuppliers).where(
          and(
            eq(inventorySuppliers.organizationId, orgId),
            eq(inventorySuppliers.publicId, item.primarySupplierId),
          ),
        ).limit(1)
      : Promise.resolve([]),
    getLinkedCatalog(db, item.publicId),
  ]);
  const cat = cats[0] && cats[0].deletedAt == null ? cats[0] : null;
  const sup = sups[0] && sups[0].deletedAt == null ? sups[0] : null;

  const base = itemBase(item, {
    category: cat ? { publicId: cat.publicId, name: cat.name } : null,
    primarySupplier: sup
      ? { publicId: sup.publicId, companyName: sup.companyName }
      : null,
    linkedCatalog,
  });

  let suppliers: unknown[] | undefined;
  if (opts?.includeSuppliers) {
    const links = (
      await db
        .select()
        .from(inventoryItemSuppliers)
        .where(eq(inventoryItemSuppliers.inventoryItemId, item.publicId))
    ).filter((l) => l.deletedAt == null);
    const supRows = await db
      .select()
      .from(inventorySuppliers)
      .where(eq(inventorySuppliers.organizationId, orgId));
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
    const moves = (
      await db
        .select()
        .from(inventoryStockMovements)
        .where(eq(inventoryStockMovements.inventoryItemId, item.publicId))
    )
      .filter((m) => m.deletedAt == null)
      .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
      .slice(0, 20);
    recentMovements = moves.map((m) => mapMovement(m, item.publicId));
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
    (await allocatePublicId("inventoryStockMovements", (c) =>
      publicIdExists(db, inventoryStockMovements, organizationId, c),
    ));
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
    referenceId:
      input.referenceId !== undefined && input.referenceId !== null
        ? String(input.referenceId)
        : null,
    batchNumber: toOptionalString(input.batchNumber),
    expiryDate: toOptionalString(input.expiryDate),
    trackingDetail: input.trackingDetail ?? null,
    notes: toOptionalString(input.notes),
    createdAt: now,
    ...buildCreateSyncFields({ now, syncId: input.syncId ?? publicId }),
  });
  const rows = await db
    .select()
    .from(inventoryStockMovements)
    .where(
      and(
        eq(inventoryStockMovements.organizationId, organizationId),
        eq(inventoryStockMovements.publicId, publicId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

const listStockCounts: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 200);
  const counts = await db
    .select()
    .from(inventoryStockCounts)
    .where(eq(inventoryStockCounts.organizationId, orgId));
  const visible = counts
    .filter((c) => c.deletedAt == null)
    .sort(
      (l, r) =>
        Number(r.completedAt ?? r.updatedAt ?? r.createdAt) -
        Number(l.completedAt ?? l.updatedAt ?? l.createdAt),
    )
    .slice(0, limit);
  return Promise.all(visible.map((c) => mapStockCount(db, c)));
};

const reconcileStockCount: RpcHandler = async ({ db, env, session, args, pool }) => {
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
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.reconcileStockCount",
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
        await lockMutationResources(tx, [
          { table: "inventory_stock_counts", publicId: countPublicId },
          ...inputItems.map((input) => ({
            table: "inventory_items",
            publicId: safeNormalizePublicId(input.itemId) ?? String(input.itemId),
          })),
        ]);

        const existingCount = await getStockCount(tx, organizationId, countPublicId);
        if (existingCount) {
          const [countItems, movements] = await Promise.all([
            tx.select().from(inventoryStockCountItems).where(
              and(
                eq(inventoryStockCountItems.organizationId, organizationId),
                eq(inventoryStockCountItems.stockCountId, existingCount.publicId),
              ),
            ),
            tx.select().from(inventoryStockMovements).where(
              eq(inventoryStockMovements.organizationId, organizationId),
            ),
          ]);
          const result = {
            stockCount: await mapStockCount(tx, existingCount),
            countItems: countItems
              .filter((item) => item.deletedAt == null)
              .map((item) => mapStockCountItem(
                item,
                existingCount.publicId,
                item.inventoryItemId,
              )),
            movements: movements
              .filter(
                (movement) =>
                  movement.deletedAt == null &&
                  movement.referenceType === "stock_count" &&
                  movement.referenceId === existingCount.publicId,
              )
              .map((movement) => mapMovement(movement, movement.inventoryItemId)),
          };
          return {
            result,
            touchedSyncIds: [String(existingCount.syncId ?? existingCount.publicId)],
            entityKinds: [
              "inventoryItems",
              "inventoryStockCounts",
              "inventoryStockCountItems",
              "inventoryStockMovements",
            ],
          };
        }

        if (inputItems.length === 0) {
          throw new HttpError(400, "At least one counted item is required");
        }
        const countedItemIds = new Set<string>();
        const countItemIds = new Set<string>();
        const movementIds = new Set<string>();
        for (const input of inputItems) {
          const itemId = safeNormalizePublicId(input.itemId) ?? String(input.itemId);
          const countItemId = String(input.countItemId);
          const movementId = input.movementId ? String(input.movementId) : null;
          if (countedItemIds.has(itemId)) {
            throw new HttpError(400, `Item ${input.itemId} appears more than once`);
          }
          if (countItemIds.has(countItemId)) {
            throw new HttpError(400, `Duplicate count item ${countItemId}`);
          }
          if (movementId && movementIds.has(movementId)) {
            throw new HttpError(400, `Duplicate stock movement ${movementId}`);
          }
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
        const countLocationId =
          args.locationId != null && String(args.locationId).trim() !== ""
            ? await requireLocation(tx, organizationId, args.locationId)
            : prepared[0]?.item.locationId ??
              (await resolveRequiredLocation(tx, organizationId, undefined));
        await tx.insert(inventoryStockCounts).values({
          organizationId,
          publicId: countPublicId,
          countNumber: toOptionalString(args.countNumber) ?? countPublicId,
          countType: toOptionalString(args.countType) ?? "single_item",
          status: toOptionalString(args.status) ?? "reconciled",
          locationId: countLocationId,
          completedAt: now,
          notes: toOptionalString(args.notes),
          createdByUserId: userId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: countPublicId }),
        });
        const count = (await getStockCount(tx, organizationId, countPublicId))!;
        const mappedCountItems: ReturnType<typeof mapStockCountItem>[] = [];
        const mappedMovements: ReturnType<typeof mapMovement>[] = [];
        const mappedInventoryItems: unknown[] = [];

        for (const { input, item } of prepared) {
          const expectedQuantity = Number(item.currentStock ?? 0);
          const countedQuantity = sanitizeQuantity(input.countedQuantity);
          const varianceQuantity = sanitizeQuantity(countedQuantity - expectedQuantity);
          const itemExpectedVersion = input.expectedVersion ??
            (prepared.length === 1 ? expectedVersion : undefined);
          const updated = await tx.update(inventoryItems).set({
            currentStock: countedQuantity,
            version: atomicVersionIncrement(inventoryItems.version),
            updatedByUserId: userId,
            updatedAt: now,
          }).where(
            itemExpectedVersion == null
              ? eq(inventoryItems.id, item.id)
              : and(
                  eq(inventoryItems.id, item.id),
                  eq(inventoryItems.version, Number(itemExpectedVersion)),
                ),
          ).returning();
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
            ...buildCreateSyncFields({
              now,
              userId,
              syncId: String(input.countItemId),
            }),
          });
          const [countItem] = await tx.select().from(inventoryStockCountItems)
            .where(
              and(
                eq(inventoryStockCountItems.organizationId, organizationId),
                eq(inventoryStockCountItems.publicId, String(input.countItemId)),
              ),
            )
            .limit(1);
          if (countItem) {
            mappedCountItems.push(
              mapStockCountItem(countItem, count.publicId, item.publicId),
            );
          }
          if (varianceQuantity !== 0) {
            const movement = await createMovementRecord(
              tx,
              organizationId,
              item.publicId,
              {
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
              },
            );
            if (movement) mappedMovements.push(mapMovement(movement, item.publicId));
          }
          const patched = await getItem(tx, organizationId, item.publicId);
          if (patched) {
            mappedInventoryItems.push(
              await mapInventoryItem(tx, patched, {
                includeSuppliers: true,
                includeMovements: true,
              }),
            );
          }
          await logEntityActivity(
            { db: tx, session, args },
            {
              action: "update",
              entityType: "inventory_item",
              before: item,
              after: patched,
            },
          );
        }

        const result = {
          stockCount: await mapStockCount(tx, count),
          countItems: mappedCountItems,
          movements: mappedMovements,
          inventoryItems: mappedInventoryItems,
        };
        return {
          result,
          touchedSyncIds: [
            String(count.syncId ?? count.publicId),
            ...mappedCountItems.map((item) => item.id),
            ...mappedMovements.map((movement) => movement.id),
          ],
          entityKinds: [
            "inventoryItems",
            "inventoryStockCounts",
            "inventoryStockCountItems",
            "inventoryStockMovements",
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Cycle counting (Tier 2): items DUE for a count — never counted, or last
 *  counted more than `days` ago. Serial/lot-tracked items are excluded (their
 *  registers are the stock truth; quantity counts are refused for them). */
export async function listCountDueItems(db: Db, orgId: string, days: number) {
  const [items, counts, countItems] = await Promise.all([
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
    db.select().from(inventoryStockCounts).where(eq(inventoryStockCounts.organizationId, orgId)),
    db.select().from(inventoryStockCountItems).where(eq(inventoryStockCountItems.organizationId, orgId)),
  ]);
  const countAt = new Map<string, number>(); // stockCountId -> completed/created ms
  for (const c of counts) {
    if (c.deletedAt != null) continue;
    countAt.set(c.publicId, Number(c.completedAt ?? c.createdAt ?? 0));
  }
  const lastCounted = new Map<string, number>(); // itemPublicId -> ms
  for (const ci of countItems) {
    if (ci.deletedAt != null) continue;
    const at = countAt.get(ci.stockCountId);
    if (!at) continue;
    const prev = lastCounted.get(ci.inventoryItemId) ?? 0;
    if (at > prev) lastCounted.set(ci.inventoryItemId, at);
  }
  const cutoff = Date.now() - days * 86400000;
  return items
    .filter(
      (i) =>
        i.deletedAt == null &&
        i.isActive !== false &&
        i.trackStock !== false &&
        !itemTrackingMode(i) &&
        (lastCounted.get(i.publicId) ?? 0) < cutoff,
    )
    .map((i) => ({
      id: i.publicId,
      name: i.itemName,
      sku: i.sku,
      currentStock: Number(i.currentStock ?? 0),
      lastCountedAt: lastCounted.get(i.publicId) ?? null,
      daysSinceCount: lastCounted.has(i.publicId)
        ? Math.floor((Date.now() - lastCounted.get(i.publicId)!) / 86400000)
        : null,
    }))
    .sort((a, b) => (a.lastCountedAt ?? 0) - (b.lastCountedAt ?? 0));
}

const listCountDueItemsHandler: RpcHandler = async ({ db, session, args }) => {
  const days = Math.min(365, Math.max(1, Math.trunc(Number(args.days)) || 90));
  return listCountDueItems(db, session.organizationId, days);
};

export const stockCountHandlers: Record<string, RpcHandler> = {
  "inventory.listStockCounts": listStockCounts,
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listCountDueItems": listCountDueItemsHandler,
};

export const stockCountMutations = ["inventory.reconcileStockCount"];
