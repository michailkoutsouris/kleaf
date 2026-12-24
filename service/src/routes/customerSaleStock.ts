// What a customer sale takes out of stock, on the business file. A line
// consumes the inventory item its product is sold from, a made-in-house product's
// components (with wastage) or a bundle's children, recursively. Every stock
// change writes a `sale` movement referencing the sale. A serial- or
// lot-tracked item gives up the units the line chose (`serials` / `lots`), else
// the oldest serials and the earliest-expiring lots; the impact and the
// movement keep which.
import { roundQuantity } from "../../../src/shared/rounding";
import { withWaste } from "../../../src/shared/margin";
import { and, eq, isNull } from "drizzle-orm";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId } from "../lib/publicIds";
import { NEXT_VERSION } from "../local/mutations";
import {
  applyTrackedDecrease,
  invertTrackedDetail,
  itemTrackingMode,
  mergeTrackingDetails,
  type TrackingDetail,
} from "../local/stock";
import { HttpError } from "../lib/rpc-error";
import type { LocalDb as Db } from "../local/database";
import { customerSaleItems, customerSaleItemStockImpacts, inventoryItems, productInventoryComponents, productServiceBundleComponents, productsServices, type CustomerSaleItemStockImpact, createStamp } from "../local/schema";
import { findLive } from "../local/entity-store";
import { otherGoodsIn } from "../local/sale-costs";
import { assertStockAvailable, mayGoNegative, moveStock } from "../local/stock";

type Product = typeof productsServices.$inferSelect;

export interface SaleStockInput {
  customerSaleItemId: string; // SLI- publicId
  quantity: number;
  product: Product;
  notes?: string | null;
  /** The serials or lots the line chose, for the one tracked item it takes. */
  detail?: TrackingDetail;
}

export interface ResolvedStockImpact {
  customerSaleItemId: string;
  inventoryItemId: string; // ITM- publicId
  quantityConsumed: number;
  impactSource: "made_in_house_component" | "linked_inventory" | "bundle_child";
  sourceProductServiceId?: string;
  notes?: string | null;
  trackingDetail?: TrackingDetail | null;
}

const qty = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? roundQuantity(n) : 0;
};

async function resolveProductImpacts(
  db: Db,
  args: { product: Product; quantity: number; notes?: string | null; trail?: string[] },
): Promise<Array<Omit<ResolvedStockImpact, "customerSaleItemId">>> {
  const { product } = args;
  const quantity = qty(args.quantity);
  const trail = [...(args.trail ?? []), product.customName];
  if (quantity <= 0) return [];

  if (product.itemType === "service") return [];

  if (product.itemType === "bundle") {
    const components = (
      await db
        .select()
        .from(productServiceBundleComponents)
        .where(
          and(
            eq(productServiceBundleComponents.parentProductServiceId, product.publicId),
          ),
        )
    ).filter((c) => c.deletedAt == null);
    const impacts: Array<Omit<ResolvedStockImpact, "customerSaleItemId">> = [];
    for (const component of components) {
      const child = await findLive(db, productsServices, component.childProductServiceId);
      if (!child) throw new HttpError(409, 'A component of "{{product}}" is missing', { product: product.customName });
      if (child.itemType === "bundle") {
        throw new HttpError(409, 'A bundle cannot hold another bundle ("{{product}}" holds "{{child}}")', { product: product.customName, child: child.customName });
      }
      const childImpacts = await resolveProductImpacts(db, {
        product: child,
        quantity: quantity * qty(component.quantityRequired),
        notes: toOptionalString(component.notes) ?? `${trail.join(" -> ")} -> ${child.customName}`,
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
            eq(productInventoryComponents.productServiceId, product.publicId),
          ),
        )
    )
      .filter((c) => c.deletedAt == null)
      .sort((l, r) => l.publicId.localeCompare(r.publicId));
    return components
      .map((c) => ({
        inventoryItemId: c.inventoryItemId,
        quantityConsumed: qty(quantity * withWaste(c.quantityRequired ?? 0, c.wastePercent)),
        impactSource: "made_in_house_component" as const,
        sourceProductServiceId: product.publicId,
        notes: toOptionalString(c.notes) ?? `${trail.join(" -> ")} (${product.customName})`,
      }))
      .filter((i) => i.quantityConsumed > 0);
  }
  if (!product.inventoryItemId) return [];
  return [{ inventoryItemId: product.inventoryItemId, quantityConsumed: quantity, impactSource: "linked_inventory", sourceProductServiceId: product.publicId, notes: args.notes ?? null }];
}

type StockImpact = {
  inventoryItemId: string;
  quantityConsumed: number;
  trackingDetail?: TrackingDetail | null;
};

/** Totals per inventory item, with the impacts they sum. */
function aggregate<T extends StockImpact>(impacts: T[]) {
  const totals = new Map<string, { quantityConsumed: number; impacts: T[] }>();
  for (const i of impacts) {
    const current = totals.get(i.inventoryItemId);
    totals.set(i.inventoryItemId, {
      quantityConsumed: qty((current?.quantityConsumed ?? 0) + (i.quantityConsumed ?? 0)),
      impacts: [...(current?.impacts ?? []), i],
    });
  }
  return totals;
}

const chosen = (detail: TrackingDetail | null | undefined) => Boolean(detail?.serials?.length || detail?.lots?.length);

export async function resolveCustomerSaleStockImpacts(db: Db, inputs: SaleStockInput[]): Promise<ResolvedStockImpact[]> {
  const impacts: ResolvedStockImpact[] = [];
  for (const input of inputs) {
    const productImpacts: Array<Omit<ResolvedStockImpact, "customerSaleItemId">> = await resolveProductImpacts(db, {
      product: input.product,
      quantity: input.quantity,
      notes: input.notes,
    });
    if (chosen(input.detail)) {
      // The line's serials or lots belong to the one tracked item it takes.
      const tracked: typeof productImpacts = [];
      for (const impact of productImpacts) {
        if (itemTrackingMode((await findLive(db, inventoryItems, impact.inventoryItemId)) ?? {})) tracked.push(impact);
      }
      if (tracked.length !== 1) {
        throw new HttpError(400, 'Serials or lots can only be chosen for a line that takes one tracked item ("{{product}}")', { product: input.product.customName });
      }
      tracked[0].trackingDetail = input.detail;
    }
    impacts.push(...productImpacts.map((impact) => ({ ...impact, customerSaleItemId: input.customerSaleItemId })));
  }
  return impacts;
}

/** Says on each line what goods in it take no stock, so that its cost never follows a recipe or an item changed later. */
export async function persistOtherGoods(db: Db, inputs: readonly SaleStockInput[], impacts: readonly ResolvedStockImpact[]) {
  for (const { customerSaleItemId, product } of inputs) {
    const parts = product.itemType !== "bundle" ? [product] : await db.select({ publicId: productsServices.publicId, itemType: productsServices.itemType }).from(productServiceBundleComponents)
      .innerJoin(productsServices, eq(productsServices.publicId, productServiceBundleComponents.childProductServiceId))
      .where(and(eq(productServiceBundleComponents.parentProductServiceId, product.publicId), isNull(productServiceBundleComponents.deletedAt)));
    const otherGoods = otherGoodsIn(parts, new Set(impacts.filter((impact) => impact.customerSaleItemId === customerSaleItemId).map((impact) => impact.sourceProductServiceId)));
    await db.update(customerSaleItems).set({ otherGoods }).where(eq(customerSaleItems.publicId, customerSaleItemId));
  }
}

/**
 * Refuses a line that takes goods with serial numbers or lots, for a sale made without its form
 * (a recurring one): there nobody sees which would go, and a serial's warranty and a lot's recall follow it.
 */
export async function assertNothingTracked(db: Db, lines: ReadonlyArray<{ catalogItemId: string; quantity: number }>) {
  for (const line of lines) {
    const product = await findLive(db, productsServices, line.catalogItemId);
    for (const impact of product ? await resolveProductImpacts(db, { product, quantity: line.quantity }) : []) {
      if (itemTrackingMode((await findLive(db, inventoryItems, impact.inventoryItemId)) ?? {})) {
        throw new HttpError(409, '"{{product}}" takes goods with serial numbers or lots, which are chosen on each sale. It cannot be in a recurring sale', { product: product!.customName });
      }
    }
  }
}

export async function assertCustomerSaleStockAvailability(db: Db, impacts: ResolvedStockImpact[]) {
  const shortages: string[] = [];
  for (const [publicId, total] of aggregate(impacts)) {
    const item = await findLive(db, inventoryItems, publicId);
    if (!item) throw new HttpError(409, "A required inventory item is missing: {{item}}", { item: publicId });
    if (mayGoNegative(item)) continue;
    const available = item.currentStock ?? 0;
    if (available < total.quantityConsumed) {
      shortages.push(`${item.name} (${roundQuantity(available)} / ${roundQuantity(total.quantityConsumed)})`);
    }
  }
  if (shortages.length) throw new HttpError(409, "Not enough stock for this sale (in stock / needed): {{items}}", { items: shortages.join("; ") });
}

/** Takes the impacts out of stock (or puts them back with `reverse`), one `sale` movement per inventory item. */
export async function applyCustomerSaleStockImpacts(
  db: Db,
  args: {
    salePublicId: string;
    impacts: Array<ResolvedStockImpact | CustomerSaleItemStockImpact>;
    reverse?: boolean;
    notes?: string | null;
    /** The day a sold serial's warranty runs from: the sale's. */
    today?: string;
  },
) {
  for (const [publicId, total] of aggregate<StockImpact>(args.impacts)) {
    const item = await findLive(db, inventoryItems, publicId);
    if (!item) throw new HttpError(409, "A required inventory item is missing: {{item}}", { item: publicId });
    const stockDelta = args.reverse ? total.quantityConsumed : -total.quantityConsumed;
    // Refused before any serial or lot is given up.
    if (!args.reverse) assertStockAvailable(item, qty((item.currentStock ?? 0) + stockDelta));

    let trackingDetail: TrackingDetail | null = null;
    if (itemTrackingMode(item)) {
      if (args.reverse) {
        trackingDetail = mergeTrackingDetails(total.impacts.map((i) => i.trackingDetail));
        invertTrackedDetail(db, {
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

    await moveStock(db, item, {
      movementType: "sale",
      delta: stockDelta,
      unitCost: item.costPrice ?? null,
      referenceType: "customer_sale",
      referenceId: args.salePublicId,
      trackingDetail,
      // No text of its own: the window words a sale's movement from its reference.
      notes: toOptionalString(args.notes) ?? null,
    });
  }
}

export async function persistCustomerSaleStockImpacts(
  db: Db,
  args: { customerSaleId: string; impacts: ResolvedStockImpact[] },
) {
  const now = Date.now();
  for (const impact of args.impacts) {
    await db.insert(customerSaleItemStockImpacts).values({
      publicId: allocatePublicId(db, "customerSaleItemStockImpacts"),
      customerSaleId: args.customerSaleId,
      customerSaleItemId: impact.customerSaleItemId,
      inventoryItemId: impact.inventoryItemId,
      quantityConsumed: qty(impact.quantityConsumed),
      impactSource: impact.impactSource,
      sourceProductServiceId: impact.sourceProductServiceId,
      trackingDetail: impact.trackingDetail ?? null,
      notes: toOptionalString(impact.notes),
      ...createStamp(now),
    });
  }
}

export async function loadCustomerSaleStockImpacts(db: Db, customerSaleId: string) {
  return (
    await db
      .select()
      .from(customerSaleItemStockImpacts)
      .where(
        and(
          eq(customerSaleItemStockImpacts.customerSaleId, customerSaleId),
        ),
      )
  ).filter((i) => i.deletedAt == null);
}

export async function deleteCustomerSaleStockImpacts(db: Db, impacts: CustomerSaleItemStockImpact[]) {
  const now = Date.now();
  for (const impact of impacts) {
    await db
      .update(customerSaleItemStockImpacts)
      .set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now })
      .where(eq(customerSaleItemStockImpacts.id, impact.id));
  }
}
