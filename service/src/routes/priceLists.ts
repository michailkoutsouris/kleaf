// Customer price lists on the business file (ADR-0002): per-item quantity-break
// tiers plus a %-adjustment fallback, assigned to customers
// (customers.priceListId). `resolvePrices` is the single price oracle the sale
// and quote dialogs call — the client never re-implements tier selection.
//
// Resolution order for (customer's list, item, qty):
//   1. tier rows for the item with minQuantity ≤ qty → highest minQuantity wins
//   2. defaultPrice adjusted by the list's adjustmentPercent (−10 ⇒ 10% off)
//   3. the item's plain defaultPrice
import { and, eq, inArray, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import {
  customers,
  priceListItems,
  priceLists,
  productsServices,
  type PriceList,
  type PriceListItem,
} from "../local/schema";
import { HttpError } from "../session";
import { readPricesIncludeTax } from "./settings";
import type { LocalRpcHandler } from "./types";
import { roundMoney } from "../../../src/shared/tax-engine";

const money = (v: unknown): number => roundMoney(Number(v));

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

async function findList(db: LocalDb, organizationId: string, publicId: string) {
  const rows = await db
    .select()
    .from(priceLists)
    .where(and(eq(priceLists.organizationId, organizationId), eq(priceLists.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

async function listTiers(db: LocalDb, organizationId: string, listPublicIds: string[]) {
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
    version: row.version,
    name: row.name,
    adjustmentPercent: row.adjustmentPercent == null ? 0 : Number(row.adjustmentPercent),
    pricesIncludeTax: row.pricesIncludeTax,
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

const listPriceLists: LocalRpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(priceLists)
    .where(and(eq(priceLists.organizationId, session.organizationId), isNull(priceLists.deletedAt)));
  const tiers = await listTiers(db, session.organizationId, rows.map((r) => r.publicId));
  return rows
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => listResponse(r, tiers));
};

const upsertPriceList: LocalRpcHandler = async ({ pool, session, args }) => {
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
  const catalogIds = [...new Set(rawItems.map((i: any) => normalizePublicId(String(i.catalogItemId ?? ""))))] as string[];
  const fields = {
    name,
    adjustmentPercent,
    notes: String(args.notes ?? "").trim() || null,
    isActive: true,
  };

  const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "priceLists.upsertPriceList", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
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
      if (requestedId && (!existing || existing.deletedAt != null)) throw new HttpError(404, "Price list not found");
      const pricesIncludeTax: boolean =
        args.pricesIncludeTax ?? existing?.pricesIncludeTax ?? (await readPricesIncludeTax(tx, orgId));
      const publicId = existing?.publicId ?? await allocatePublicId("priceLists", async (candidate) => (await findList(tx, orgId, candidate)) !== null);
      // History keeps the tiers with the list, so undoing an edit puts them back (local/reverse.ts).
      const before = existing ? { ...existing, items: listResponse(existing, await listTiers(tx, orgId, [publicId])).items } : null;
      if (existing) {
        const version = expectedVersion ?? existing.version;
        const rows = await tx.update(priceLists).set({ ...fields, pricesIncludeTax, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceLists.version) }).where(and(eq(priceLists.organizationId, orgId), eq(priceLists.publicId, publicId), eq(priceLists.version, version), isNull(priceLists.deletedAt))).returning();
        await resolveConditionalWrite({ updated: rows, expectedVersion: version, loadCurrent: () => findList(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
        await tx.update(priceListItems).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(priceListItems.version) }).where(and(eq(priceListItems.organizationId, orgId), eq(priceListItems.priceListPublicId, publicId), isNull(priceListItems.deletedAt)));
      } else {
        await tx.insert(priceLists).values({ organizationId: orgId, publicId, ...fields, pricesIncludeTax, createdByUserId: userId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId }) });
      }
      for (const tier of tiers) {
        const tierPublicId = await allocatePublicId("priceListItems", async () => false);
        await tx.insert(priceListItems).values({ organizationId: orgId, publicId: tierPublicId, priceListPublicId: publicId, catalogItemPublicId: tier.catalogItemId, minQuantity: tier.minQuantity, unitPrice: tier.unitPrice, createdAt: now, ...buildCreateSyncFields({ now, userId }) });
      }
      const saved = (await findList(tx, orgId, publicId))!;
      const result = listResponse(saved, await listTiers(tx, orgId, [publicId]));
      const after = { ...saved, items: result.items };
      await logEntityActivity({ db: tx, session, args }, before ? { action: "update", entityType: "price_list", before, after } : { action: "create", entityType: "price_list", before: null, after });
      return { result, entityKinds: ["price_lists", "price_list_items"], touchedSyncIds: [String(saved.syncId ?? publicId)] };
    },
  );
};

const deletePriceList: LocalRpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "priceLists.deletePriceList", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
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

/**
 * Unit prices for a customer's assigned list across a set of (item, quantity)
 * lines, each saying whether it includes tax: a price the list sets (a tier or
 * its adjustment) as the list says, the plain catalog price as the business
 * default says. The sale save takes each line's basis from here too.
 */
export async function resolveCustomerPrices(
  db: LocalDb,
  orgId: string,
  rawCustomerId: unknown,
  lines: Array<{ catalogItemId?: unknown; quantity?: unknown }>,
) {
  const itemIds = [...new Set(lines.map((l) => safeNormalizePublicId(l.catalogItemId)).filter(Boolean))] as string[];

  // Customer → assigned list (both optional; no list ⇒ default prices).
  let list: PriceList | null = null;
  const customerId = safeNormalizePublicId(rawCustomerId);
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

  const catalogPricesIncludeTax = await readPricesIncludeTax(db, orgId);
  const prices = lines.map((l) => {
    const catalogItemId = safeNormalizePublicId(l.catalogItemId) ?? "";
    const quantity = Number(l.quantity) || 1;
    const resolved = resolveUnitPrice({
      tiers: tiersByItem.get(catalogItemId) ?? [],
      quantity,
      defaultPrice: defaults.get(catalogItemId) ?? null,
      adjustmentPercent: list?.adjustmentPercent == null ? null : Number(list.adjustmentPercent),
    });
    const pricesIncludeTax = list && resolved.source !== "default" ? list.pricesIncludeTax : catalogPricesIncludeTax;
    return { catalogItemId, quantity, ...resolved, pricesIncludeTax };
  });

  return {
    priceListId: list?.publicId ?? null,
    priceListName: list?.name ?? null,
    prices,
  };
}

/** Price oracle for the sale/quote dialogs. */
const resolvePrices: LocalRpcHandler = async ({ db, session, args }) =>
  resolveCustomerPrices(db, session.organizationId, args.customerId, Array.isArray(args.lines) ? args.lines : []);

export const priceListHandlers: Record<string, LocalRpcHandler> = {
  "priceLists.listPriceLists": listPriceLists,
  "priceLists.getResolvedPrices": resolvePrices,
  "priceLists.upsertPriceList": upsertPriceList,
  "priceLists.deletePriceList": deletePriceList,
};

export const priceListMutations = [
  "priceLists.upsertPriceList",
  "priceLists.deletePriceList",
];
