// Port of convex/lib/customerSaleStock.ts — recursive stock-consumption engine
// for customer sales (linked inventory / made-in-house components / bundle
// children). All FK references are publicIds (see schema.ts). Uses the Neon
// HTTP Drizzle client.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  customerSaleItemStockImpacts,
  inventoryItems,
  inventoryStockMovements,
  productInventoryComponents,
  productServiceBundleComponents,
  productsServices,
} from "../db/schema";
import { allocatePublicId } from "./publicIds";
import {
  applyTrackedDecrease,
  invertTrackedDetail,
  itemTrackingMode,
  type TrackingDetail,
} from "../routes/trackingPostgres";
import {
  buildCreateSyncFields,
  buildDeleteSyncFields,
  buildUpdateSyncFields,
} from "./sync";

type Product = typeof productsServices.$inferSelect;
type StockImpactRow = typeof customerSaleItemStockImpacts.$inferSelect;

export interface SaleStockInput {
  customerSaleItemId: string; // publicId
  quantity: number;
  product: Product;
  notes?: string;
  stockImpactId?: string;
  stockMovementId?: string;
  stockReversalMovementId?: string;
}

export interface ResolvedStockImpact {
  customerSaleItemId: string;
  inventoryItemId: string; // publicId
  quantityConsumed: number;
  impactSource: "linked_inventory" | "made_in_house_component" | "bundle_child";
  sourceProductServiceId?: string; // publicId
  sourceProductServicePublicId?: string;
  stockImpactId?: string;
  stockMovementId?: string;
  stockReversalMovementId?: string;
  notes?: string;
}

const qty = (v: unknown, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : Math.round(f * 1000) / 1000;
};
const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function getInvItem(db: Db, orgId: string, publicId: string) {
  const rows = await db.select().from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), eq(inventoryItems.publicId, publicId))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getProduct(db: Db, orgId: string, publicId: string) {
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, publicId))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);

function deriveEffectId(baseId: string | undefined, index: number, total: number, suffix?: string) {
  if (!baseId) return undefined;
  if (total <= 1) return baseId;
  const s = (suffix || String(index + 1)).replace(/[^A-Za-z0-9]/g, "").slice(-10);
  return `${baseId}-${s || index + 1}`;
}

async function resolveProductImpacts(
  db: Db,
  orgId: string,
  args: { product: Product; quantity: number; notes?: string; trail?: string[] },
): Promise<Array<Omit<ResolvedStockImpact, "customerSaleItemId">>> {
  const product = args.product;
  const quantity = qty(args.quantity, 0);
  const trail = [...(args.trail ?? []), product.customName];
  if (quantity <= 0) return [];

  if (product.linkedInventoryItemId) {
    const inv = await getInvItem(db, orgId, product.linkedInventoryItemId);
    if (!inv) throw new Error(`Linked inventory item is missing for "${product.customName}"`);
    return [{
      inventoryItemId: inv.publicId,
      quantityConsumed: quantity,
      impactSource: "linked_inventory",
      sourceProductServiceId: product.publicId,
      sourceProductServicePublicId: product.publicId,
      notes: opt(args.notes) ?? trail.join(" -> "),
    }];
  }
  if (product.itemType === "service") return [];

  if (product.itemType === "bundle") {
    const comps = (await db.select().from(productServiceBundleComponents)
      .where(eq(productServiceBundleComponents.parentProductServiceId, product.publicId)))
      .filter((c) => c.deletedAt == null);
    const impacts: Array<Omit<ResolvedStockImpact, "customerSaleItemId">> = [];
    for (const c of comps) {
      const child = await getProduct(db, orgId, c.childProductServiceId);
      if (!child) throw new Error(`Bundle component is missing for "${product.customName}"`);
      if (child.itemType === "bundle") {
        throw new Error(`Nested bundles are not supported yet ("${product.customName}" -> "${child.customName}")`);
      }
      const childImpacts = await resolveProductImpacts(db, orgId, {
        product: child,
        quantity: quantity * qty(c.quantityRequired, 0),
        notes: opt(c.notes) ?? `${trail.join(" -> ")} -> ${child.customName}`,
        trail,
      });
      impacts.push(...childImpacts.map((i) => ({ ...i, impactSource: "bundle_child" as const })));
    }
    return impacts;
  }

  if (product.isMadeInHouse) {
    const comps = (await db.select().from(productInventoryComponents)
      .where(eq(productInventoryComponents.productServiceId, product.publicId)))
      .filter((c) => c.deletedAt == null)
      .sort((l, r) => l.publicId.localeCompare(r.publicId));
    return comps
      .map((c) => ({
        inventoryItemId: c.inventoryItemId,
        quantityConsumed: qty(quantity * Number(c.quantityRequired ?? 0) * (1 + Number(c.wastagePercent ?? 0) / 100), 0),
        impactSource: "made_in_house_component" as const,
        sourceProductServiceId: product.publicId,
        sourceProductServicePublicId: product.publicId,
        notes: opt(c.notes) ?? `${trail.join(" -> ")} (${product.customName})`,
      }))
      .filter((i) => i.quantityConsumed > 0);
  }
  return [];
}

function aggregate(
  impacts: Array<{
    inventoryItemId: string;
    quantityConsumed: number;
    stockMovementId?: string | null;
    stockReversalMovementId?: string | null;
  }>,
) {
  const totals = new Map<string, { quantityConsumed: number; stockMovementId?: string; stockReversalMovementId?: string }>();
  for (const i of impacts) {
    const cur = totals.get(i.inventoryItemId);
    totals.set(i.inventoryItemId, {
      quantityConsumed: qty(Number(cur?.quantityConsumed ?? 0) + Number(i.quantityConsumed ?? 0), 0),
      stockMovementId: cur?.stockMovementId ?? i.stockMovementId ?? undefined,
      stockReversalMovementId: cur?.stockReversalMovementId ?? i.stockReversalMovementId ?? undefined,
    });
  }
  return totals;
}

export async function resolveCustomerSaleStockImpacts(
  db: Db, orgId: string, inputs: SaleStockInput[],
): Promise<ResolvedStockImpact[]> {
  const impacts: ResolvedStockImpact[] = [];
  for (const input of inputs) {
    const productImpacts = await resolveProductImpacts(db, orgId, {
      product: input.product, quantity: input.quantity, notes: input.notes,
    });
    impacts.push(...productImpacts.map((impact, index) => ({
      ...impact,
      customerSaleItemId: input.customerSaleItemId,
      stockImpactId: deriveEffectId(input.stockImpactId, index, productImpacts.length),
      stockMovementId: deriveEffectId(input.stockMovementId, index, productImpacts.length),
      stockReversalMovementId: deriveEffectId(input.stockReversalMovementId, index, productImpacts.length),
    })));
  }
  return impacts;
}

export async function assertCustomerSaleStockAvailability(
  db: Db, orgId: string, impacts: ResolvedStockImpact[],
) {
  const shortages: string[] = [];
  for (const [pubId, agg] of aggregate(impacts).entries()) {
    const inv = await getInvItem(db, orgId, pubId);
    if (!inv) throw new Error(`A required inventory item is missing: ${pubId}`);
    if (inv.trackStock === false || inv.allowNegativeStock) continue;
    const available = Number(inv.currentStock ?? 0);
    if (available < agg.quantityConsumed) {
      shortages.push(`${inv.itemName}: ${available.toFixed(3)} available, ${agg.quantityConsumed.toFixed(3)} required`);
    }
  }
  if (shortages.length) throw new Error(`Insufficient stock for sale: ${shortages.join("; ")}`);
}

export async function applyCustomerSaleStockImpacts(
  db: Db,
  args: { organizationId: string; salePublicId: string; impacts: Array<ResolvedStockImpact | StockImpactRow>; userId?: string; reverse?: boolean; notes?: string },
) {
  const now = Date.now();
  for (const [pubId, agg] of aggregate(args.impacts).entries()) {
    const inv = await getInvItem(db, args.organizationId, pubId);
    if (!inv) throw new Error(`A required inventory item is missing: ${pubId}`);
    const stockBefore = Number(inv.currentStock ?? 0);
    const stockDelta = args.reverse ? agg.quantityConsumed : -agg.quantityConsumed;
    const stockAfter = qty(stockBefore + stockDelta, stockBefore);
    if (!args.reverse && inv.trackStock !== false && !inv.allowNegativeStock && stockAfter < 0) {
      throw new Error(`Insufficient stock for "${inv.itemName}"`);
    }
    const movementPublicId =
      (args.reverse ? agg.stockReversalMovementId : agg.stockMovementId) ??
      (await allocatePublicId("inventoryStockMovements", (c) => existsPublicId(db, inventoryStockMovements, args.organizationId, c)));
    const existing = await db.select().from(inventoryStockMovements)
      .where(and(eq(inventoryStockMovements.organizationId, args.organizationId), eq(inventoryStockMovements.publicId, movementPublicId)))
      .limit(1);
    if (existing[0] && existing[0].deletedAt == null) continue;

    // Unit tracking: sales consume deterministically (FIFO serials / FEFO
    // lots) so the counter flow never blocks; the allocation is recorded on
    // the movement, and reversals restock exactly that recorded detail.
    let trackingDetail: TrackingDetail = {};
    if (itemTrackingMode(inv)) {
      if (!args.reverse) {
        trackingDetail = await applyTrackedDecrease(db, {
          organizationId: args.organizationId,
          userId: args.userId ?? "system",
          item: inv,
          quantity: agg.quantityConsumed,
          detail: undefined,
          autoPick: true,
          consumeStatus: "sold",
          refType: "customer_sale",
          refId: args.salePublicId,
        });
      } else {
        // Find the forward movement's recorded allocation: by explicit id when
        // the client supplied one, else by (sale ref, item, outbound) lookup.
        let forward = agg.stockMovementId
          ? (await db.select().from(inventoryStockMovements)
              .where(and(eq(inventoryStockMovements.organizationId, args.organizationId), eq(inventoryStockMovements.publicId, agg.stockMovementId)))
              .limit(1))[0]
          : undefined;
        if (!forward || !forward.trackingDetail) {
          const candidates = await db.select().from(inventoryStockMovements)
            .where(and(
              eq(inventoryStockMovements.organizationId, args.organizationId),
              eq(inventoryStockMovements.referenceType, "customer_sale"),
              eq(inventoryStockMovements.referenceId, args.salePublicId),
              eq(inventoryStockMovements.inventoryItemId, inv.publicId),
            ));
          forward = candidates
            .filter((m) => m.deletedAt == null && Number(m.quantity) < 0 && m.trackingDetail != null)
            .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))[0];
        }
        const detail = (forward?.trackingDetail ?? null) as TrackingDetail | null;
        if (detail && (detail.serials?.length || detail.lots?.length)) {
          await invertTrackedDetail(db, {
            organizationId: args.organizationId,
            userId: args.userId ?? "system",
            item: inv,
            detail,
            direction: "restock",
            refId: args.salePublicId,
          });
          trackingDetail = detail;
        } else {
          throw new Error(
            `Cannot reverse tracked stock for "${inv.itemName}" — the original movement carries no serial/lot detail`,
          );
        }
      }
    }

    await db.update(inventoryItems).set({
      currentStock: stockAfter,
      ...buildUpdateSyncFields({ now, currentVersion: inv.version, userId: args.userId }),
    }).where(eq(inventoryItems.id, inv.id));

    await db.insert(inventoryStockMovements).values({
      organizationId: args.organizationId,
      publicId: movementPublicId,
      inventoryItemId: inv.publicId,
      movementType: "sale",
      quantity: qty(stockDelta, 0),
      stockBefore,
      stockAfter,
      unitCost: inv.costPrice ?? null,
      referenceType: "customer_sale",
      referenceId: args.salePublicId,
      trackingDetail: trackingDetail.serials || trackingDetail.lots ? trackingDetail : null,
      notes: opt(args.notes) ?? (args.reverse ? "Customer sale reversal" : "Customer sale"),
      createdAt: now,
      ...buildCreateSyncFields({ now, userId: args.userId }),
    });
  }
}

export async function persistCustomerSaleStockImpacts(
  db: Db,
  args: { organizationId: string; customerSalePublicId: string; impacts: ResolvedStockImpact[]; userId?: string },
) {
  const now = Date.now();
  for (const impact of args.impacts) {
    const publicId = impact.stockImpactId ??
      (await allocatePublicId("customerSaleItemStockImpacts", (c) => existsPublicId(db, customerSaleItemStockImpacts, args.organizationId, c)));
    const existing = (await db.select().from(customerSaleItemStockImpacts)
      .where(and(eq(customerSaleItemStockImpacts.organizationId, args.organizationId), eq(customerSaleItemStockImpacts.publicId, publicId)))
      .limit(1))[0];
    if (existing && existing.deletedAt == null) continue;
    const values = {
      stockMovementId: impact.stockMovementId,
      stockReversalMovementId: impact.stockReversalMovementId,
      customerSaleId: args.customerSalePublicId,
      customerSaleItemId: impact.customerSaleItemId,
      inventoryItemId: impact.inventoryItemId,
      quantityConsumed: qty(impact.quantityConsumed, 0),
      impactSource: impact.impactSource,
      sourceProductServiceId: impact.sourceProductServiceId,
      sourceProductServicePublicId: impact.sourceProductServicePublicId,
      notes: opt(impact.notes),
    };
    if (existing) {
      // reactivate a soft-deleted impact row (uniqueness on org+publicId)
      await db.update(customerSaleItemStockImpacts).set({
        ...values,
        deletedAt: null,
        deletedByUserId: null,
        ...buildUpdateSyncFields({ now, currentVersion: existing.version, userId: args.userId }),
      }).where(eq(customerSaleItemStockImpacts.id, existing.id));
    } else {
      await db.insert(customerSaleItemStockImpacts).values({
        organizationId: args.organizationId,
        publicId,
        ...values,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId: args.userId }),
      });
    }
  }
}

export async function loadCustomerSaleStockImpacts(db: Db, organizationId: string, customerSalePublicId: string) {
  // Org-scoped: sale publicIds are client-allocated, so the (publicId) alone
  // is NOT globally unique — an unscoped read could leak another org's rows.
  return (await db.select().from(customerSaleItemStockImpacts)
    .where(and(
      eq(customerSaleItemStockImpacts.organizationId, organizationId),
      eq(customerSaleItemStockImpacts.customerSaleId, customerSalePublicId),
    )))
    .filter((i) => i.deletedAt == null);
}

export async function deleteCustomerSaleStockImpacts(
  db: Db, args: { impacts: StockImpactRow[]; userId?: string },
) {
  const now = Date.now();
  for (const impact of args.impacts) {
    await db.update(customerSaleItemStockImpacts)
      .set(buildDeleteSyncFields({ now, currentVersion: impact.version, userId: args.userId }))
      .where(eq(customerSaleItemStockImpacts.id, impact.id));
  }
}
