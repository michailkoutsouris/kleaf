// Returns: goods a customer brings back from a sale, whole or in part. Recording one writes the
// return with its share of each line's figures; what follows from it (stock, the customer's totals,
// what is owed and paid back) is ../local/sale-returns.ts's. The credit note for it, where the sale
// has an invoice, is a document of its own (invoices.createCreditNote with `returnId`).
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { refundFor, returnedFigures, type LineFigures } from "../../../src/shared/sale-returns";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { HttpError } from "../lib/rpc-error";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { findLive, lineIdsOnce, recordNotFound, requireRecord, softDelete } from "../local/entity-store";
import { runMutation } from "../local/mutations";
import { followReturn, knowsUnits, liveReturns, returnedStock, returnLines, stockOfReturn, takenByLines, unitsLeft } from "../local/sale-returns";
import { createStamp, customerSales, inventoryItems, saleReturnItems, saleReturns, type CustomerSale, type CustomerSaleItem, type SaleReturnItem } from "../local/schema";
import { cleanSerials, itemTrackingMode } from "../local/stock";
import { loadSaleLines, saleView } from "./customerSales";
import { creditableDocument } from "./invoices";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";

const soldFigures = (line: CustomerSaleItem): LineFigures => ({
  quantity: line.quantity ?? 0, netAmount: line.netAmount, taxAmount: line.taxAmount, lineTotal: line.lineTotal, taxes: line.taxes ?? [],
});

/** A sold vehicle is the buyer's, with its papers: it comes back as a purchase, not as a return. */
function assertTakesReturns(sale: CustomerSale) {
  if (sale.sourceType === "vehicle_sales_listing") throw new HttpError(409, "A vehicle's sale cannot be returned here");
}

const quantityBack = (lineId: string, earlier: readonly SaleReturnItem[]) =>
  roundQuantity(earlier.reduce((total, one) => (one.customerSaleItemId === lineId ? total + one.quantity : total), 0));

/** What can still come back of a sale: each line with what it sold for, what is back already, and the stock it took. */
const getReturnOptions = defineHandler("customerSales.getReturnOptions", async ({ db, args }) => {
  const sale = await findLive(db, customerSales, args.id);
  if (!sale) throw recordNotFound("customer_sale", args.id);
  assertTakesReturns(sale);
  const lines = await loadSaleLines(db, sale.publicId);
  const earlier = returnLines(db, liveReturns(db, sale.publicId));
  const taken = takenByLines(db, sale, lines);
  const document = await creditableDocument(db, sale);
  return {
    /** The invoice or receipt a credit note for a return would credit; null without one. */
    document: document ? { id: document.publicId, number: document.documentNumber, kind: document.documentKind } : null,
    lines: await Promise.all(lines.map(async (line) => ({
      id: line.publicId,
      name: line.name,
      unitLabel: line.unitLabel,
      ...soldFigures(line),
      returned: earlier.filter((one) => one.customerSaleItemId === line.publicId)
        .map(({ quantity, netAmount, taxAmount, lineTotal, taxes }) => ({ quantity, netAmount, taxAmount, lineTotal, taxes })),
      stock: await Promise.all((taken.get(line.publicId) ?? []).map(async (took) => {
        const item = await findLive(db, inventoryItems, took.inventoryItemId);
        return {
          itemId: took.inventoryItemId,
          name: item?.name ?? "",
          // What the line took and what is back of it, for stockComingBack.
          quantity: took.quantity,
          returned: returnedStock(took.inventoryItemId, line.publicId, earlier),
          part: Boolean(took.repairOrderId),
          trackingMode: item ? itemTrackingMode(item) : null,
          /** False: sold before the item was tracked, so its serials or lots are typed. */
          known: item != null && knowsUnits(item, took),
          ...unitsLeft(took, line.publicId, earlier),
        };
      })),
    }))),
  };
});

const recordReturn = defineHandler("customerSales.recordReturn", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const sale = await requireRecord(tx, customerSales, args.id, "customer_sale", expectedVersion);
    assertTakesReturns(sale);
    if (sale.saleDate && args.date < sale.saleDate) throw new HttpError(400, "Goods cannot come back before the day they were sold ({{date}})", { date: sale.saleDate });
    const lines = await loadSaleLines(tx, sale.publicId);
    const earlier = returnLines(tx, liveReturns(tx, sale.publicId));
    const taken = takenByLines(tx, sale, lines);
    lineIdsOnce(args.lines.map((one) => one.id));
    // What the lines before it brought back in this same return: a repair order's lines share its parts' units.
    const soFar: Array<Pick<SaleReturnItem, "customerSaleItemId" | "quantity" | "stock">> = [...earlier];
    const back = args.lines.map((one) => {
      const line = lines.find((candidate) => candidate.publicId === normalizePublicId(one.id));
      if (!line) throw new HttpError(404, "Line {{line}} is not on this sale", { line: one.id });
      const quantity = roundQuantity(one.quantity);
      const left = roundQuantity((line.quantity ?? 0) - quantityBack(line.publicId, earlier));
      if (quantity > left) throw new HttpError(409, 'Of "{{item}}", at most {{quantity}} can still come back', { quantity: left, item: line.name ?? line.publicId });
      const stock = stockOfReturn(tx, line, taken.get(line.publicId) ?? [], soFar, quantity, {
        serials: cleanSerials(one.serials), lots: one.lots ?? [], items: (one.items ?? []).map(({ itemId, serials, lots }) => ({ itemId, serials: serials ?? [], lots: lots ?? [] })),
      });
      soFar.push({ customerSaleItemId: line.publicId, quantity, stock });
      return {
        customerSaleItemId: line.publicId,
        ...returnedFigures(soldFigures(line), earlier.filter((before) => before.customerSaleItemId === line.publicId), quantity, sale.currency),
        damaged: one.damaged === true,
        stock,
      };
    });
    const sum = (of: (line: LineFigures) => number) => roundMoney(back.reduce((total, line) => total + of(line), 0), sale.currency);
    const amount = sum((line) => line.lineTotal);
    const refundAmount = refundFor(sale, amount, sale.currency);
    const stamp = createStamp(Date.now());
    const row = tx.insert(saleReturns).values({
      publicId: allocatePublicId(tx, "saleReturns"),
      customerSaleId: sale.publicId,
      returnDate: args.date,
      amount,
      netAmount: sum((line) => line.netAmount),
      taxAmount: sum((line) => line.taxAmount),
      refundAmount,
      refundMethod: refundAmount > 0 ? (args.refundMethod ?? sale.paymentMethod) : null,
      notes: toOptionalString(args.notes),
      ...stamp,
    }).returning().get();
    const items = back.map((line) =>
      tx.insert(saleReturnItems).values({ publicId: allocatePublicId(tx, "saleReturnItems"), saleReturnId: row.publicId, ...line, ...stamp }).returning().get());
    followReturn(tx, row, items, false);
    await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "sale_return", before: null, after: row });
    return { result: { ...(await returnedSale(tx, sale.publicId)), returnId: row.publicId } };
  }));

const deleteReturn = defineHandler("customerSales.deleteReturn", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const sale = await requireRecord(tx, customerSales, args.id, "customer_sale", expectedVersion);
    const row = liveReturns(tx, sale.publicId).find((one) => one.publicId === normalizePublicId(args.returnId));
    if (!row) throw recordNotFound("sale_return", args.returnId);
    const items = returnLines(tx, [row]);
    await softDelete({ db: tx, session, args }, saleReturns, { id: row.publicId, expectedVersion: undefined, entityType: "sale_return" });
    followReturn(tx, row, items, true);
    return { result: await returnedSale(tx, sale.publicId) };
  }));

const returnedSale = async (db: Db, id: string) => (await saleView(db, id))!;

export const saleReturnHandlers = {
  "customerSales.getReturnOptions": getReturnOptions,
  "customerSales.recordReturn": recordReturn,
  "customerSales.deleteReturn": deleteReturn,
} satisfies RpcTable<RpcHandler>;
