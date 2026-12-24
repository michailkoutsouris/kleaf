// What a customer brought back of a sale: its returns (RET-) with their lines (RTI-), the stock
// they put back, and the sums the sale keeps of them (`returned_amount`, `refunded_amount`).
// Returns are written only here. The sale stays as it was sold: while something of it is back its
// lines cannot change and it cannot be deleted (assertNothingBack, activity.ts deleteBlockers).
//
// Everything runs at once, without waiting, so that recording or removing a return and undoing
// either in History are the same step (`followReturn`).
import { and, eq, inArray, isNull } from "drizzle-orm";

import { HttpError } from "../lib/rpc-error";
import { QUANTITY, roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { stockComingBack } from "../../../src/shared/sale-returns";
import type { StockMovementType } from "../../../src/shared/vocabularies";
import { normalizePublicId } from "../lib/publicIds";
import { applyCustomerDelta } from "./customer-totals";
import type { LocalDb } from "./database";
import { asEntered } from "./entity-store";
import { NEXT_VERSION } from "./mutations";
import { settleSale } from "./payments";
import {
  customers, customerSaleItems, customerSaleItemStockImpacts, customerSales, inventoryItems, inventoryStockMovements, repairOrderItems, repairOrders, saleReturnItems, saleReturns,
  type CustomerSale, type CustomerSaleItem, type ReturnedStock, type SaleReturn, type SaleReturnItem,
} from "./schema";
import { applyTrackedDecrease, applyTrackedIncrease, cleanLots, cleanSerials, itemTrackingMode, mergeTrackingDetails, moveStock, type TrackingDetail } from "./stock";

type InventoryItem = typeof inventoryItems.$inferSelect;

/** A sale's live returns, by date and then as they were entered. */
export const liveReturns = (db: LocalDb, salePublicId: string): SaleReturn[] =>
  db.select().from(saleReturns).where(and(eq(saleReturns.customerSaleId, salePublicId), isNull(saleReturns.deletedAt))).orderBy(saleReturns.returnDate, asEntered).all();

/** The live lines of `returns`, as they were entered. */
export const returnLines = (db: LocalDb, returns: readonly Pick<SaleReturn, "publicId">[]): SaleReturnItem[] =>
  returns.length === 0 ? [] : db.select().from(saleReturnItems).where(and(inArray(saleReturnItems.saleReturnId, returns.map((one) => one.publicId)), isNull(saleReturnItems.deletedAt))).orderBy(asEntered).all();

/** What a returned line says of the goods it brought back. */
type BroughtBack = Pick<SaleReturnItem, "customerSaleItemId" | "quantity" | "stock">;

/** Refuses changing what a sale sold while goods of it are back. */
export function assertNothingBack(db: LocalDb, salePublicId: string) {
  if (liveReturns(db, salePublicId).length > 0) throw new HttpError(409, "Goods of this sale came back, so its items cannot change. Delete the return first");
}

/**
 * What each line of a sale took out of stock, one entry per stock item: by its own stock impacts,
 * or, on a repair order's sale, the part the order's line took. A part whose item was deleted since
 * took nothing that could come back; `deletedItems` counts it too, for what the sale cost.
 */
export function takenByLines(db: LocalDb, sale: CustomerSale, lines: readonly CustomerSaleItem[], { deletedItems = false } = {}): Map<string, ReturnedStock[]> {
  const taken = new Map<string, ReturnedStock[]>();
  const impacts = db.select().from(customerSaleItemStockImpacts)
    .where(and(eq(customerSaleItemStockImpacts.customerSaleId, sale.publicId), isNull(customerSaleItemStockImpacts.deletedAt))).orderBy(asEntered).all();
  for (const { customerSaleItemId, inventoryItemId, quantityConsumed, trackingDetail } of impacts) {
    const items = taken.get(customerSaleItemId) ?? [];
    const same = items.find((one) => one.inventoryItemId === inventoryItemId);
    const more = { inventoryItemId, quantity: roundQuantity((same?.quantity ?? 0) + quantityConsumed), trackingDetail: mergeTrackingDetails([same?.trackingDetail, trackingDetail]) };
    taken.set(customerSaleItemId, same ? items.map((one) => (one === same ? more : one)) : [...items, more]);
  }
  for (const [line, part] of partsOfRepair(db, sale, lines, deletedItems)) if (!taken.has(line.publicId)) taken.set(line.publicId, [part]);
  return taken;
}

/**
 * The parts a repair order's sale lines came from: the stock item, how many the order took of it for
 * that line, and the serials or lots it took of the item, which its lines share.
 */
function partsOfRepair(db: LocalDb, sale: CustomerSale, lines: readonly CustomerSaleItem[], deletedItems: boolean): Array<[CustomerSaleItem, ReturnedStock]> {
  if (sale.sourceType !== "repair_order") return [];
  const order = db.select().from(repairOrders).where(and(eq(repairOrders.customerSaleId, sale.publicId), isNull(repairOrders.deletedAt))).get();
  if (!order) return [];
  const left = db.select().from(repairOrderItems).where(and(eq(repairOrderItems.repairOrderId, order.publicId), isNull(repairOrderItems.deletedAt))).orderBy(asEntered).all();
  // A line that sells something else by now is no longer the order's. A sale of 1.0.4 keeps no order line
  // ids: its line is the first one left with the same figures, else, once those were corrected, the same name.
  const same: Array<(line: CustomerSaleItem, item: (typeof left)[number]) => boolean> = [
    (line, item) => line.sourceLineId === item.publicId,
    (line, item) => !line.sourceLineId && item.description === line.name && item.quantity === line.quantity && item.lineTotal === line.lineTotal,
    (line, item) => !line.sourceLineId && item.description === line.name,
  ];
  const orderLine = new Map<string, (typeof left)[number]>();
  for (const test of same) {
    for (const line of lines) {
      const at = orderLine.has(line.publicId) ? -1 : left.findIndex((item) => item.productServiceId === line.productServiceId && test(line, item));
      if (at >= 0) orderLine.set(line.publicId, left.splice(at, 1)[0]!);
    }
  }
  const movements = db.select().from(inventoryStockMovements).where(and(
    eq(inventoryStockMovements.referenceType, "repair_order"), eq(inventoryStockMovements.referenceId, order.publicId),
    eq(inventoryStockMovements.movementType, "out"), deletedItems ? undefined : isNull(inventoryStockMovements.deletedAt),
  )).all();
  const givenOut = new Map<string, number>();
  return lines.flatMap((line) => {
    const part = orderLine.get(line.publicId);
    // A part of an item whose stock is not counted took nothing.
    if (!part?.inventoryItemId || !part.consumedFromStock) return [];
    const took = movements.filter((movement) => movement.inventoryItemId === part.inventoryItemId);
    const before = givenOut.get(part.inventoryItemId) ?? 0;
    // An order's line can be raised after its parts were taken: only what left stock can come back to it.
    const quantity = roundQuantity(Math.min(part.quantity, took.reduce((total, movement) => total + Math.abs(movement.quantity), 0) - before));
    if (quantity <= 0) return [];
    givenOut.set(part.inventoryItemId, before + quantity);
    return [[line, { inventoryItemId: part.inventoryItemId, quantity, trackingDetail: mergeTrackingDetails(took.map((movement) => movement.trackingDetail)), repairOrderId: order.publicId }]];
  });
}

/** The serials or lots of `taken` that `earlier` returns brought back. A repair order's lines share the units it took of one item. */
const unitsBack = (taken: ReturnedStock, lineId: string, earlier: readonly BroughtBack[]) =>
  mergeTrackingDetails(
    earlier.filter((one) => taken.repairOrderId || one.customerSaleItemId === lineId)
      .flatMap((one) => one.stock.filter((stock) => stock.inventoryItemId === taken.inventoryItemId).map((stock) => stock.trackingDetail)),
  );

/** The serials or lots of `taken` that are not back yet. */
export function unitsLeft(taken: ReturnedStock, lineId: string, earlier: readonly BroughtBack[]): Required<TrackingDetail> {
  const back = unitsBack(taken, lineId, earlier);
  return {
    serials: (taken.trackingDetail?.serials ?? []).filter((serial) => !back.serials?.includes(serial)),
    lots: (taken.trackingDetail?.lots ?? [])
      .map((lot) => ({ ...lot, quantity: roundQuantity(lot.quantity - (back.lots?.find((one) => one.lotNumber === lot.lotNumber)?.quantity ?? 0)) }))
      .filter((lot) => lot.quantity > 0),
  };
}

const lotsTotal = (lots: ReadonlyArray<{ quantity: number }>) => roundQuantity(lots.reduce((total, lot) => total + lot.quantity, 0));

/** The units a call names for a returned line: of the line, or, in `items`, of each of its stock items, which two that share a number need. */
export interface NamedUnits {
  serials: string[];
  lots: Array<{ lotNumber: string; quantity: number }>;
  items: Array<{ itemId: string; serials: string[]; lots: Array<{ lotNumber: string; quantity: number }> }>;
}

/** A tracked stock item of a returned line: how many of it come back, and out of which units (`known` false: sold before the item was tracked). */
type TrackedStock = { item: InventoryItem; quantity: number; known: boolean; left: Required<TrackingDetail> };

/** Which units of a tracked item came back: the ones named of it, or, with no choice to make, the ones left. */
function pickUnits({ item, quantity, known, left }: TrackedStock, named: Required<TrackingDetail>): TrackingDetail {
  if (itemTrackingMode(item) === "serial") {
    // The register takes the ones it is given.
    if (!known) return { serials: named.serials };
    if (named.serials.length === 0 && left.serials.length === quantity) return { serials: left.serials };
    if (named.serials.length === quantity) return { serials: named.serials };
    throw new HttpError(400, 'Name the {{count}} serial numbers of "{{item}}" that came back, out of {{units}}', { count: quantity, item: item.name, units: left.serials.join(", ") });
  }
  if (!known) return { lots: named.lots };
  if (named.lots.length === 0 && lotsTotal(left.lots) === quantity) return { lots: left.lots };
  if (named.lots.length === 0 && left.lots.length === 1) return { lots: [{ ...left.lots[0]!, quantity }] };
  const lots = named.lots.flatMap((lot) => left.lots.filter((one) => one.lotNumber === lot.lotNumber && one.quantity >= lot.quantity).map((one) => ({ ...one, quantity: lot.quantity })));
  if (lots.length === named.lots.length && lotsTotal(lots) === quantity) return { lots };
  throw new HttpError(400, 'Say how much of the {{quantity}} of "{{item}}" came back from each lot, out of {{units}}', { quantity, item: item.name, units: left.lots.map((lot) => `${lot.lotNumber} (${lot.quantity})`).join(", ") });
}

/** How many of a stock item a line's `earlier` returns brought back. */
export const returnedStock = (inventoryItemId: string, lineId: string, earlier: readonly BroughtBack[]) =>
  roundQuantity(earlier.filter((one) => one.customerSaleItemId === lineId).flatMap((one) => one.stock).reduce((total, one) => (one.inventoryItemId === inventoryItemId ? total + one.quantity : total), 0));

/** Whether it is known which serials or lots of the item left with the line. */
export const knowsUnits = (item: InventoryItem, { trackingDetail }: ReturnedStock) =>
  Boolean(itemTrackingMode(item) === "serial" ? trackingDetail?.serials?.length : trackingDetail?.lots?.length);

/** The stock that comes back with `quantity` more of a sale line, worked out from what it took and never from the recipe of today. */
export function stockOfReturn(
  db: LocalDb,
  line: CustomerSaleItem,
  taken: readonly ReturnedStock[],
  /** Every line of the sale's returns so far. */
  earlier: readonly BroughtBack[],
  quantity: number,
  named: NamedUnits,
): ReturnedStock[] {
  const back = roundQuantity(earlier.reduce((total, one) => (one.customerSaleItemId === line.publicId ? total + one.quantity : total), 0) + quantity);
  const coming = taken.flatMap((took) => {
    const comes = stockComingBack({ quantity: took.quantity, returned: returnedStock(took.inventoryItemId, line.publicId, earlier), part: Boolean(took.repairOrderId) }, line.quantity ?? 1, back);
    if (comes <= 0) return [];
    const item = stockItem(db, took.inventoryItemId);
    return [{ took, item, quantity: comes, known: knowsUnits(item, took), left: unitsLeft(took, line.publicId, earlier) }];
  });
  const tracked = coming.filter(({ item }) => itemTrackingMode(item));
  // A unit is of the item that has it left; one no item knows is of the item whose units are not known.
  const isOf = (one: (typeof coming)[number], has: (left: Required<TrackingDetail>) => boolean) => (one.known ? has(one.left) : !tracked.some((other) => other.known && has(other.left)));
  const stock = coming.map((one): ReturnedStock => {
    const own = named.items.find(({ itemId }) => normalizePublicId(itemId) === one.item.publicId);
    const mine = {
      serials: cleanSerials(own ? own.serials : named.serials.filter((serial) => isOf(one, (left) => left.serials.includes(serial)))),
      lots: cleanLots(own ? own.lots : named.lots.filter((lot) => isOf(one, (left) => left.lots.some((other) => other.lotNumber === lot.lotNumber.trim())))),
    };
    return {
      inventoryItemId: one.item.publicId, quantity: one.quantity,
      trackingDetail: itemTrackingMode(one.item) ? pickUnits(one, mine) : null,
      ...(one.took.repairOrderId ? { repairOrderId: one.took.repairOrderId } : {}),
    };
  });
  const came = (test: (detail: TrackingDetail) => boolean) => stock.filter(({ trackingDetail }) => trackingDetail && test(trackingDetail)).length;
  const twice = named.serials.find((one) => came(({ serials }) => serials?.includes(one) ?? false) > 1);
  if (twice) throw new HttpError(400, "Serial {{serial}} is of two items of this line: say which came back in items", { serial: twice });
  const serial = [...named.serials, ...named.items.flatMap((one) => one.serials)].find((one) => !stock.some(({ trackingDetail }) => trackingDetail?.serials?.includes(one)));
  if (serial) throw new HttpError(400, "Serial {{serial}} did not leave with this line", { serial });
  const lot = [...named.lots, ...named.items.flatMap((one) => one.lots)].find((one) => !stock.some(({ trackingDetail }) => trackingDetail?.lots?.some(({ lotNumber }) => lotNumber === one.lotNumber.trim())));
  if (lot) throw new HttpError(400, "Lot {{lot}} did not leave with this line", { lot: lot.lotNumber });
  return stock;
}

const liveItem = (db: LocalDb, publicId: string) =>
  db.select().from(inventoryItems).where(and(eq(inventoryItems.publicId, publicId), isNull(inventoryItems.deletedAt))).get();

function stockItem(db: LocalDb, publicId: string): InventoryItem {
  const item = liveItem(db, publicId);
  if (!item) throw new HttpError(409, "A required inventory item is missing: {{item}}", { item: publicId });
  return item;
}

/**
 * Moves the stock of a return's lines: back in, or, when the return goes away, out with the sale
 * again. Damaged goods come back and are taken out at once as damaged, so stock history says so.
 */
function moveReturnedStock(db: LocalDb, sale: CustomerSale, lines: readonly SaleReturnItem[], away: boolean) {
  for (const { publicId, stock, damaged } of lines) {
    const moved = stock.map((one): ReturnedStock => {
      const { inventoryItemId, quantity, trackingDetail, repairOrderId } = one;
      const item = stockItem(db, inventoryItemId);
      const from = { referenceType: repairOrderId ? ("repair_order" as const) : ("customer_sale" as const), referenceId: repairOrderId ?? sale.publicId };
      const detail = itemTrackingMode(item) ? (trackingDetail ?? {}) : undefined;
      const movementIds = [...(one.movementIds ?? [])];
      const move = (movementType: StockMovementType, delta: number) =>
        movementIds.push(moveStock(db, stockItem(db, inventoryItemId), { movementType, delta, unitCost: item.costPrice ?? null, ...from, trackingDetail: detail ?? null, evenIfShort: damaged }).movement.publicId);
      const unitsIn = () => detail && applyTrackedIncrease(db, { item, quantity, detail, sourceType: from.referenceType, sourceId: from.referenceId, comingBack: true });
      const unitsOut = (consumeStatus: "sold" | "consumed" | "removed") =>
        detail && applyTrackedDecrease(db, { item, quantity, detail, autoPick: false, consumeStatus, refType: from.referenceType, refId: from.referenceId, today: sale.saleDate ?? undefined });
      if (!away) {
        unitsIn();
        move("return", quantity);
        if (damaged) {
          unitsOut("removed");
          move("damaged", -quantity);
        }
      } else {
        if (damaged) {
          unitsIn();
          move("adjustment", quantity);
        }
        unitsOut(repairOrderId ? "consumed" : "sold");
        // As a sale's, also for a repair part: the order's own `out` movements say what it took (partsOfRepair).
        move("sale", -quantity);
      }
      return { ...one, movementIds };
    });
    // They say which units these were, and so what they had cost.
    if (moved.length > 0) db.update(saleReturnItems).set({ stock: moved }).where(eq(saleReturnItems.publicId, publicId)).run();
  }
}

/**
 * What a return just written, or just deleted (`away`), does to everything else: the stock, the
 * customer's purchases, and the sums on its sale. Recording or removing one and undoing either run it.
 */
export function followReturn(db: LocalDb, row: SaleReturn, lines: readonly SaleReturnItem[], away: boolean) {
  const sale = db.select().from(customerSales).where(and(eq(customerSales.publicId, row.customerSaleId), isNull(customerSales.deletedAt))).get();
  if (!sale) throw new HttpError(409, "The record this undo needs is missing");
  if (!away) {
    assertStillSold(db, sale);
    assertSoldBeforeReturns(db, sale);
  }
  moveReturnedStock(db, sale, lines, away);
  const customer = sale.customerId ? db.select().from(customers).where(eq(customers.publicId, sale.customerId)).get() : null;
  applyCustomerDelta(db, customer, away ? row.amount : -row.amount, 0, undefined, sale.currency);
  const back = liveReturns(db, sale.publicId);
  const sum = (of: (one: SaleReturn) => number) => roundMoney(back.reduce((total, one) => total + of(one), 0), sale.currency);
  db.update(customerSales)
    .set({ returnedAmount: sum((one) => one.amount), refundedAmount: sum((one) => one.refundAmount), version: NEXT_VERSION, updatedAt: Date.now() })
    .where(eq(customerSales.id, sale.id)).run();
  settleSale(db, sale.publicId);
}

/** Refuses a sale dated after goods of it came back. */
export function assertSoldBeforeReturns(db: LocalDb, sale: Pick<CustomerSale, "publicId" | "saleDate">) {
  const [first] = liveReturns(db, sale.publicId);
  if (first && sale.saleDate && sale.saleDate > first.returnDate) throw new HttpError(409, "Goods of this sale came back on {{date}}, so it cannot be dated later", { date: first.returnDate });
}

/**
 * Refuses returns that no longer fit their sale: more back than a line sold, or more of a lot, or a serial twice (another
 * return brought it back after this one was removed), or a line that is gone or took other goods (the sale changed after that).
 */
function assertStillSold(db: LocalDb, sale: CustomerSale) {
  const sold = db.select().from(customerSaleItems).where(and(eq(customerSaleItems.customerSaleId, sale.publicId), isNull(customerSaleItems.deletedAt))).all();
  const back = returnLines(db, liveReturns(db, sale.publicId));
  const taken = takenByLines(db, sale, sold);
  /** Whether what is back of a line is what so much of it took, as far as the rounding of each return goes; an item deleted since is out of it. */
  const sameGoods = (line: CustomerSaleItem, mine: readonly SaleReturnItem[], quantity: number) => {
    const took = taken.get(line.publicId) ?? [];
    return [...took, ...mine.flatMap((one) => one.stock)].every(({ inventoryItemId }) => {
      const of = took.find((one) => one.inventoryItemId === inventoryItemId);
      const due = of ? stockComingBack({ quantity: of.quantity, returned: 0, part: Boolean(of.repairOrderId) }, line.quantity ?? 1, quantity) : 0;
      return roundQuantity(Math.abs(returnedStock(inventoryItemId, line.publicId, mine) - due)) <= roundQuantity(QUANTITY.min * mine.length) || !liveItem(db, inventoryItemId);
    });
  };
  const tooMany = (took: ReturnedStock, id: string) => {
    const { serials = [], lots = [] } = unitsBack(took, id, back);
    return new Set(serials).size < serials.length || (took.trackingDetail?.lots && lots.some((lot) => lot.quantity > (took.trackingDetail!.lots!.find((one) => one.lotNumber === lot.lotNumber)?.quantity ?? 0)));
  };
  for (const id of new Set(back.map((one) => one.customerSaleItemId))) {
    const line = sold.find((one) => one.publicId === id);
    const mine = back.filter((one) => one.customerSaleItemId === id);
    const total = (of: (one: SaleReturnItem) => number) => mine.reduce((sum, one) => sum + of(one), 0);
    const quantity = roundQuantity(total((one) => one.quantity));
    if (!line || quantity > (line.quantity ?? 0) || roundMoney(total((one) => one.lineTotal), sale.currency) > line.lineTotal || taken.get(id)?.some((took) => tooMany(took, id)) || !sameGoods(line, mine, quantity)) {
      throw new HttpError(409, "The sale changed since. Record the return again");
    }
  }
}
