// What each sale line, and each part of one that came back, cost the business: the stock it took at
// what that stock was bought for (src/shared/stock-costs.ts), or a sold vehicle's own cost. A line
// that took no stock has none: a service has no goods in it, and for any other nobody knows.
import { eq, inArray, isNull } from "drizzle-orm";

import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { stockCosts, type CostedMovement, type NamedUnits, type UnitsCost } from "../../../src/shared/stock-costs";
import { taxInCost, UNIT_COST_DECIMALS, type readSettings } from "./business-settings";
import type { LocalDb } from "./database";
import { asEntered } from "./entity-store";
import { takenByLines } from "./sale-returns";
import {
  activityLog, customerSaleItems, customerSaleItemStockImpacts, customerSales, inventoryItems, inventoryStockMovements, productServiceBundleComponents, productsServices, repairOrderItems,
  saleReturnItems, saleReturns, vehicleSalesListings, type CustomerSale, type CustomerSaleItem, type SaleReturnItem,
} from "./schema";
import type { TrackingDetail } from "./stock";

type BusinessSettings = Awaited<ReturnType<typeof readSettings>>;

/** A sale line, or a part of one that came back (its amounts below zero), with the cost of its goods. */
export interface CostedLine {
  sale: CustomerSale;
  line: CustomerSaleItem;
  /** The day it counts on: the sale's, or the return's. */
  date: string;
  quantity: number;
  net: number;
  /** Of `net`, in the business currency's places: a service's (no goods in it), and that of goods whose cost is known, `cost` in all. */
  serviceNet: number;
  knownNet: number;
  cost: number;
}

function groupBy<Row>(rows: readonly Row[], keyOf: (row: Row) => string): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group) group.push(row);
    else groups.set(keyOf(row), [row]);
  }
  return groups;
}

/** A typed cost without tax, where the business types costs that include it: less the `tax` kept with it, else (typed before kleaf kept it) by the group and rates of today. */
function netOfTax(settings: BusinessSettings, cost: number | null | undefined, tax: number | null | undefined, taxGroupId: string | null | undefined): number | null {
  if (!cost) return null;
  return settings.costsIncludeTax ? roundMoney(cost - (tax ?? taxInCost(settings.tax, cost, taxGroupId)!), UNIT_COST_DECIMALS) : cost;
}

const namedUnits = (detail: TrackingDetail | null | undefined): NamedUnits[] => [
  ...(detail?.serials ?? []).map((name) => ({ name, quantity: 1 })),
  ...(detail?.lots ?? []).map(({ lotNumber, quantity }) => ({ name: lotNumber, quantity })),
];

/** How many stock movements of an item a sale's History entry had made: what it gave back, and what it took. */
function movesOf({ before, after }: Pick<typeof activityLog.$inferSelect, "before" | "after">, itemId: string): number {
  const impacts = (snapshot: Record<string, unknown> | null) =>
    ((snapshot?.stock_impacts ?? []) as Array<{ publicId: string; inventoryItemId: string; quantityConsumed: number }>)
      .filter((impact) => impact.inventoryItemId === itemId && impact.quantityConsumed > 0).map((impact) => impact.publicId);
  const [had, has] = [impacts(before), impacts(after)];
  return Number(had.some((id) => !has.includes(id))) + Number(has.some((id) => !had.includes(id)));
}

/** Every movement in the order it was entered, with what a unit coming in cost and whose units they are. */
function costedMovements(db: LocalDb, settings: BusinessSettings, items: ReadonlyMap<string, typeof inventoryItems.$inferSelect>, returned: readonly SaleReturnItem[]): CostedMovement[] {
  // Deleting an item deletes its movements with it, but what was sold of it still cost what it did.
  const movements = db.select().from(inventoryStockMovements).orderBy(asEntered).all()
    .filter((movement) => movement.deletedAt == null || movement.deletedAt === items.get(movement.inventoryItemId)?.deletedAt);
  // A return's movements all move the units it brought back (ReturnedStock.movementIds): two each time round, four where
  // they are damaged, the first of which brings them back.
  const ofReturns = new Map<string, Pick<CostedMovement, "returned" | "of">>();
  for (const { damaged, stock } of returned) {
    for (const { movementIds = [] } of stock) movementIds.forEach((id, at) => ofReturns.set(id, at % (damaged ? 4 : 2) === 0 ? { returned: true } : { of: movementIds[at - 1] }));
  }
  const undone = new Map(
    db.select().from(activityLog)
      .where(inArray(activityLog.id, db.select({ id: inventoryStockMovements.referenceId }).from(inventoryStockMovements).where(eq(inventoryStockMovements.referenceType, "reversal")))).all()
      .map((entry) => [entry.id, entry]),
  );
  const whose = (movement: (typeof movements)[number]): Partial<CostedMovement> => {
    const { publicId, movementType, inventoryItemId, referenceType, referenceId } = movement;
    const ofReturn = ofReturns.get(publicId);
    // Damaged goods are nobody's once they are back.
    if (ofReturn?.returned || movementType === "sale" || (movementType === "out" && referenceType === "repair_order")) return { ...ofReturn, record: `${referenceType}:${referenceId}` };
    if (ofReturn) return ofReturn;
    if (movementType === "transfer_in") return { of: referenceId ?? undefined };
    const entry = referenceType === "reversal" ? undone.get(referenceId ?? "") : undefined;
    if (entry?.entityType === "customer_sale") return { record: `customer_sale:${entry.entityId}`, undo: { entry: entry.id, moves: movesOf(entry, inventoryItemId) } };
    return { undoes: entry?.after?.movement_id as string | undefined };
  };
  return movements.map((movement) => ({
    id: movement.publicId,
    itemId: movement.inventoryItemId,
    quantity: movement.quantity,
    unitCost: movement.costBasis === "net" ? movement.unitCost : netOfTax(settings, movement.unitCost, movement.unitTax, items.get(movement.inventoryItemId)?.taxGroupId),
    delivery: movement.referenceType === "purchase_order",
    named: namedUnits(movement.trackingDetail),
    ...whose(movement),
  }));
}

/**
 * The goods in a catalog item sold that took no stock (`other_goods`): none (0) where it is a service or its
 * stock left with it, a cost nobody knows (null) otherwise. `parts` are the item itself, or what a bundle holds.
 */
export const otherGoodsIn = (parts: ReadonlyArray<{ publicId: string; itemType: string | null } | undefined>, tookStockOf: ReadonlySet<string | null | undefined>) => ({
  cost: parts.length > 0 && parts.every((part) => part && (part.itemType === "service" || tookStockOf.has(part.publicId))) ? 0 : null,
});

/** The movement that brought back each stock item of a standing return's line: the last one, or the one before it where damaged goods left at once. */
const broughtBack = ({ stock, damaged }: Pick<SaleReturnItem, "stock" | "damaged">) => stock.map(({ movementIds }) => movementIds?.at(damaged ? -2 : -1) ?? "");

/** The cost of a line's goods, a kind of goods at a time: known only as far as every one of them is. */
function goods(parts: readonly UnitsCost[]): { share: number; cost: number } {
  const share = Math.min(...parts.map(({ quantity, known }) => (quantity > 0 ? known / quantity : 0)));
  return { share, cost: share > 0 ? parts.reduce((sum, { quantity, known, cost }) => sum + (cost / known) * quantity * share, 0) : 0 };
}

/** Every line sold and every part that came back from `from` to `to`, each on its own day, with what its goods cost. */
export function costedLines(db: LocalDb, settings: BusinessSettings, from: string, to: string): CostedLine[] {
  const within = (date: string | null) => date != null && date >= from && date <= to;
  const returns = groupBy(db.select().from(saleReturns).where(isNull(saleReturns.deletedAt)).orderBy(asEntered).all(), (one) => one.customerSaleId);
  const sales = db.select().from(customerSales).where(isNull(customerSales.deletedAt)).orderBy(asEntered).all()
    .filter((sale) => within(sale.saleDate) || returns.get(sale.publicId)?.some((one) => within(one.returnDate)));
  const linesOf = groupBy(db.select().from(customerSaleItems).where(isNull(customerSaleItems.deletedAt)).orderBy(asEntered).all(), (line) => line.customerSaleId);
  const items = new Map(db.select().from(inventoryItems).all().map((item) => [item.publicId, item]));
  const returned = db.select().from(saleReturnItems).orderBy(asEntered).all();
  const partsOf = groupBy(returned.filter((one) => one.deletedAt == null), (one) => one.saleReturnId);
  const costs = stockCosts(costedMovements(db, settings, items, returned));
  const otherCost = otherCosts(db, settings, items);

  return sales.flatMap((sale) => {
    const lines = linesOf.get(sale.publicId) ?? [];
    const taken = takenByLines(db, sale, lines, { deletedItems: true });
    return lines.flatMap((line) => {
      const stock = taken.get(line.publicId) ?? [];
      const other = otherCost(sale, line, stock.length > 0);
      /**
       * `quantity` of the line on a day of its own, its goods in stock having cost `inStock`; `whole` is the line it is a part
       * of. Rounded here and nowhere later, so that every table of these lines adds up to the same total.
       */
      const costed = (date: string, quantity: number, net: number, inStock: readonly UnitsCost[], whole?: { share: number }) => {
        const parts = [...inStock, ...(other === 0 ? [] : [{ quantity, known: other == null ? 0 : quantity, cost: (other ?? 0) * quantity }])];
        const { share, cost } = parts.length > 0 ? goods(parts) : { share: whole?.share ?? 0, cost: 0 };
        return {
          sale, line, date, quantity, net, share, serviceNet: parts.length === 0 && !stock.length ? net : 0,
          knownNet: roundMoney(net * share, settings.currency), cost: roundMoney(cost, settings.currency),
        };
      };
      const parts = (returns.get(sale.publicId) ?? []).flatMap((one) =>
        (partsOf.get(one.publicId) ?? []).filter((part) => part.customerSaleItemId === line.publicId).map((part) => ({ ...part, date: one.returnDate })));
      const sold = costed(sale.saleDate ?? "", line.quantity ?? 0, line.netAmount, stock.map(({ inventoryItemId, quantity, trackingDetail, repairOrderId }) => {
        const back = parts.flatMap((part) => part.stock.flatMap((one, at) => (one.inventoryItemId === inventoryItemId ? [broughtBack(part)[at]!] : [])));
        if (!repairOrderId) return costs.ofRecord(`customer_sale:${sale.publicId}`, inventoryItemId, quantity, back, namedUnits(trackingDetail));
        // A repair's part is the line itself, which may be corrected since: what the order never took of it has no known
        // cost, and what it took beyond it is not of this sale.
        const sells = line.quantity ?? 0;
        return { ...costs.ofRecord(`repair_order:${repairOrderId}`, inventoryItemId, Math.min(quantity, sells), back, namedUnits(trackingDetail)), quantity: sells };
      }));
      let left = sold;
      const back = parts.map((part) => {
        const came = costed(part.date, part.quantity, part.netAmount, broughtBack(part).map(costs.ofMovement), sold);
        const less = (of: "net" | "knownNet" | "cost", took: number) => roundMoney(left[of] - took, settings.currency);
        // The part that brings the last of the line back takes what the rounding of the others left, as its amounts do
        // (returnedFigures); of the net only where they add up to the line's: its price may have changed since.
        const quantity = roundQuantity(left.quantity - part.quantity);
        const cost = quantity === 0 ? left.cost : came.cost;
        const knownNet = quantity === 0 && left.net === came.net ? left.knownNet : came.knownNet;
        left = { ...left, quantity, net: less("net", came.net), knownNet: less("knownNet", knownNet), cost: less("cost", cost) };
        // Damaged goods came back worth nothing: what they cost stays spent.
        return { ...came, quantity: -part.quantity, net: -came.net, serviceNet: -came.serviceNet, knownNet: -knownNet, cost: part.damaged ? 0 : -cost };
      });
      return [sold, ...back].filter(({ date }) => within(date));
    });
  });
}

/**
 * What the goods of a line that took no stock had cost a unit: 0 where there are none, null where nobody
 * knows. As the line keeps it; one saved before lines did is read by today's catalog.
 */
function otherCosts(db: LocalDb, settings: BusinessSettings, items: ReadonlyMap<string, typeof inventoryItems.$inferSelect>) {
  const listings = new Map(db.select().from(vehicleSalesListings).where(isNull(vehicleSalesListings.deletedAt)).all().map((listing) => [listing.publicId, listing]));
  const orderLines = new Map(db.select().from(repairOrderItems).all().map((line) => [line.publicId, line]));
  const products = new Map(db.select().from(productsServices).all().map((product) => [product.publicId, product]));
  const held = groupBy(db.select().from(productServiceBundleComponents).where(isNull(productServiceBundleComponents.deletedAt)).all(), (one) => one.parentProductServiceId);
  const tookFor = groupBy(db.select().from(customerSaleItemStockImpacts).where(isNull(customerSaleItemStockImpacts.deletedAt)).all(), (impact) => impact.customerSaleItemId);

  return (sale: CustomerSale, line: CustomerSaleItem, tookStock: boolean): number | null => {
    const listing = sale.sourceType === "vehicle_sales_listing" && !line.productServiceId ? listings.get(sale.sourceId ?? "") : undefined;
    const part = items.get(orderLines.get(line.sourceLineId ?? "")?.inventoryItemId ?? "");
    const today = () => {
      if (listing) return listing.acquisitionCost || null;
      const product = products.get(line.productServiceId ?? "");
      if (product) return otherGoodsIn(product.itemType === "bundle" ? (held.get(product.publicId) ?? []).map((one) => products.get(one.childProductServiceId)) : [product], new Set(tookFor.get(line.publicId)?.map((impact) => impact.sourceProductServiceId))).cost;
      if (tookStock || sale.sourceType === "rental_agreement" || (sale.sourceType === "repair_order" && line.unitLabel === "hour")) return 0;
      return part?.trackStock === false ? part.costPrice || null : null;
    };
    const { cost, tax = null } = line.otherGoods ?? { cost: today() };
    return cost === 0 ? 0 : netOfTax(settings, cost, tax, (listing ?? part)?.taxGroupId);
  };
}
