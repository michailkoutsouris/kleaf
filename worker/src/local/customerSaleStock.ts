// What a customer sale takes out of stock, on the business file: the SQLite
// counterpart of ../lib/customerSaleStock.ts. A line consumes its catalog
// item's linked inventory item, a made-in-house product's components (with
// wastage) or a bundle's children, recursively. Every stock change writes a
// `sale` movement referencing the sale; a movement whose id is already stored
// is not written again.
import { and, eq } from "drizzle-orm";

import { allocatePublicId } from "../lib/publicIds";
import { buildCreateSyncFields, buildDeleteSyncFields, buildUpdateSyncFields } from "../lib/sync";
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
  if (!row || row.deletedAt != null) return null;
  // shortcut: the sale engine does not pick serials or lots yet, so a sale refuses a tracked
  // item (inventory itself tracks them since "Lots, expiry and stock counts on SQLite").
  if (row.trackingMode === "serial" || row.trackingMode === "lot") {
    throw new HttpError(501, "Serial and lot tracking is not available in this version yet");
  }
  return row;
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

/** Totals per inventory item, keeping the first requested movement ids. */
function aggregate(
  impacts: Array<{ inventoryItemId: string; quantityConsumed: number; stockMovementId?: string | null; stockReversalMovementId?: string | null }>,
) {
  const totals = new Map<string, { quantityConsumed: number; stockMovementId?: string; stockReversalMovementId?: string }>();
  for (const i of impacts) {
    const current = totals.get(i.inventoryItemId);
    totals.set(i.inventoryItemId, {
      quantityConsumed: qty(Number(current?.quantityConsumed ?? 0) + Number(i.quantityConsumed ?? 0)),
      stockMovementId: current?.stockMovementId ?? i.stockMovementId ?? undefined,
      stockReversalMovementId: current?.stockReversalMovementId ?? i.stockReversalMovementId ?? undefined,
    });
  }
  return totals;
}

export async function resolveCustomerSaleStockImpacts(db: Db, orgId: string, inputs: SaleStockInput[]): Promise<ResolvedStockImpact[]> {
  const impacts: ResolvedStockImpact[] = [];
  for (const input of inputs) {
    const productImpacts = await resolveProductImpacts(db, orgId, { product: input.product, quantity: input.quantity, notes: input.notes });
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
  },
) {
  const now = Date.now();
  for (const [publicId, total] of aggregate(args.impacts)) {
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
