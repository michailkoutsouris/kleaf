// Customer-specific pricing (Tier 1): price lists with per-item quantity-break
// tiers plus a %-adjustment fallback, assigned to customers
// (customers.priceListId). `resolvePrices` is the single price oracle the sale
// and quote dialogs call — the client never re-implements tier selection.
//
// Resolution order for (customer's list, item, qty):
//   1. tier rows for the item with minQuantity ≤ qty → highest minQuantity wins
//   2. defaultPrice adjusted by the list's adjustmentPercent (−10 ⇒ 10% off)
//   3. the item's plain defaultPrice
import { and, eq, inArray, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  customers,
  priceListItems,
  priceLists,
  productsServices,
  type PriceList,
  type PriceListItem,
} from "../db/schema";
import { logEntityActivity } from "../lib/activity";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

const money = (v: unknown): number => Math.round(Number(v) * 100) / 100;

// ── pure price resolution (exported for tests) ──────────────────────────────

export type PriceSource = "tier" | "adjustment" | "default";

export function resolveUnitPrice(opts: {
  tiers: Array<{ minQuantity: number; unitPrice: number }>;
  quantity: number;
  defaultPrice: number | null;
  adjustmentPercent: number | null;
}): { unitPrice: number | null; source: PriceSource; minQuantity?: number } {
  const qty = Number.isFinite(opts.quantity) && opts.quantity > 0 ? opts.quantity : 1;
  const eligible = opts.tiers
    .filter((t) => Number(t.minQuantity) <= qty)
    .sort((a, b) => Number(b.minQuantity) - Number(a.minQuantity));
  if (eligible.length > 0) {
    return { unitPrice: money(eligible[0].unitPrice), source: "tier", minQuantity: Number(eligible[0].minQuantity) };
  }
  if (opts.defaultPrice == null) return { unitPrice: null, source: "default" };
  const pct = Number(opts.adjustmentPercent ?? 0);
  if (pct !== 0) {
    return { unitPrice: money(opts.defaultPrice * (1 + pct / 100)), source: "adjustment" };
  }
  return { unitPrice: money(opts.defaultPrice), source: "default" };
}

// ── helpers ──────────────────────────────────────────────────────────────────

async function findList(db: Db, organizationId: string, publicId: string) {
  const rows = await db
    .select()
    .from(priceLists)
    .where(and(eq(priceLists.organizationId, organizationId), eq(priceLists.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

async function listTiers(db: Db, organizationId: string, listPublicIds: string[]) {
  if (listPublicIds.length === 0) return [] as PriceListItem[];
  return db
    .select()
    .from(priceListItems)
    .where(
      and(
        eq(priceListItems.organizationId, organizationId),
        inArray(priceListItems.priceListPublicId, listPublicIds),
        isNull(priceListItems.deletedAt),
      ),
    );
}

function listResponse(row: PriceList, tiers: PriceListItem[]) {
  return {
    id: row.publicId,
    name: row.name,
    adjustmentPercent: row.adjustmentPercent == null ? 0 : Number(row.adjustmentPercent),
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items: tiers
      .filter((t) => t.priceListPublicId === row.publicId)
      .sort((a, b) =>
        a.catalogItemPublicId === b.catalogItemPublicId
          ? Number(a.minQuantity) - Number(b.minQuantity)
          : a.catalogItemPublicId.localeCompare(b.catalogItemPublicId),
      )
      .map((t) => ({
        id: t.publicId,
        catalogItemId: t.catalogItemPublicId,
        minQuantity: Number(t.minQuantity),
        unitPrice: Number(t.unitPrice),
      })),
  };
}

// ── handlers ─────────────────────────────────────────────────────────────────

const listPriceLists: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(priceLists)
    .where(and(eq(priceLists.organizationId, session.organizationId), isNull(priceLists.deletedAt)));
  const tiers = await listTiers(db, session.organizationId, rows.map((r) => r.publicId));
  return rows
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => listResponse(r, tiers));
};

const upsertPriceList: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Price list name is required");
  const adjustmentPercent = money(args.adjustmentPercent ?? 0) || 0;
  if (adjustmentPercent < -100 || adjustmentPercent > 1000) {
    throw new HttpError(400, "Adjustment percent must be between -100 and 1000");
  }

  // Validate every tier's catalog item is a real org-scoped PSV- row, and
  // (item, minQuantity) tiers don't collide.
  const rawItems = Array.isArray(args.items) ? args.items : [];
  const catalogIds = [...new Set(rawItems.map((i: any) => normalizePublicId(String(i.catalogItemId ?? ""))))];
  const fields = {
    name,
    adjustmentPercent,
    notes: String(args.notes ?? "").trim() || null,
    isActive: true,
  };

  const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "priceLists.upsertPriceList", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [...(requestedId ? [{ table: "price_lists", publicId: requestedId }] : []), ...catalogIds.map((publicId) => ({ table: "products_services", publicId }))]);
      const catRows = catalogIds.length ? await tx.select({ publicId: productsServices.publicId }).from(productsServices).where(and(eq(productsServices.organizationId, orgId), inArray(productsServices.publicId, catalogIds), isNull(productsServices.deletedAt))) : [];
      const known = new Set(catRows.map((row) => row.publicId));
      const seen = new Set<string>();
      const tiers = rawItems.map((item: any) => {
        const catalogItemId = normalizePublicId(String(item.catalogItemId ?? ""));
        if (!known.has(catalogItemId)) throw new HttpError(404, `Catalog item not found: ${catalogItemId}`);
        const minQuantity = Math.max(1, Number(item.minQuantity) || 1);
        const unitPrice = money(item.unitPrice);
        if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new HttpError(400, "Tier price must be ≥ 0");
        const key = `${catalogItemId}|${minQuantity}`;
        if (seen.has(key)) throw new HttpError(400, `Duplicate tier for ${catalogItemId} at quantity ${minQuantity}`);
        seen.add(key);
        return { catalogItemId, minQuantity, unitPrice };
      });
      const now = Date.now();
      const existing = requestedId ? await findList(tx, orgId, requestedId) : null;
      if (requestedId && !existing) throw new HttpError(404, "Price list not found");
      if (existing?.deletedAt != null) throw new HttpError(404, "Price list not found");
      const publicId = existing?.publicId ?? requestedId ?? await allocatePublicId("priceLists", async (candidate) => (await findList(tx, orgId, candidate)) !== null);
      let base: PriceList;
      if (existing) {
        const rows = await tx.update(priceLists).set({ ...fields, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceLists.version) }).where(and(eq(priceLists.organizationId, orgId), eq(priceLists.publicId, publicId), eq(priceLists.version, expectedVersion ?? existing.version), isNull(priceLists.deletedAt))).returning();
        base = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => findList(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
        await tx.update(priceListItems).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceListItems.version) }).where(and(eq(priceListItems.organizationId, orgId), eq(priceListItems.priceListPublicId, publicId), isNull(priceListItems.deletedAt)));
      } else {
        await tx.insert(priceLists).values({ organizationId: orgId, publicId, ...fields, createdByUserId: userId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId }) });
        base = (await findList(tx, orgId, publicId))!;
      }
      for (const tier of tiers) {
        const tierPublicId = await allocatePublicId("priceListItems", async () => false);
        await tx.insert(priceListItems).values({ organizationId: orgId, publicId: tierPublicId, priceListPublicId: publicId, catalogItemPublicId: tier.catalogItemId, minQuantity: tier.minQuantity, unitPrice: tier.unitPrice, createdAt: now, ...buildCreateSyncFields({ now, userId }) });
      }
      const parentRows = await tx.update(priceLists).set({ updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceLists.version) }).where(and(eq(priceLists.organizationId, orgId), eq(priceLists.publicId, publicId), eq(priceLists.version, base.version), isNull(priceLists.deletedAt))).returning();
      const saved = await resolveConditionalWrite({ updated: parentRows, expectedVersion: base.version, loadCurrent: () => findList(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "price_list", before: existing, after: saved } : { action: "create", entityType: "price_list", before: null, after: saved });
      const result = listResponse(saved, await listTiers(tx, orgId, [publicId]));
      return { result, entityKinds: ["price_lists", "price_list_items"], touchedSyncIds: [String(saved.syncId ?? publicId)] };
    },
  );
};

const deletePriceList: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "priceLists.deletePriceList", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      if (id) await lockMutationResources(tx, [{ table: "customers:price_list", publicId: id }, { table: "price_lists", publicId: id }]);
      const existing = id ? await findList(tx, orgId, id) : null;
      const result = { success: true };
      if (!existing || existing.deletedAt != null) return { result, entityKinds: ["price_lists"], touchedSyncIds: [String(existing?.syncId ?? args.id ?? "")] };
      const assigned = await tx.select({ publicId: customers.publicId }).from(customers).where(and(eq(customers.organizationId, orgId), eq(customers.priceListId, existing.publicId), isNull(customers.deletedAt)));
      if (assigned.length > 0) throw new HttpError(409, `Price list is assigned to ${assigned.length} customer(s) — unassign them first`);
      const now = Date.now();
      const rows = await tx.update(priceLists).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceLists.version) }).where(and(eq(priceLists.organizationId, orgId), eq(priceLists.publicId, existing.publicId), eq(priceLists.version, expectedVersion ?? existing.version), isNull(priceLists.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => findList(tx, orgId, existing.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await tx.update(priceListItems).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceListItems.version) }).where(and(eq(priceListItems.organizationId, orgId), eq(priceListItems.priceListPublicId, existing.publicId), isNull(priceListItems.deletedAt)));
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "price_list", before: existing, after: null });
      return { result, entityKinds: ["price_lists", "price_list_items"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    },
  );
};

/** Price oracle for the sale/quote dialogs: resolve unit prices for a
 *  customer's assigned list across a set of (item, quantity) lines. */
const resolvePrices: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const lines = (Array.isArray(args.lines) ? args.lines : []) as Array<{ catalogItemId?: unknown; quantity?: unknown }>;
  const itemIds = [...new Set(lines.map((l) => safeNormalizePublicId(l.catalogItemId)).filter(Boolean))] as string[];

  // Customer → assigned list (both optional; no list ⇒ default prices).
  let list: PriceList | null = null;
  const customerId = safeNormalizePublicId(args.customerId);
  if (customerId) {
    const custRows = await db
      .select({ priceListId: customers.priceListId })
      .from(customers)
      .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, customerId)))
      .limit(1);
    const assigned = custRows[0]?.priceListId;
    if (assigned) {
      const row = await findList(db, orgId, assigned);
      if (row && row.deletedAt == null) list = row;
    }
  }

  const catRows = itemIds.length
    ? await db
        .select({ publicId: productsServices.publicId, defaultPrice: productsServices.defaultPrice })
        .from(productsServices)
        .where(and(eq(productsServices.organizationId, orgId), inArray(productsServices.publicId, itemIds)))
    : [];
  const defaults = new Map(catRows.map((r) => [r.publicId, r.defaultPrice == null ? null : Number(r.defaultPrice)]));

  const tiers = list ? await listTiers(db, orgId, [list.publicId]) : [];
  const tiersByItem = new Map<string, Array<{ minQuantity: number; unitPrice: number }>>();
  for (const t of tiers) {
    const arr = tiersByItem.get(t.catalogItemPublicId) ?? [];
    arr.push({ minQuantity: Number(t.minQuantity), unitPrice: Number(t.unitPrice) });
    tiersByItem.set(t.catalogItemPublicId, arr);
  }

  const prices = lines.map((l) => {
    const catalogItemId = safeNormalizePublicId(l.catalogItemId) ?? "";
    const quantity = Number(l.quantity) || 1;
    const resolved = resolveUnitPrice({
      tiers: tiersByItem.get(catalogItemId) ?? [],
      quantity,
      defaultPrice: defaults.get(catalogItemId) ?? null,
      adjustmentPercent: list?.adjustmentPercent == null ? null : Number(list.adjustmentPercent),
    });
    return { catalogItemId, quantity, ...resolved };
  });

  return {
    priceListId: list?.publicId ?? null,
    priceListName: list?.name ?? null,
    prices,
  };
};

export const priceListHandlers: Record<string, RpcHandler> = {
  "priceLists.listPriceLists": listPriceLists,
  "priceLists.getResolvedPrices": resolvePrices,
  "priceLists.upsertPriceList": upsertPriceList,
  "priceLists.deletePriceList": deletePriceList,
};

export const priceListMutations = [
  "priceLists.upsertPriceList",
  "priceLists.deletePriceList",
];
