// Customer sales on the business file (ADR-0002): a sale with its lines, what
// each line takes out of stock (./customerSaleStock.ts) and its payments
// (../local/payments.ts). Saving, editing and deleting a sale move stock and
// the customer's running totals in the same write transaction as the sale and
// its History entry, whose snapshots carry the lines and stock impacts so an
// undo can restore both (../local/reverse.ts).
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { customerDisplayName, customerOtherName } from "../../../src/shared/customer-name";
import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";

import { isRecordSale, keepsFigures, orderLineDiscounts, sentOr } from "../../../src/shared/sale-lines";
import { saleTotal } from "../../../src/shared/sale-returns";
import { lineAmount, type LineTax } from "../../../src/shared/tax-engine";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import { applyCustomerDelta } from "../local/customer-totals";
import { assertNothingBack, assertSoldBeforeReturns, liveReturns, returnLines } from "../local/sale-returns";
import {
  applyCustomerSaleStockImpacts,
  assertCustomerSaleStockAvailability,
  deleteCustomerSaleStockImpacts,
  loadCustomerSaleStockImpacts,
  persistCustomerSaleStockImpacts,
  persistOtherGoods,
  resolveCustomerSaleStockImpacts,
} from "./customerSaleStock";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { bringPaidTo, lastMethod, movePayments, paidSale, paidSums, paidTarget, paymentViews, recordPayment, removePayment, snapshotPayments, type PaidRecord } from "../local/payments";

import { customers, invoices, saleReturnItems, saleReturns, customerSaleItems, customerSaleItemStockImpacts, customerSales, productsServices, repairOrderItems, repairOrders, type Customer, type CustomerSale as Sale, type CustomerSaleItem as SaleItem, type CustomerSaleItemStockImpact, type SaleReturn, type SaleReturnItem, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { resolveCustomerPrices } from "./priceLists";
import { readSettings, taxLine } from "../local/business-settings";
import { cleanLots, cleanSerials, mergeTrackingDetails, type TrackingDetail } from "../local/stock";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { PAYMENT_STATUSES, type PaymentMethod, type PaymentStatus, type SaleSourceType } from "../../../src/shared/vocabularies";
import { assertOwnLines, assertVersion, findByPublicId, findForUpsert, findLive, lineIdsOnce, requireRecord, softDelete, updateVersioned, recordNotFound, asEntered, type HistoryCtx } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";

type Product = typeof productsServices.$inferSelect;

const money = (v: unknown, currency: string | null | undefined, fallback = 0) => {
  const n = Number(v);
  return roundMoney(Number.isFinite(n) ? n : fallback, currency);
};
const saleQty = (v: unknown) => {
  const n = Number(v);
  return !Number.isFinite(n) || n <= 0 ? 1 : roundQuantity(n);
};

/** The record that made a sale by itself: its entity type and publicId. */
export interface SaleSource { type: SaleSourceType; id: string }

type SaleLine = Omit<typeof customerSaleItems.$inferInsert, "publicId" | "createdAt" | "customerSaleId" | "version" | "updatedAt" | "deletedAt">;

/** A new sale's header, as every path that makes one gives it. */
type NewSale = {
  publicId: string;
  customer: Customer | null;
  saleDate: string;
  amount: number;
  /** Its source's currency; null takes the business currency. */
  currency: string | null;
  /** How it was paid, or is expected to be. */
  paymentMethod: PaymentMethod;
  /** What is paid of it as it is made, on the sale's date. */
  paid: number;
  /** The status of a sale that comes to nothing; any other's follows what is paid. */
  paymentStatus: PaymentStatus;
  notes?: string | null;
  source?: SaleSource;
};

/**
 * The one customer-sale insert, inside the caller's transaction: the sale row
 * (its source's currency or the business's), its payment, its lines
 * (`writeLines`), the customer's purchases and visits, and its History
 * entry. createSale (the window, a quote) and recordSale (a repair order,
 * rental or listing) both run it.
 */
async function insertSale(ctx: HistoryCtx, sale: NewSale, writeLines: (salePublicId: string) => Promise<void>) {
  const { db } = ctx;
  const saleCurrency = sale.currency ?? (await readSettings(db)).currency;
  const record = paidSale({ publicId: sale.publicId, amount: sale.amount, returnedAmount: 0, refundedAmount: 0, currency: saleCurrency });
  bringPaidTo(db, record, sale.paid, { paidOn: sale.saleDate, paymentMethod: sale.paymentMethod });
  const [row] = await db
    .insert(customerSales)
    .values({
      publicId: sale.publicId,
      customerId: sale.customer?.publicId,
      saleDate: sale.saleDate,
      amount: sale.amount,
      currency: saleCurrency,
      paymentMethod: sale.paymentMethod,
      ...paidSums(db, record, sale.paymentStatus),
      notes: sale.notes,
      sourceType: sale.source?.type ?? null,
      sourceId: sale.source?.id ?? null,
      ...createStamp(Date.now()),
    })
    .returning();
  await writeLines(sale.publicId);
  applyCustomerDelta(db, sale.customer, sale.amount, 1, sale.saleDate, saleCurrency);
  await logEntityActivity(ctx, { action: "create", entityType: "customer_sale", before: null, after: await snapshot(db, row!) });
}

/**
 * Records the customer sale another record makes (an invoiced repair order, a
 * returned rental, a sold listing), paid in full, with the record's
 * already-taxed lines, through the one insert (insertSale). Takes no stock:
 * the record took its own. The sale keeps its source, not a note about it:
 * the window words that. Returns the sale's public id.
 */
export async function recordSale(ctx: HistoryCtx, sale: {
  customerId: string; saleDate: string; amount: number; currency: string | null; paymentMethod: PaymentMethod;
  source: SaleSource; lines: SaleLine[];
}) {
  const { db } = ctx;
  if (sale.lines.some((line) => (line.unitPrice ?? 0) < 0)) throw new HttpError(400, "Unit price cannot be negative");
  const publicId = allocatePublicId(db, "customerSales");
  const now = Date.now();
  await insertSale(
    ctx,
    {
      publicId, customer: await findLive(db, customers, sale.customerId), saleDate: sale.saleDate, amount: sale.amount,
      currency: sale.currency, paymentMethod: sale.paymentMethod, paid: sale.amount, paymentStatus: "paid", source: sale.source,
    },
    async (salePublicId) => {
      for (const line of sale.lines) {
        await db.insert(customerSaleItems).values({ ...line, publicId: allocatePublicId(db, "customerSaleItems"), ...createStamp(now), customerSaleId: salePublicId });
      }
    },
  );
  return publicId;
}

interface PreparedItem {
  requestedItemId?: string;
  /** What the line sells, as it is kept on it. */
  sells: Pick<SaleItem, "productServiceId" | "templateId" | "name" | "unitLabel" | "categoryCode" | "categoryLabel">;
  /** The catalog item whose stock the line takes; none for a line of a sale another record made, which took its own. */
  takes: Product | null;
  quantity: number;
  unitPrice: number;
  /** Whether that price has its tax in it. */
  pricesIncludeTax: boolean;
  discountAmount: number;
  lineTotal: number;
  taxGroupId: string | null;
  netAmount: number;
  taxAmount: number;
  taxes: LineTax[];
  notes?: string | null;
  /** The serials or lots the line chose for the tracked item it takes. */
  detail?: TrackingDetail;
}

/**
 * Checks the lines and runs the tax engine on each: its group is the line's
 * own, else the customer's, else the catalog item's, else the business default.
 * Its price includes tax or not as the price oracle says for the customer's
 * list (or, for a catalog price, the business default), at the time of saving;
 * a price agreed before says so itself (a recurring sale's `pricesIncludeTax`).
 * `own` are the lines another record gave its sale (loadRecordLines): they keep
 * their figures until the edit changes what those come from, and take no stock.
 * A field left out stays as it is stored on them.
 */
export async function prepareSaleItems(
  db: Db,
  rawItems: any[],
  customer: Customer | null,
  currency?: string | null,
  own: readonly SaleItem[] = [],
): Promise<{ items: PreparedItem[]; total: number; currency: string }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "At least one product/service item is required");
  }
  const settings = await readSettings(db);
  const saleCurrency = currency ?? settings.currency;
  const ownLine = ({ id }: { id?: string | null }) => (id ? own.find((line) => line.publicId === normalizePublicId(id)) : undefined);
  const { prices } = await resolveCustomerPrices(db, customer?.publicId, rawItems.map((raw) => ({ ...raw, quantity: raw.quantity ?? ownLine(raw)?.quantity })));
  const items: PreparedItem[] = [];
  const sent = lineIdsOnce(rawItems.map((raw) => raw.id));
  for (const [index, raw] of rawItems.entries()) {
    const line = ownLine(raw);
    const stored = line && (line.productServiceId ?? null) === (raw.catalogItemId ? normalizePublicId(raw.catalogItemId) : null) ? line : undefined;
    if (stored && keepsFigures({ ...stored, catalogItemId: stored.productServiceId }, raw)) {
      const { quantity, unitPrice, discountAmount, lineTotal, taxGroupId, netAmount, taxAmount, taxes } = stored;
      items.push({
        requestedItemId: raw.id, sells: stored, takes: null, notes: toOptionalString(raw.notes),
        quantity: quantity ?? 0, unitPrice: unitPrice ?? 0, pricesIncludeTax: prices[index].pricesIncludeTax, discountAmount: discountAmount ?? 0, lineTotal: lineTotal ?? 0, taxGroupId, netAmount, taxAmount, taxes: taxes ?? [],
      });
      continue;
    }
    if (!stored && !raw.catalogItemId) throw new HttpError(400, "Select a catalog item");
    const catalog = raw.catalogItemId ? await findLive(db, productsServices, String(raw.catalogItemId)) : null;
    if (!stored && !catalog) throw new HttpError(404, "Catalog item {{item}} is not available", { item: String(raw.catalogItemId) });
    if (!stored && catalog?.isActive === false) throw new HttpError(409, 'Catalog item "{{item}}" is inactive', { item: catalog.customName });
    const quantity = saleQty(raw.quantity ?? stored?.quantity);
    const unitPrice = money(raw.unitPrice ?? stored?.unitPrice ?? prices[index].unitPrice, saleCurrency, 0);
    // Said only of a price that is sent: one looked up now is as the list has it.
    const pricesIncludeTax: boolean = (raw.unitPrice == null ? undefined : raw.pricesIncludeTax) ?? prices[index].pricesIncludeTax;
    const discountAmount = money(sentOr(raw.discountAmount, stored?.discountAmount) ?? 0, saleCurrency);
    if (discountAmount < 0) throw new HttpError(400, "Line {{line}} needs a discount of zero or more", { line: index + 1 });
    // The arguments' own check sees only what was sent; a figure left out is known here.
    if (discountAmount > roundMoney(quantity * unitPrice, saleCurrency)) throw new HttpError(400, "Discount cannot exceed line total");
    const amount = lineAmount(quantity, unitPrice, discountAmount, saleCurrency);
    const taxed = taxLine(settings.tax, {
      amount,
      pricesIncludeTax,
      currency: saleCurrency,
      groups: [sentOr(raw.taxGroupId, stored?.taxGroupId), customer?.taxGroupId, catalog?.taxGroupId],
    });
    items.push({
      requestedItemId: raw.id,
      sells: stored ?? {
        productServiceId: catalog!.publicId,
        templateId: catalog!.templateId,
        name: catalog!.customName,
        unitLabel: catalog!.unitLabel ?? DEFAULT_UNIT,
        categoryCode: catalog!.categoryCode,
        categoryLabel: catalog!.categoryLabel,
      },
      takes: stored ? null : catalog,
      quantity,
      unitPrice,
      pricesIncludeTax,
      discountAmount,
      lineTotal: taxed.gross,
      taxGroupId: taxed.taxGroupId,
      netAmount: taxed.netAmount,
      taxAmount: taxed.taxAmount,
      taxes: taxed.taxes,
      notes: toOptionalString(raw.notes),
      detail: raw.serials?.length || raw.lots?.length ? { serials: cleanSerials(raw.serials), lots: cleanLots(raw.lots) } : undefined,
    });
  }
  const total = money(items.reduce((sum, item) => sum + item.lineTotal, 0), saleCurrency);
  // What another record sold for nothing (a free rental) may stay at zero, or go back to it.
  const kept = own.filter((line) => sent.includes(line.publicId));
  if (total <= 0 && !(kept.length > 0 && kept.every((line) => !line.lineTotal))) throw new HttpError(400, "Sale total must be greater than zero");
  return { items, total, currency: saleCurrency };
}

/** Writes the lines; a line id already stored (a line the edit kept) is reused, since public ids are unique. */
async function createSaleItems(db: Db, salePublicId: string, items: PreparedItem[]) {
  const now = Date.now();
  const created: Array<SaleItem & { prepared: PreparedItem }> = [];
  await assertOwnLines(db, customerSaleItems, customerSaleItems.customerSaleId, salePublicId, items.map((item) => item.requestedItemId));
  for (const item of items) {
    const publicId = item.requestedItemId
      ? normalizePublicId(item.requestedItemId)
      : allocatePublicId(db, "customerSaleItems");
    const values = {
      customerSaleId: salePublicId,
      productServiceId: item.sells.productServiceId,
      templateId: item.sells.templateId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      lineTotal: item.lineTotal,
      taxGroupId: item.taxGroupId,
      netAmount: item.netAmount,
      taxAmount: item.taxAmount,
      taxes: item.taxes,
      notes: item.notes,
      name: item.sells.name,
      unitLabel: item.sells.unitLabel,
      categoryCode: item.sells.categoryCode,
      categoryLabel: item.sells.categoryLabel,
    };
    const prior = await findByPublicId(db, customerSaleItems, publicId);
    const [row] = prior
      ? await db
          .update(customerSaleItems)
          .set({ ...values, deletedAt: null, version: NEXT_VERSION, updatedAt: now })
          .where(eq(customerSaleItems.id, prior.id))
          .returning()
      : await db
          .insert(customerSaleItems)
          .values({ publicId, ...values, ...createStamp(now) })
          .returning();
    created.push({ ...row, prepared: item });
  }
  return created;
}

/** What a sale line took over unchanged from its repair order's line. */
const ORDER_LINE_FIGURES = ["productServiceId", "quantity", "unitPrice", "discountAmount", "lineTotal", "netAmount", "taxGroupId"] as const;

/**
 * The lines with the discount each was sold at. kleaf 1.0 kept a repair order's own discount only in the totals of
 * its sale's lines: a line that still has the order line's figures gets its share of it here, from the order, which
 * no longer changes once invoiced. `salePublicId` when the lines are of one sale.
 */
async function withOrderDiscounts(db: Db, lines: SaleItem[], salePublicId?: string): Promise<SaleItem[]> {
  const rows = await db.select({ order: repairOrders, item: repairOrderItems }).from(repairOrderItems)
    .innerJoin(repairOrders, eq(repairOrders.publicId, repairOrderItems.repairOrderId))
    .where(and(
      gt(repairOrders.discountAmount, 0),
      salePublicId ? eq(repairOrders.customerSaleId, salePublicId) : isNotNull(repairOrders.customerSaleId),
      isNull(repairOrderItems.deletedAt),
    )).orderBy(sql`${repairOrderItems}.rowid`);
  const bySale = new Map<string, typeof rows>();
  for (const row of rows) {
    const saleId = row.order.customerSaleId!;
    const same = bySale.get(saleId);
    if (same) same.push(row);
    else bySale.set(saleId, [row]);
  }
  return lines.map((line) => {
    const sold = bySale.get(line.customerSaleId);
    const at = sold ? sold.findIndex(({ item }) => ORDER_LINE_FIGURES.every((field) => item[field] === line[field])) : -1;
    if (!sold || at < 0) return line;
    const { discountAmount, currency } = sold[0]!.order;
    return { ...line, discountAmount: orderLineDiscounts(sold.map(({ item }) => item), discountAmount, currency)[at]! };
  });
}

/** A sale's live lines, in the order they were entered. */
export async function loadSaleLines(db: Db, salePublicId: string) {
  const lines = await db.select().from(customerSaleItems)
    .where(and(eq(customerSaleItems.customerSaleId, salePublicId), isNull(customerSaleItems.deletedAt))).orderBy(asEntered);
  return withOrderDiscounts(db, lines, salePublicId);
}

type SaleFields = {
  customerId?: string;
  saleDate: string;
  amount: number;
  paymentMethod: PaymentMethod;
  /** What is paid of it by now. */
  paid: number;
  paymentStatus: PaymentStatus;
  notes?: string | null;
  items: PreparedItem[];
};

const equalHeader = (existing: Sale, a: SaleFields) =>
  (existing.customerId ?? undefined) === a.customerId &&
  (existing.saleDate ?? "") === a.saleDate &&
  (existing.amount ?? 0) === a.amount &&
  existing.paymentMethod === a.paymentMethod &&
  (existing.paidAmount ?? 0) === a.paid &&
  (existing.notes ?? null) === (a.notes ?? null);

function equalLines(existingItems: SaleItem[], a: SaleFields) {
  if (existingItems.length !== a.items.length) return false;
  const byPublicId = new Map(existingItems.map((i) => [i.publicId, i]));
  return a.items.every((item) => {
    const ex = item.requestedItemId ? byPublicId.get(normalizePublicId(item.requestedItemId)) : undefined;
    return (
      ex !== undefined &&
      ex.productServiceId === item.sells.productServiceId &&
      (ex.quantity ?? 0) === item.quantity &&
      (ex.unitPrice ?? 0) === item.unitPrice &&
      (ex.discountAmount ?? 0) === item.discountAmount &&
      ex.lineTotal === item.lineTotal &&
      (ex.taxGroupId ?? null) === item.taxGroupId &&
      (ex.notes ?? null) === (item.notes ?? null)
    );
  });
}

/** A detail's units in a comparable form: its serials, or its lots with their quantities. */
const pickKey = (detail: TrackingDetail) =>
  JSON.stringify([[...(detail.serials ?? [])].sort(), (detail.lots ?? []).map((l) => `${l.lotNumber}:${l.quantity}`).sort()]);

const lineIdOf = (item: PreparedItem) => (item.requestedItemId ? normalizePublicId(item.requestedItemId) : undefined);

/** Whether a line that chose serials or lots already holds exactly those; one that chose none leaves what it holds. */
function samePick(item: PreparedItem, impacts: CustomerSaleItemStockImpact[]) {
  if (!item.detail) return true;
  const held = mergeTrackingDetails(impacts.filter((i) => i.customerSaleItemId === lineIdOf(item)).map((i) => i.trackingDetail));
  return pickKey(held) === pickKey(mergeTrackingDetails([item.detail]));
}

/** Whether every line that chose serials or lots already holds exactly those. */
async function samePicks(db: Db, salePublicId: string, items: PreparedItem[]) {
  if (!items.some((item) => item.detail)) return true;
  const impacts = await loadCustomerSaleStockImpacts(db, salePublicId);
  return items.every((item) => samePick(item, impacts));
}

/**
 * The stored lines an edit leaves selling the same goods. They keep the stock they took, or took
 * none of: what their product takes today (a stock item linked since, another recipe) is for new sales.
 */
async function linesOfSameGoods(db: Db, salePublicId: string, lines: SaleItem[], items: PreparedItem[]) {
  const impacts = await loadCustomerSaleStockImpacts(db, salePublicId);
  const byId = new Map(lines.map((line) => [line.publicId, line]));
  return new Set(
    items.flatMap((item) => {
      const line = byId.get(lineIdOf(item) ?? "");
      return line && line.productServiceId === item.sells.productServiceId && (line.quantity ?? 0) === item.quantity && samePick(item, impacts) ? [line.publicId] : [];
    }),
  );
}

// What a History snapshot carries besides the sale row, so an undo can restore
// the lines and the stock without the rows still being as they were.
const snapshotItem = (i: SaleItem) => ({
  publicId: i.publicId,
  productServiceId: i.productServiceId,
  templateId: i.templateId,
  quantity: i.quantity,
  unitPrice: i.unitPrice,
  discountAmount: i.discountAmount,
  lineTotal: i.lineTotal,
  taxGroupId: i.taxGroupId,
  netAmount: i.netAmount,
  taxAmount: i.taxAmount,
  taxes: i.taxes,
  notes: i.notes,
  name: i.name,
  unitLabel: i.unitLabel,
  categoryCode: i.categoryCode,
  categoryLabel: i.categoryLabel,
  otherGoods: i.otherGoods,
});
const snapshotImpact = (i: CustomerSaleItemStockImpact) => ({
  publicId: i.publicId,
  customerSaleItemId: i.customerSaleItemId,
  inventoryItemId: i.inventoryItemId,
  quantityConsumed: i.quantityConsumed,
  impactSource: i.impactSource,
  sourceProductServiceId: i.sourceProductServiceId,
  trackingDetail: i.trackingDetail,
  notes: i.notes,
});
const snapshot = async (db: Db, sale: Sale) => ({
  ...sale,
  payments: snapshotPayments(db, paidSale(sale)),
  items: (await loadSaleLines(db, sale.publicId)).map(snapshotItem),
  stockImpacts: (await loadCustomerSaleStockImpacts(db, sale.publicId)).map(snapshotImpact),
});

/** Resolves, checks and applies the stock the lines take, and records each impact, and on each line what goods in it took none. */
async function takeStock(db: Db, salePublicId: string, lines: Array<SaleItem & { prepared: PreparedItem }>, saleDate: string) {
  const inputs = lines.flatMap(({ publicId, quantity, notes, prepared }) =>
    prepared.takes ? [{ customerSaleItemId: publicId, quantity: quantity ?? 0, product: prepared.takes, notes: notes ?? undefined, detail: prepared.detail }] : []);
  const impacts = await resolveCustomerSaleStockImpacts(db, inputs);
  await assertCustomerSaleStockAvailability(db, impacts);
  await persistOtherGoods(db, inputs, impacts);
  if (impacts.length === 0) return;
  await applyCustomerSaleStockImpacts(db, { salePublicId, impacts, today: saleDate });
  await persistCustomerSaleStockImpacts(db, { customerSaleId: salePublicId, impacts });
}

/** Gives back the stock the sale's current impacts took and retires them. */
async function returnStock(db: Db, salePublicId: string, except: ReadonlySet<string> = new Set()) {
  const impacts = (await loadCustomerSaleStockImpacts(db, salePublicId)).filter((impact) => !except.has(impact.customerSaleItemId));
  if (impacts.length === 0) return;
  await applyCustomerSaleStockImpacts(db, { salePublicId, impacts, reverse: true });
  await deleteCustomerSaleStockImpacts(db, impacts);
}

async function retireSaleItems(db: Db, items: SaleItem[]) {
  const now = Date.now();
  for (const item of items) {
    await db
      .update(customerSaleItems)
      .set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now })
      .where(eq(customerSaleItems.id, item.id));
  }
}

/** The lines another record gave its sale: they took no stock with it, as one the person added since may have. */
async function loadRecordLines(tx: Db, salePublicId: string) {
  const took = new Set((await loadCustomerSaleStockImpacts(tx, salePublicId)).map((impact) => impact.customerSaleItemId));
  return (await loadSaleLines(tx, salePublicId)).filter((line) => !took.has(line.publicId));
}

async function readSaleFields(tx: Db, args: Record<string, any>, currency?: string | null, current?: Sale) {
  const customerPid = args.customerId ? String(args.customerId) : null;
  // Keeping the same customer on an edit still works if they were later deleted; assigning a new customer requires a live one.
  const customer = customerPid
    ? (current?.customerId && normalizePublicId(customerPid) === current.customerId
        ? await findByPublicId(tx, customers, customerPid)
        : await findLive(tx, customers, customerPid))
    : null;
  if (customerPid && !customer) throw recordNotFound("customer", customerPid);
  // A sale with goods back keeps the figures those were worked out from, whatever today's taxes are.
  const own = !current ? [] : liveReturns(tx, current.publicId).length > 0 ? await loadSaleLines(tx, current.publicId) : isRecordSale(current) ? await loadRecordLines(tx, current.publicId) : [];
  const prepared = await prepareSaleItems(tx, Array.isArray(args.items) ? args.items : [], customer, currency, own);
  // With nothing said of it a new sale is paid, and an edit leaves its payments as they are.
  const paid = paidTarget(current || args.paymentStatus || args.paidAmount != null ? args : { paymentStatus: "paid" }, saleTotal({ amount: prepared.total, returnedAmount: current?.returnedAmount ?? 0 }, prepared.currency), prepared.currency, current);
  const fields: SaleFields = {
    customerId: customer?.publicId,
    saleDate: String(args.date),
    amount: prepared.total,
    paymentMethod: args.paymentMethod,
    paid: paid ?? current?.paidAmount ?? 0,
    paymentStatus: isEnumValue(PAYMENT_STATUSES, args.paymentStatus) ? args.paymentStatus : (current?.paymentStatus ?? "paid"),
    notes: toOptionalString(args.notes),
    items: prepared.items,
  };
  return { customer, fields };
}

/**
 * Saves a new sale of catalog items inside the caller's write transaction
 * (quotes.convertToSale runs it in its own, with the quote as its source and
 * the quote's currency; recurringSales.generateSale with its kept lines and currency), and answers its id.
 */
export async function createSale(tx: Db, session: LocalSession, args: Record<string, any>, from?: { source?: SaleSource; currency: string | null }) {
  const { customer, fields } = await readSaleFields(tx, args, from?.currency);
  const publicId = args.id
    ? normalizePublicId(String(args.id))
    : allocatePublicId(tx, "customerSales");

  // The same sale id sent again with a fresh client mutation id: the same sale is fine, a different one is refused.
  const existing = await findByPublicId(tx, customerSales, publicId);
  if (existing) {
    if (!equalHeader(existing, fields) || !equalLines(await loadSaleLines(tx, publicId), fields) || !(await samePicks(tx, publicId, fields.items))) {
      throw new HttpError(409, "Sale ID already exists with different details");
    }
    return publicId;
  }

  await insertSale(
    { db: tx, session, args },
    {
      publicId, customer, saleDate: fields.saleDate, amount: fields.amount, currency: from?.currency ?? null,
      paymentMethod: fields.paymentMethod, paid: fields.paid, paymentStatus: fields.paymentStatus,
      notes: fields.notes, source: from?.source,
    },
    async (salePublicId) => takeStock(tx, salePublicId, await createSaleItems(tx, salePublicId, fields.items), fields.saleDate),
  );
  return publicId;
}

async function updateSale(tx: Db, session: LocalSession, args: Record<string, any>, current: Sale, expectedVersion?: number) {
  assertVersion(current, expectedVersion);
  const { customer, fields } = await readSaleFields(tx, args, current.currency, current);
  const currentItems = await loadSaleLines(tx, current.publicId);
  // What was sold is as it was: nothing goes in or out of stock again for a note or a payment.
  const sameItems = equalLines(currentItems, fields) && (await samePicks(tx, current.publicId, fields.items));
  if (!sameItems) assertNothingBack(tx, current.publicId);
  assertSoldBeforeReturns(tx, { ...current, saleDate: fields.saleDate });
  const sameLines = sameItems && (current.customerId ?? undefined) === fields.customerId;
  if (sameLines && equalHeader(current, fields)) return current.publicId;
  const before = await snapshot(tx, current);

  // Customer totals: move the sale between customers, or change its amount.
  const saleCurrency = current.currency ?? (await readSettings(tx)).currency;
  const oldCustomer = current.customerId ? await findByPublicId(tx, customers, current.customerId) : null;
  if (oldCustomer && oldCustomer.publicId !== customer?.publicId) {
    applyCustomerDelta(tx, oldCustomer, -saleTotal(current, saleCurrency), -1, undefined, saleCurrency);
  } else if (oldCustomer) {
    applyCustomerDelta(tx, oldCustomer, fields.amount - (current.amount ?? 0), 0, fields.saleDate, saleCurrency);
  }
  if (customer && oldCustomer?.publicId !== customer.publicId) {
    applyCustomerDelta(tx, customer, saleTotal({ ...current, amount: fields.amount }, saleCurrency), 1, fields.saleDate, saleCurrency);
  }

  const record = paidSale({ ...current, amount: fields.amount });
  // A method sent with more money is how that money came, not a correction of what was paid before.
  const corrects = fields.paymentMethod !== current.paymentMethod && fields.paid <= (current.paidAmount ?? 0);
  movePayments(tx, record, { from: current.saleDate, to: fields.saleDate, method: corrects ? fields.paymentMethod : undefined });
  if (fields.paid !== current.paidAmount) bringPaidTo(tx, record, fields.paid, { paidOn: session.today, paymentMethod: fields.paymentMethod });

  // Stock: give back what the changed and removed lines took, then take what the changed and new ones need.
  const kept = await linesOfSameGoods(tx, current.publicId, currentItems, fields.items);
  await returnStock(tx, current.publicId, kept);
  const updated = await updateVersioned(tx, customerSales, current, expectedVersion, {
    customerId: fields.customerId ?? null,
    saleDate: fields.saleDate,
    amount: fields.amount,
    paymentMethod: lastMethod(tx, record, fields.paymentMethod),
    ...paidSums(tx, record, fields.paymentStatus),
    notes: fields.notes ?? null,
  });
  if (!sameLines) {
    await retireSaleItems(tx, currentItems);
    const saved = await createSaleItems(tx, current.publicId, fields.items);
    await takeStock(tx, current.publicId, saved.filter((line) => !kept.has(line.publicId)), fields.saleDate);
  }
  await logEntityActivity(
    { db: tx, session, args },
    { action: "update", entityType: "customer_sale", before, after: await snapshot(tx, updated) },
  );
  return current.publicId;
}

/** Each sale's live returns as reads give them, by the sale's id: one sale's, or every sale's. */
function returnViews(db: Db, saleId?: string) {
  const returns = db.select().from(saleReturns).where(and(saleId ? eq(saleReturns.customerSaleId, saleId) : undefined, isNull(saleReturns.deletedAt))).orderBy(saleReturns.returnDate, asEntered).all();
  const lines = saleId ? returnLines(db, returns) : db.select().from(saleReturnItems).where(isNull(saleReturnItems.deletedAt)).orderBy(asEntered).all();
  const credits = new Map(
    db.select({ id: invoices.publicId, number: invoices.documentNumber, returnId: invoices.sourceId }).from(invoices)
      .where(and(eq(invoices.sourceType, "sale_return"), isNull(invoices.deletedAt), isNull(invoices.cancelledAt))).all()
      .map((row) => [row.returnId, { id: row.id, number: row.number }]),
  );
  const linesByReturn = new Map<string, SaleReturnItem[]>();
  for (const line of lines) linesByReturn.set(line.saleReturnId, [...(linesByReturn.get(line.saleReturnId) ?? []), line]);
  const bySale = new Map<string, ReturnType<typeof viewOf>[]>();
  const viewOf = (row: SaleReturn) => ({
      id: row.publicId,
      date: row.returnDate,
      amount: row.amount,
      netAmount: row.netAmount,
      taxAmount: row.taxAmount,
      refundAmount: row.refundAmount,
      refundMethod: row.refundMethod,
      notes: row.notes,
      creditNote: credits.get(row.publicId) ?? null,
      items: (linesByReturn.get(row.publicId) ?? []).map((line) => ({
        saleItemId: line.customerSaleItemId,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
        netAmount: line.netAmount,
        taxAmount: line.taxAmount,
        damaged: line.damaged,
        ...mergeTrackingDetails(line.stock.map((stock) => stock.trackingDetail)),
      })),
  });
  for (const row of returns) bySale.set(row.customerSaleId, [...(bySale.get(row.customerSaleId) ?? []), viewOf(row)]);
  return bySale;
}

/** The live sales as the window and agents read them, newest first: all, a customer's, or the one with `id`. */
async function saleViews(db: Db, { customerId, id }: { customerId?: string | null; id?: string } = {}) {
  const [sales, allItems, allCustomers, allImpacts] = await Promise.all([
    db.select().from(customerSales).where(id ? eq(customerSales.publicId, id) : undefined),
    db.select().from(customerSaleItems).where(id ? eq(customerSaleItems.customerSaleId, id) : undefined).orderBy(asEntered),
    db.select().from(customers),
    db.select().from(customerSaleItemStockImpacts).where(id ? eq(customerSaleItemStockImpacts.customerSaleId, id) : undefined),
  ]);
  const customersByPublicId = new Map(allCustomers.map((c) => [c.publicId, c]));
  const paymentsBySale = paymentViews(db, "customer_sale", id);
  const returnsBySale = returnViews(db, id);
  // The serials or lots each line took, for the sale dialog to show and keep on an edit.
  const picksByLine = new Map<string, TrackingDetail[]>();
  for (const impact of allImpacts) {
    if (impact.deletedAt != null || !impact.trackingDetail) continue;
    picksByLine.set(impact.customerSaleItemId, [...(picksByLine.get(impact.customerSaleItemId) ?? []), impact.trackingDetail]);
  }
  const itemsBySale = new Map<string, SaleItem[]>();
  for (const item of await withOrderDiscounts(db, allItems, id)) {
    if (item.deletedAt != null) continue;
    itemsBySale.set(item.customerSaleId, [...(itemsBySale.get(item.customerSaleId) ?? []), item]);
  }
  return sales
    .filter((s) => s.deletedAt == null && (!customerId || s.customerId === customerId))
    .sort((l, r) => {
      const ld = l.saleDate ?? "";
      const rd = r.saleDate ?? "";
      return ld !== rd ? rd.localeCompare(ld) : r.createdAt - l.createdAt || r.publicId.localeCompare(l.publicId);
    })
    .map((sale) => {
      const customer = sale.customerId ? customersByPublicId.get(sale.customerId) : undefined;
      const lines = itemsBySale.get(sale.publicId) ?? [];
      return {
        id: sale.publicId,
        version: sale.version,
        customerId: sale.customerId ?? null,
        customerName: customer ? customerDisplayName(customer) : "",
        customerOtherName: customer ? customerOtherName(customer) : "",
        // Of a customer deleted since too, who is still who bought it: their invoice starts from it.
        customerType: customer?.customerType ?? null,
        date: sale.saleDate ?? "",
        amount: sale.amount ?? 0,
        // The currency the sale was made in: its amounts are never shown in another.
        currency: sale.currency,
        // A document's totals are the sums of its rounded lines.
        netAmount: roundMoney(lines.reduce((sum, i) => sum + i.netAmount, 0), sale.currency),
        taxAmount: roundMoney(lines.reduce((sum, i) => sum + i.taxAmount, 0), sale.currency),
        paymentMethod: sale.paymentMethod,
        paymentStatus: sale.paymentStatus,
        paidAmount: sale.paidAmount ?? 0,
        payments: paymentsBySale.get(sale.publicId) ?? [],
        // `amount` is what was sold. What came back of it, and what was paid back for that:
        returnedAmount: sale.returnedAmount,
        refundedAmount: sale.refundedAmount,
        returns: returnsBySale.get(sale.publicId) ?? [],
        notes: sale.notes ?? undefined,
        sourceType: sale.sourceType ?? undefined,
        sourceId: sale.sourceId ?? undefined,
        items: lines
          .map((i) => ({
            id: i.publicId,
            catalogItemId: i.productServiceId ?? "",
            templateId: i.templateId,
            quantity: i.quantity ?? 0,
            unitPrice: i.unitPrice ?? 0,
            discountAmount: i.discountAmount ?? 0,
            lineTotal: i.lineTotal,
            taxGroupId: i.taxGroupId ?? null,
            netAmount: i.netAmount,
            taxAmount: i.taxAmount,
            taxes: i.taxes ?? [],
            notes: i.notes ?? null,
            name: i.name ?? null,
            unitLabel: i.unitLabel ?? null,
            categoryCode: i.categoryCode ?? null,
            categoryLabel: i.categoryLabel ?? null,
            ...mergeTrackingDetails(picksByLine.get(i.publicId) ?? []),
          })),
      };
    });
}

/** One sale as every read gives it; null once deleted. */
export const saleView = async (db: Db, id: string) => (await saleViews(db, { id }))[0] ?? null;

export const listCustomerSales = defineHandler("customerSales.listCustomerSales", async ({ db, args }) =>
  saleViews(db, { customerId: args.customerId ? normalizePublicId(args.customerId) : null }));

const upsertCustomerSale = defineHandler("customerSales.upsertCustomerSale", async ({ pool, session, args }) =>
  runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findForUpsert(tx, customerSales, args.id, expectedVersion) : null;
      const id = existing ? await updateSale(tx, session, args, existing, expectedVersion) : await createSale(tx, session, args);
      return { result: (await saleViews(tx, { id }))[0]! };
    },
  ));

/** Runs `change` on the payments of the sale a call names, and writes what is then paid on the sale. */
const changePayments = <Args extends { id: string }>({ pool, session, args }: LocalRpcCtx<Args>, change: (ctx: HistoryCtx, record: PaidRecord, args: Args) => Promise<string | void>) =>
  runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const sale = await requireRecord(tx, customerSales, args.id, "customer_sale", expectedVersion);
      const record = paidSale(sale);
      const paymentId = await change({ db: tx, session, args }, record, args);
      await updateVersioned(tx, customerSales, sale, expectedVersion, {
        ...paidSums(tx, record, sale.paymentStatus), paymentMethod: lastMethod(tx, record, sale.paymentMethod),
      });
      return { result: { ...(await saleViews(tx, { id: sale.publicId }))[0]!, ...(paymentId ? { paymentId } : {}) } };
    },
  );

const recordSalePayment = defineHandler("customerSales.recordPayment", async (call) => changePayments(call, recordPayment));

const deleteSalePayment = defineHandler("customerSales.deletePayment", async (call) =>
  changePayments(call, (ctx, record, { paymentId }) => removePayment(ctx, record, paymentId)));

const deleteCustomerSale = defineHandler("customerSales.deleteCustomerSale", async ({ pool, session, args }) => {
  return runMutation<{ success: boolean; id?: string }>({ pool, args },
    async ({ tx, expectedVersion }) => {
      const sale = await findByPublicId(tx, customerSales, args.id);
      if (!sale) throw recordNotFound("customer_sale");
      if (sale.deletedAt != null) return { result: { success: true, id: sale.publicId } };

      // History keeps the sale with its lines and the stock they took, for undo.
      const before = await snapshot(tx, sale);
      // First, so that a sale with goods back is refused as that.
      await softDelete({ db: tx, session, args }, customerSales, { id: sale.publicId, expectedVersion, entityType: "customer_sale", before });
      const customer = sale.customerId ? await findByPublicId(tx, customers, sale.customerId) : null;
      const saleCurrency = sale.currency ?? (await readSettings(tx)).currency;
      applyCustomerDelta(tx, customer, -(sale.amount ?? 0), -1, undefined, saleCurrency);
      await returnStock(tx, sale.publicId);
      await retireSaleItems(tx, await loadSaleLines(tx, sale.publicId));
      return { result: { success: true } };
    },
  );
});

export const customerSaleHandlers = {
  "customerSales.listCustomerSales": listCustomerSales,
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.recordPayment": recordSalePayment,
  "customerSales.deletePayment": deleteSalePayment,
  "customerSales.deleteCustomerSale": deleteCustomerSale,
} satisfies RpcTable<RpcHandler>;
