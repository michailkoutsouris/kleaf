// What the goods of a purchase order cost as they came in, kept on their stock movements and on the
// supplier's own price. It is worked out here alone, at once: as goods are received, as a partly received
// order is corrected, and as the business first says whether its costs include tax.
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { roundMoney } from "../../../src/shared/rounding";
import { computeLineTaxes, percentLineAmount } from "../../../src/shared/tax-engine";
import { allocatePublicId } from "../lib/publicIds";
import { readProcurementSettings, readGeneralSettings, settingsRow } from "./business-settings";
import type { LocalDb } from "./database";
import { asEntered } from "./entity-store";
import { NEXT_VERSION } from "./mutations";
import {
  createStamp, inventoryItems, inventoryItemSuppliers, inventoryStockMovements, inventorySuppliers, purchaseOrderItems, purchaseOrderReceiptItems, purchaseOrderReceipts, purchaseOrders,
} from "./schema";
import { keptCost, supplierLink } from "./stock";

type Order = typeof purchaseOrders.$inferSelect;
type OrderItem = typeof purchaseOrderItems.$inferSelect;
type Item = typeof inventoryItems.$inferSelect;

export const orderLines = (db: LocalDb, orderId: string) =>
  db.select().from(purchaseOrderItems).where(and(eq(purchaseOrderItems.purchaseOrderId, orderId), isNull(purchaseOrderItems.deletedAt))).orderBy(asEntered).all();

/**
 * Whether the prices on orders are read by the business's answer: it holds for the orders saved before it was
 * asked too. Once the answer was changed (another History entry than the one that first gave it), or while there
 * is none, null: an order's own figures say how it was saved.
 */
function answerForAll(db: LocalDb): boolean | null {
  const changed = db.get(sql`
    SELECT 1 FROM activity_log WHERE entity_type = 'settings' AND action = 'update' AND reversed_at IS NULL
      AND json_extract("before", '$.data.procurement.costsIncludeTax') <> json_extract("after", '$.data.procurement.costsIncludeTax')`);
  return changed ? null : readProcurementSettings(settingsRow(db)).costsIncludeTax;
}

/** A line's amount without tax and with it: as the order keeps them, or by `includesTax`, at the taxes the line was saved with. */
function lineFigures(line: OrderItem, currency: string, includesTax: boolean | null) {
  if (includesTax === null) return { net: line.netAmount, gross: line.lineTotal };
  const codes = line.taxes ?? [];
  return computeLineTaxes(
    { taxCodes: codes.map((tax) => ({ ...tax, id: tax.code })), taxGroups: [{ id: "own", label: {}, codes: codes.map((tax) => tax.code) }] },
    { amount: percentLineAmount(line.quantityOrdered ?? 0, line.unitPrice ?? 0, line.discountPercent ?? 0, currency), pricesIncludeTax: includesTax, taxGroupId: "own", currency },
  );
}

/**
 * What a delivered unit cost: its order line's price after its discount and its share of the order's
 * own, without tax. A line with no price, or in another currency, says nothing of it in the
 * business's, so the item's typed cost stands in.
 */
export function deliveredCost(db: LocalDb, order: Order, line: OrderItem, item: Pick<Item, "costPrice">) {
  const { currency } = readGeneralSettings(settingsRow(db));
  if ((order.currency ?? currency) !== currency || !line.unitPrice || !line.quantityOrdered) return { unitCost: item.costPrice ?? null, costBasis: null };
  const answer = answerForAll(db);
  const gross = orderLines(db, order.publicId).reduce((sum, one) => sum + lineFigures(one, currency, answer).gross, 0);
  const afterDiscount = gross > 0 ? Math.max(0, 1 - (order.discountAmount ?? 0) / gross) : 1;
  return { unitCost: (lineFigures(line, currency, answer).net * afterDiscount) / line.quantityOrdered, costBasis: "net" as const };
}

/**
 * Keeps the price a supplier delivered an item at, after its discount, on their link, for the next
 * order to them. A link made for it is the preferred one only where the item already names them.
 */
export function rememberSupplierPrice(db: LocalDb, order: Order, line: OrderItem, item: Pick<Item, "publicId" | "primarySupplierId">) {
  const { currency } = readGeneralSettings(settingsRow(db));
  const costPrice = roundMoney((line.unitPrice ?? 0) * (1 - (line.discountPercent ?? 0) / 100), currency);
  if (costPrice <= 0 || (order.currency ?? currency) !== currency) return;
  const link = supplierLink(db, order.supplierId, item.publicId);
  const now = Date.now();
  if (link) {
    if (link.costPrice !== costPrice) db.update(inventoryItemSuppliers).set({ costPrice, version: NEXT_VERSION, updatedAt: now }).where(eq(inventoryItemSuppliers.id, link.id)).run();
  } else if (db.select().from(inventorySuppliers).where(and(eq(inventorySuppliers.publicId, order.supplierId), isNull(inventorySuppliers.deletedAt))).get()) {
    db.insert(inventoryItemSuppliers).values({
      publicId: allocatePublicId(db, "inventoryItemSuppliers"), inventoryItemId: item.publicId, supplierId: order.supplierId, costPrice,
      isPrimary: item.primarySupplierId === order.supplierId, ...createStamp(now),
    }).run();
  }
}

/**
 * Lets what already came in cost what its order says now, and the supplier's own price follow a line
 * whose price is not the one in `was`.
 */
export function recostDeliveries(db: LocalDb, orderId: string, was: readonly OrderItem[] = []) {
  const order = db.select().from(purchaseOrders).where(eq(purchaseOrders.publicId, orderId)).get()!;
  const lines = orderLines(db, orderId);
  const movements = db.select().from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.referenceType, "purchase_order"), eq(inventoryStockMovements.referenceId, orderId))).orderBy(asEntered).all();
  // The receipts say which line each delivery was of, in the same order: two lines may be of one item.
  const receipts = db.select({ lineId: purchaseOrderReceiptItems.purchaseOrderItemId, itemId: purchaseOrderReceiptItems.inventoryItemId, quantity: purchaseOrderReceiptItems.quantityReceived }).from(purchaseOrderReceiptItems)
    .where(inArray(purchaseOrderReceiptItems.receiptId, db.select({ id: purchaseOrderReceipts.publicId }).from(purchaseOrderReceipts).where(eq(purchaseOrderReceipts.purchaseOrderId, orderId))))
    .orderBy(asEntered).all();
  for (const { lineId, itemId, quantity } of receipts) {
    const at = movements.findIndex((movement) => movement.inventoryItemId === itemId && movement.quantity === quantity);
    const [movement] = at < 0 ? [] : movements.splice(at, 1);
    const line = lines.find((one) => one.publicId === lineId);
    const item = db.select().from(inventoryItems).where(eq(inventoryItems.publicId, itemId)).get();
    if (!movement || !line || !item) continue;
    const cost = deliveredCost(db, order, line, item);
    // The typed cost of the day it came in stays, unless the order now gives a price.
    if (cost.costBasis || movement.costBasis) {
      db.update(inventoryStockMovements).set({ ...keptCost(db, item, cost), version: NEXT_VERSION, updatedAt: Date.now() }).where(eq(inventoryStockMovements.id, movement.id)).run();
    }
    const before = was.find((one) => one.publicId === lineId);
    if (before && (before.unitPrice !== line.unitPrice || before.discountPercent !== line.discountPercent)) rememberSupplierPrice(db, order, line, item);
  }
}

/** The first answer to whether costs include tax goes for the deliveries received before it too, and so does taking it back. */
export function followFirstAnswer(db: LocalDb, before: boolean | null) {
  if ((before === null) === (readProcurementSettings(settingsRow(db)).costsIncludeTax === null)) return;
  const orders = db.selectDistinct({ id: inventoryStockMovements.referenceId }).from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.referenceType, "purchase_order"), eq(inventoryStockMovements.costBasis, "net"))).all();
  for (const { id } of orders) recostDeliveries(db, id!);
}
