// What a customer sale takes out of stock, on the business file. A line consumes its catalog
// item's linked inventory item, a made-in-house product's components (with
// wastage) or a bundle's children, recursively. Every stock change writes a
// `sale` movement referencing the sale; a movement whose id is already stored
// is not written again. A serial- or lot-tracked item gives up the units the
// line chose (`serials` / `lots`), else the oldest serials and the
// earliest-expiring lots; the impact and the movement keep which.
import { and, eq } from "drizzle-orm";

import { allocatePublicId } from "../lib/publicIds";
import { buildCreateSyncFields, buildDeleteSyncFields, buildUpdateSyncFields } from "../lib/sync";
import {
  applyTrackedDecrease,
  invertTrackedDetail,
  itemTrackingMode,
  mergeTrackingDetails,
  type TrackingDetail,
} from "../routes/tracking";
import { HttpError } from "../session";
import type { LocalDb as Db } from "./database";
import {
  customerSaleItemStockImpacts,
  inventoryItems,
  inventoryStockMovements,
  productInventoryComponents,
  productServiceBundleComponents,
  productsServices,
  roundTo,
  type CustomerSaleItemStockImpact,
} from "./schema";

type Product = typeof productsServices.$inferSelect;

export interface SaleStockInput {
  customerSaleItemId: string; // SLI- publicId
  quantity: number;
  product: Product;
  notes?: string;
  /** The serials or lots the line chose, for the one tracked item it takes. */
  detail?: TrackingDetail;
  stockImpactId?: string;
  stockMovementId?: string;
  stockReversalMovementId?: string;
}

export interface ResolvedStockImpact {
  customerSaleItemId: string;
  inventoryItemId: string; // ITM- publicId
  quantityConsumed: number;
  impactSource: "linked_inventory" | "made_in_house_component" | "bundle_child";
  sourceProductServiceId?: string;
  sourceProductServicePublicId?: string;
  stockImpactId?: string;
  stockMovementId?: string;
  stockReversalMovementId?: string;
  notes?: string;
  trackingDetail?: TrackingDetail | null;
}

const qty = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? roundTo(n, 3) : 0;
};
const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function getInventoryItem(db: Db, orgId: string, publicId: string) {
  const [row] = await db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), eq(inventoryItems.publicId, publicId)))
    .limit(1);
  return row && row.deletedAt == null ? row : null;
}

async function getProduct(db: Db, orgId: string, publicId: string) {
  const [row] = await db
    .select()
    .from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, publicId)))
    .limit(1);
  return row && row.deletedAt == null ? row : null;
}

const publicIdTaken =
  (db: Db, table: typeof inventoryStockMovements | typeof customerSaleItemStockImpacts, orgId: string) =>
  async (candidate: string) =>
    (
      await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate)))
        .limit(1)
    ).length > 0;

function deriveEffectId(baseId: string | undefined, index: number, total: number) {
  if (!baseId) return undefined;
  return total <= 1 ? baseId : `${baseId}-${index + 1}`;
}

async function resolveProductImpacts(
  db: Db,
  orgId: string,
  args: { product: Product; quantity: number; notes?: string; trail?: string[] },
): Promise<Array<Omit<ResolvedStockImpact, "customerSaleItemId">>> {
  const { product } = args;
  const quantity = qty(args.quantity);
  const trail = [...(args.trail ?? []), product.customName];
  if (quantity <= 0) return [];

  if (product.linkedInventoryItemId) {
    const item = await getInventoryItem(db, orgId, product.linkedInventoryItemId);
    if (!item) throw new HttpError(409, `Linked inventory item is missing for "${product.customName}"`);
    return [
      {
        inventoryItemId: item.publicId,
        quantityConsumed: quantity,
        impactSource: "linked_inventory",
        sourceProductServiceId: product.publicId,
        sourceProductServicePublicId: product.publicId,
        notes: opt(args.notes) ?? trail.join(" -> "),
      },
    ];
  }
  if (product.itemType === "service") return [];

  if (product.itemType === "bundle") {
    const components = (
      await db
        .select()
        .from(productServiceBundleComponents)
        .where(
          and(
            eq(productServiceBundleComponents.organizationId, orgId),
            eq(productServiceBundleComponents.parentProductServiceId, product.publicId),
          ),
        )
    ).filter((c) => c.deletedAt == null);
    const impacts: Array<Omit<ResolvedStockImpact, "customerSaleItemId">> = [];
    for (const component of components) {
      const child = await getProduct(db, orgId, component.childProductServiceId);
      if (!child) throw new HttpError(409, `Bundle component is missing for "${product.customName}"`);
      if (child.itemType === "bundle") {
        throw new HttpError(409, `Nested bundles are not supported yet ("${product.customName}" -> "${child.customName}")`);
      }
      const childImpacts = await resolveProductImpacts(db, orgId, {
        product: child,
        quantity: quantity * qty(component.quantityRequired),
        notes: opt(component.notes) ?? `${trail.join(" -> ")} -> ${child.customName}`,
        trail,
      });
      impacts.push(...childImpacts.map((i) => ({ ...i, impactSource: "bundle_child" as const })));
    }
    return impacts;
  }

  if (product.isMadeInHouse) {
    const components = (
      await db
        .select()
        .from(productInventoryComponents)
        .where(
          and(
            eq(productInventoryComponents.organizationId, orgId),
            eq(productInventoryComponents.productServiceId, product.publicId),
          ),
        )
    )
      .filter((c) => c.deletedAt == null)
      .sort((l, r) => l.publicId.localeCompare(r.publicId));
    return components
      .map((c) => ({
        inventoryItemId: c.inventoryItemId,
        quantityConsumed: qty(quantity * Number(c.quantityRequired ?? 0) * (1 + Number(c.wastagePercent ?? 0) / 100)),
        impactSource: "made_in_house_component" as const,
        sourceProductServiceId: product.publicId,
        sourceProductServicePublicId: product.publicId,
        notes: opt(c.notes) ?? `${trail.join(" -> ")} (${product.customName})`,
      }))
      .filter((i) => i.quantityConsumed > 0);
  }
  return [];
}

type StockImpact = {
  inventoryItemId: string;
  quantityConsumed: number;
  stockMovementId?: string | null;
  stockReversalMovementId?: string | null;
  trackingDetail?: TrackingDetail | null;
};

/** Totals per inventory item, keeping the first requested movement ids and the impacts they sum. */
function aggregate<T extends StockImpact>(impacts: T[]) {
  const totals = new Map<string, { quantityConsumed: number; stockMovementId?: string; stockReversalMovementId?: string; impacts: T[] }>();
  for (const i of impacts) {
    const current = totals.get(i.inventoryItemId);
    totals.set(i.inventoryItemId, {
      quantityConsumed: qty(Number(current?.quantityConsumed ?? 0) + Number(i.quantityConsumed ?? 0)),
      stockMovementId: current?.stockMovementId ?? i.stockMovementId ?? undefined,
      stockReversalMovementId: current?.stockReversalMovementId ?? i.stockReversalMovementId ?? undefined,
      impacts: [...(current?.impacts ?? []), i],
    });
  }
  return totals;
}

const chosen = (detail: TrackingDetail | null | undefined) => Boolean(detail?.serials?.length || detail?.lots?.length);

export async function resolveCustomerSaleStockImpacts(db: Db, orgId: string, inputs: SaleStockInput[]): Promise<ResolvedStockImpact[]> {
  const impacts: ResolvedStockImpact[] = [];
  for (const input of inputs) {
    const productImpacts: Array<Omit<ResolvedStockImpact, "customerSaleItemId">> = await resolveProductImpacts(db, orgId, {
      product: input.product,
      quantity: input.quantity,
      notes: input.notes,
    });
    if (chosen(input.detail)) {
      // The line's serials or lots belong to the one tracked item it takes.
      const tracked: typeof productImpacts = [];
      for (const impact of productImpacts) {
        if (itemTrackingMode((await getInventoryItem(db, orgId, impact.inventoryItemId)) ?? {})) tracked.push(impact);
      }
      if (tracked.length !== 1) {
        throw new HttpError(400, `Serials or lots can only be chosen for a line that takes one tracked item ("${input.product.customName}")`);
      }
      tracked[0].trackingDetail = input.detail;
    }
    impacts.push(
      ...productImpacts.map((impact, index) => ({
        ...impact,
        customerSaleItemId: input.customerSaleItemId,
        stockImpactId: deriveEffectId(input.stockImpactId, index, productImpacts.length),
        stockMovementId: deriveEffectId(input.stockMovementId, index, productImpacts.length),
        stockReversalMovementId: deriveEffectId(input.stockReversalMovementId, index, productImpacts.length),
      })),
    );
  }
  return impacts;
}

export async function assertCustomerSaleStockAvailability(db: Db, orgId: string, impacts: ResolvedStockImpact[]) {
  const shortages: string[] = [];
  for (const [publicId, total] of aggregate(impacts)) {
    const item = await getInventoryItem(db, orgId, publicId);
    if (!item) throw new HttpError(409, `A required inventory item is missing: ${publicId}`);
    if (item.trackStock === false || item.allowNegativeStock) continue;
    const available = Number(item.currentStock ?? 0);
    if (available < total.quantityConsumed) {
      shortages.push(`${item.itemName}: ${available.toFixed(3)} available, ${total.quantityConsumed.toFixed(3)} required`);
    }
  }
  if (shortages.length) throw new HttpError(409, `Insufficient stock for sale: ${shortages.join("; ")}`);
}

/** Takes the impacts out of stock (or puts them back with `reverse`), one `sale` movement per inventory item. */
export async function applyCustomerSaleStockImpacts(
  db: Db,
  args: {
    organizationId: string;
    salePublicId: string;
    impacts: Array<ResolvedStockImpact | CustomerSaleItemStockImpact>;
    reverse?: boolean;
    notes?: string;
    /** The business date a sold serial's warranty runs from. */
    today?: string;
  },
) {
  const now = Date.now();
  for (const [publicId, total] of aggregate<StockImpact>(args.impacts)) {
    const item = await getInventoryItem(db, args.organizationId, publicId);
    if (!item) throw new HttpError(409, `A required inventory item is missing: ${publicId}`);
    const stockBefore = Number(item.currentStock ?? 0);
    const stockDelta = args.reverse ? total.quantityConsumed : -total.quantityConsumed;
    const stockAfter = qty(stockBefore + stockDelta);
    if (!args.reverse && item.trackStock !== false && !item.allowNegativeStock && stockAfter < 0) {
      throw new HttpError(409, `Insufficient stock for "${item.itemName}"`);
    }
    const movementPublicId =
      (args.reverse ? total.stockReversalMovementId : total.stockMovementId) ??
      (await allocatePublicId("inventoryStockMovements", publicIdTaken(db, inventoryStockMovements, args.organizationId)));
    const [existing] = await db
      .select({ deletedAt: inventoryStockMovements.deletedAt })
      .from(inventoryStockMovements)
      .where(and(eq(inventoryStockMovements.organizationId, args.organizationId), eq(inventoryStockMovements.publicId, movementPublicId)))
      .limit(1);
    if (existing && existing.deletedAt == null) continue;

    let trackingDetail: TrackingDetail | null = null;
    if (itemTrackingMode(item)) {
      if (args.reverse) {
        trackingDetail = mergeTrackingDetails(total.impacts.map((i) => i.trackingDetail));
        invertTrackedDetail(db, {
          organizationId: args.organizationId,
          item,
          detail: trackingDetail,
          direction: "restock",
          refType: "customer_sale",
          refId: args.salePublicId,
        });
      } else {
        // Chosen units go first, so the oldest-first picks for the other impacts cannot take them.
        for (const impact of [...total.impacts].sort((a, b) => Number(!chosen(a.trackingDetail)) - Number(!chosen(b.trackingDetail)))) {
          impact.trackingDetail = applyTrackedDecrease(db, {
            organizationId: args.organizationId,
            item,
            quantity: impact.quantityConsumed,
            detail: impact.trackingDetail ?? undefined,
            autoPick: true,
            consumeStatus: "sold",
            refType: "customer_sale",
            refId: args.salePublicId,
            today: args.today,
          });
        }
        trackingDetail = mergeTrackingDetails(total.impacts.map((i) => i.trackingDetail));
      }
    }

    await db
      .update(inventoryItems)
      .set({ currentStock: stockAfter, ...buildUpdateSyncFields({ now, currentVersion: item.version }) })
      .where(eq(inventoryItems.id, item.id));
    await db.insert(inventoryStockMovements).values({
      organizationId: args.organizationId,
      publicId: movementPublicId,
      inventoryItemId: item.publicId,
      movementType: "sale",
      quantity: stockDelta,
      stockBefore,
      stockAfter,
      unitCost: item.costPrice ?? null,
      referenceType: "customer_sale",
      referenceId: args.salePublicId,
      trackingDetail,
      notes: opt(args.notes) ?? (args.reverse ? "Customer sale reversal" : "Customer sale"),
      createdAt: now,
      ...buildCreateSyncFields({ now }),
    });
  }
}

export async function persistCustomerSaleStockImpacts(
  db: Db,
  args: { organizationId: string; customerSalePublicId: string; impacts: ResolvedStockImpact[] },
) {
  const now = Date.now();
  for (const impact of args.impacts) {
    const publicId =
      impact.stockImpactId ??
      (await allocatePublicId("customerSaleItemStockImpacts", publicIdTaken(db, customerSaleItemStockImpacts, args.organizationId)));
    const [existing] = await db
      .select()
      .from(customerSaleItemStockImpacts)
      .where(and(eq(customerSaleItemStockImpacts.organizationId, args.organizationId), eq(customerSaleItemStockImpacts.publicId, publicId)))
      .limit(1);
    if (existing && existing.deletedAt == null) continue;
    const values = {
      stockMovementId: impact.stockMovementId,
      stockReversalMovementId: impact.stockReversalMovementId,
      customerSaleId: args.customerSalePublicId,
      customerSaleItemId: impact.customerSaleItemId,
      inventoryItemId: impact.inventoryItemId,
      quantityConsumed: qty(impact.quantityConsumed),
      impactSource: impact.impactSource,
      sourceProductServiceId: impact.sourceProductServiceId,
      sourceProductServicePublicId: impact.sourceProductServicePublicId,
      trackingDetail: impact.trackingDetail ?? null,
      notes: opt(impact.notes),
    };
    if (existing) {
      // A save that re-sends the same impact id brings the soft-deleted row back.
      await db
        .update(customerSaleItemStockImpacts)
        .set({ ...values, deletedAt: null, deletedByUserId: null, ...buildUpdateSyncFields({ now, currentVersion: existing.version }) })
        .where(eq(customerSaleItemStockImpacts.id, existing.id));
    } else {
      await db.insert(customerSaleItemStockImpacts).values({
        organizationId: args.organizationId,
        publicId,
        ...values,
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
    }
  }
}

export async function loadCustomerSaleStockImpacts(db: Db, organizationId: string, customerSalePublicId: string) {
  return (
    await db
      .select()
      .from(customerSaleItemStockImpacts)
      .where(
        and(
          eq(customerSaleItemStockImpacts.organizationId, organizationId),
          eq(customerSaleItemStockImpacts.customerSaleId, customerSalePublicId),
        ),
      )
  ).filter((i) => i.deletedAt == null);
}

export async function deleteCustomerSaleStockImpacts(db: Db, impacts: CustomerSaleItemStockImpact[]) {
  const now = Date.now();
  for (const impact of impacts) {
    await db
      .update(customerSaleItemStockImpacts)
      .set(buildDeleteSyncFields({ now, currentVersion: impact.version }))
      .where(eq(customerSaleItemStockImpacts.id, impact.id));
  }
}
