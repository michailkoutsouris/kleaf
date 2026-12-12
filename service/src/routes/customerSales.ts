// Customer sales on the business file (ADR-0002): a sale with its lines, what
// each line takes out of stock (./customerSaleStock.ts) and its payment
// (paid, partial or unpaid). Saving, editing and deleting a sale move stock and
// the customer's running totals in the same write transaction as the sale and
// its History entry, whose snapshots carry the lines and stock impacts so an
// undo can restore both (../local/reverse.ts).
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { customerDisplayName, customerOtherName } from "../../../src/shared/customer-name";
import { and, eq, sql } from "drizzle-orm";

import { deriveCustomerSegment } from "../../../src/shared/customer-segments";
import { type LineTax } from "../../../src/shared/tax-engine";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import {
  applyCustomerSaleStockImpacts,
  assertCustomerSaleStockAvailability,
  deleteCustomerSaleStockImpacts,
  loadCustomerSaleStockImpacts,
  persistCustomerSaleStockImpacts,
  resolveCustomerSaleStockImpacts,
} from "./customerSaleStock";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";

import { customers, customerSaleItems, customerSaleItemStockImpacts, customerSales, productsServices, type Customer, type CustomerSale as Sale, type CustomerSaleItem as SaleItem, type CustomerSaleItemStockImpact, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { resolveCustomerPrices } from "./priceLists";
import { readSettings, taxLine } from "../local/business-settings";
import { cleanLots, cleanSerials, mergeTrackingDetails, type TrackingDetail } from "../local/stock";
import { defineHandler, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { paidAmountFor } from "../../../src/shared/balances";
import { DEFAULT_SALE_PAYMENT_STATUS, PAYMENT_STATUSES, type PaymentMethod, type PaymentStatus, type SaleSourceType } from "../../../src/shared/vocabularies";
import { findByPublicId, findForUpsert, findLive, softDelete, updateVersioned } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";

type Product = typeof productsServices.$inferSelect;

const money = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return roundMoney(Number.isFinite(n) ? n : fallback);
};
const saleQty = (v: unknown) => {
  const n = Number(v);
  return !Number.isFinite(n) || n <= 0 ? 1 : roundQuantity(n);
};

/**
 * Adds a sale's amount and visit to the customer's running totals (negative to
 * take them off); a sale that is added or edited also sets the last purchase
 * date. The sale handlers and the History undo of a sale both run this, so a
 * save and its undo change the same fields.
 */
export function applyCustomerDelta(db: Db, customer: Customer | null | undefined, amountDelta: number, visitDelta: number, saleDate?: string | null) {
  if (!customer) return;
  const totalPurchases = Math.max(0, Number(customer.totalPurchases ?? 0) + amountDelta);
  const totalVisits = Math.max(0, Number(customer.totalVisits ?? 0) + visitDelta);
  db
    .update(customers)
    .set({
      totalPurchases,
      totalVisits,
      averagePurchaseValue: totalVisits > 0 ? totalPurchases / totalVisits : 0,
      lastPurchaseDate: visitDelta >= 0 && saleDate ? saleDate : customer.lastPurchaseDate,
      customerSegment: deriveCustomerSegment(totalPurchases, totalVisits),
      version: NEXT_VERSION, updatedAt: Date.now(),
    })
    .where(eq(customers.id, customer.id))
    .run();
}

/** The record that made a sale by itself: its entity type and publicId. */
export interface SaleSource { type: SaleSourceType; id: string }

type SaleLine = Omit<typeof customerSaleItems.$inferInsert, "publicId" | "createdAt" | "customerSaleId" | "version" | "updatedAt" | "deletedAt">;

/**
 * Records the customer sale another record makes (an invoiced repair order, a
 * returned rental, a sold listing): the sale and its already-taxed lines, in
 * the caller's transaction. It counts in the customer's purchases and visits
 * as a sale saved here does, so deleting it later takes off what was added.
 * Takes no stock: the record took its own. The
 * sale keeps its source, not a note about it: the window words that. Returns
 * the sale's public id.
 */
export async function recordSale(db: Db, sale: {
  customerId: string; saleDate: string; amount: number; currency: string | null; paymentMethod: PaymentMethod;
  source: SaleSource; lines: SaleLine[];
}) {
  const now = Date.now();
  const salePublicId = allocatePublicId(db, "customerSales");
  await db.insert(customerSales).values({
    publicId: salePublicId, ...createStamp(now),
    customerId: sale.customerId, saleDate: sale.saleDate, amount: sale.amount,
    currency: sale.currency ?? (await readSettings(db)).currency,
    paymentMethod: sale.paymentMethod, sourceType: sale.source.type, sourceId: sale.source.id,
  });
  for (const line of sale.lines) {
    await db.insert(customerSaleItems).values({
      ...line, publicId: allocatePublicId(db, "customerSaleItems"), ...createStamp(now), customerSaleId: salePublicId,
    });
  }
  applyCustomerDelta(db, await findLive(db, customers, sale.customerId), sale.amount, 1, sale.saleDate);
  return salePublicId;
}

interface PreparedItem {
  requestedItemId?: string;
  requestedStockImpactId?: string;
  requestedStockMovementId?: string;
  requestedStockReversalMovementId?: string;
  catalog: Product;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  lineTotal: number;
  taxGroupId: string | null;
  netAmount: number;
  taxAmount: number;
  taxes: LineTax[];
  notes?: string;
  /** The serials or lots the line chose for the tracked item it takes. */
  detail?: TrackingDetail;
}

/**
 * Checks the lines and runs the tax engine on each: its group is the line's
 * own, else the customer's, else the catalog item's, else the business default.
 * Its price includes tax or not as the price oracle says for the customer's
 * list (or, for a catalog price, the business default), at the time of saving.
 */
async function prepareSaleItems(
  db: Db,
  rawItems: any[],
  customer: Customer | null,
): Promise<{ items: PreparedItem[]; total: number }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "At least one product/service item is required");
  }
  const taxSettings = (await readSettings(db)).tax;
  const { prices } = await resolveCustomerPrices(db, customer?.publicId, rawItems);
  const items: PreparedItem[] = [];
  for (const [index, raw] of rawItems.entries()) {
    const catalog = await findLive(db, productsServices, String(raw.catalogItemId));
    if (!catalog) throw new HttpError(404, "Catalog item {{item}} is not available", { item: String(raw.catalogItemId) });
    if (catalog.isActive === false) throw new HttpError(409, 'Catalog item "{{item}}" is inactive', { item: catalog.customName });
    const quantity = saleQty(raw.quantity);
    const unitPrice = money(raw.unitPrice, Number(catalog.defaultPrice ?? 0));
    if (unitPrice <= 0) throw new HttpError(400, "Line {{line}} needs a unit price above zero", { line: index + 1 });
    const discountAmount = money(raw.discountAmount ?? 0);
    if (discountAmount < 0) throw new HttpError(400, "Line {{line}} needs a discount of zero or more", { line: index + 1 });
    const amount = Math.max(0, money(quantity * unitPrice - discountAmount));
    if (amount <= 0) throw new HttpError(400, "Line {{line}} needs a total above zero", { line: index + 1 });
    const taxed = taxLine(taxSettings, amount, prices[index].pricesIncludeTax, raw.taxGroupId, customer?.taxGroupId, catalog.taxGroupId);
    items.push({
      requestedItemId: raw.id,
      requestedStockImpactId: raw.stockImpactId,
      requestedStockMovementId: raw.stockMovementId,
      requestedStockReversalMovementId: raw.stockReversalMovementId,
      catalog,
      quantity,
      unitPrice,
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
  const total = money(items.reduce((sum, item) => sum + item.lineTotal, 0));
  if (total <= 0) throw new HttpError(400, "Sale total must be greater than zero");
  return { items, total };
}

/** Writes the lines; a line id already stored (a line the edit kept) is reused, since public ids are unique. */
async function createSaleItems(db: Db, salePublicId: string, items: PreparedItem[]) {
  const now = Date.now();
  const created: Array<SaleItem & { prepared: PreparedItem }> = [];
  for (const item of items) {
    const publicId = item.requestedItemId
      ? normalizePublicId(item.requestedItemId)
      : allocatePublicId(db, "customerSaleItems");
    const values = {
      customerSaleId: salePublicId,
      productServiceId: item.catalog.publicId,
      templateId: item.catalog.templateId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      lineTotal: item.lineTotal,
      taxGroupId: item.taxGroupId,
      netAmount: item.netAmount,
      taxAmount: item.taxAmount,
      taxes: item.taxes,
      notes: item.notes,
      name: item.catalog.customName,
      unitLabel: item.catalog.unitLabel ?? DEFAULT_UNIT,
      categoryCode: item.catalog.categoryCode ?? undefined,
      categoryLabel: item.catalog.categoryLabel ?? undefined,
    };
    const prior = await findByPublicId(db, customerSaleItems, publicId);
    if (prior && prior.customerSaleId !== salePublicId) {
      throw new HttpError(409, "Sale line {{line}} belongs to another sale", { line: publicId });
    }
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

async function loadActiveSaleItems(db: Db, salePublicId: string) {
  return (
    await db
      .select()
      .from(customerSaleItems)
      .where(and(eq(customerSaleItems.customerSaleId, salePublicId)))
  ).filter((i) => i.deletedAt == null);
}

type SaleFields = {
  customerId?: string;
  saleDate: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paidAmount: number;
  notes?: string;
  items: PreparedItem[];
};

function isEquivalent(existing: Sale, existingItems: SaleItem[], a: SaleFields) {
  if (
    (existing.customerId ?? undefined) !== a.customerId ||
    (existing.saleDate ?? "") !== a.saleDate ||
    Number(existing.amount ?? 0) !== a.amount ||
    existing.paymentMethod !== a.paymentMethod ||
    (existing.paymentStatus ?? DEFAULT_SALE_PAYMENT_STATUS) !== a.paymentStatus ||
    Number(existing.paidAmount ?? existing.amount ?? 0) !== a.paidAmount ||
    (existing.notes ?? undefined) !== a.notes
  )
    return false;
  if (existingItems.length !== a.items.length) return false;
  const byPublicId = new Map(existingItems.map((i) => [i.publicId, i]));
  return a.items.every((item) => {
    const ex = item.requestedItemId ? byPublicId.get(normalizePublicId(item.requestedItemId)) : undefined;
    return (
      ex !== undefined &&
      ex.productServiceId === item.catalog.publicId &&
      Number(ex.quantity ?? 0) === item.quantity &&
      Number(ex.unitPrice ?? 0) === item.unitPrice &&
      Number(ex.discountAmount ?? 0) === item.discountAmount &&
      Number(ex.lineTotal ?? 0) === item.lineTotal &&
      (ex.taxGroupId ?? null) === item.taxGroupId &&
      (ex.notes ?? undefined) === item.notes
    );
  });
}

/** A detail's units in a comparable form: its serials, or its lots with their quantities. */
const pickKey = (detail: TrackingDetail) =>
  JSON.stringify([[...(detail.serials ?? [])].sort(), (detail.lots ?? []).map((l) => `${l.lotNumber}:${l.quantity}`).sort()]);

/** Whether every line that chose serials or lots already holds exactly those. */
async function samePicks(db: Db, salePublicId: string, items: PreparedItem[]) {
  const picking = items.filter((item) => item.detail);
  if (picking.length === 0) return true;
  const impacts = await loadCustomerSaleStockImpacts(db, salePublicId);
  return picking.every((item) => {
    const lineId = item.requestedItemId ? normalizePublicId(item.requestedItemId) : undefined;
    const held = mergeTrackingDetails(impacts.filter((i) => i.customerSaleItemId === lineId).map((i) => i.trackingDetail));
    return pickKey(held) === pickKey(mergeTrackingDetails([item.detail]));
  });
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
  items: (await loadActiveSaleItems(db, sale.publicId)).map(snapshotItem),
  stockImpacts: (await loadCustomerSaleStockImpacts(db, sale.publicId)).map(snapshotImpact),
});

/** Resolves, checks and applies the stock the lines take, and records each impact. */
async function takeStock(db: Db, salePublicId: string, lines: Array<SaleItem & { prepared: PreparedItem }>, today: string) {
  const impacts = await resolveCustomerSaleStockImpacts(
    db,
    lines.map((line) => ({
      customerSaleItemId: line.publicId,
      quantity: Number(line.quantity ?? 0),
      product: line.prepared.catalog,
      notes: line.notes ?? undefined,
      detail: line.prepared.detail,
      stockImpactId: line.prepared.requestedStockImpactId,
      stockMovementId: line.prepared.requestedStockMovementId,
      stockReversalMovementId: line.prepared.requestedStockReversalMovementId,
    })),
  );
  await assertCustomerSaleStockAvailability(db, impacts);
  if (impacts.length === 0) return;
  await applyCustomerSaleStockImpacts(db, { salePublicId, impacts, today });
  await persistCustomerSaleStockImpacts(db, { customerSaleId: salePublicId, impacts });
}

/** Gives back the stock the sale's current impacts took and retires them. */
async function returnStock(db: Db, salePublicId: string) {
  const impacts = await loadCustomerSaleStockImpacts(db, salePublicId);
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

async function readSaleFields(tx: Db, args: Record<string, any>) {
  const customerPid = args.customerId ? String(args.customerId) : null;
  const customer = customerPid ? await findByPublicId(tx, customers, customerPid) : null;
  if (customerPid && !customer) throw new HttpError(400, "Invalid customerId");
  const prepared = await prepareSaleItems(tx, Array.isArray(args.items) ? args.items : [], customer);
  // Receivables: fully paid by default; a partial payment is clamped to [0, total].
  const paymentStatus: PaymentStatus = isEnumValue(PAYMENT_STATUSES, args.paymentStatus) ? args.paymentStatus : "paid";
  const paidAmount = paidAmountFor(paymentStatus, prepared.total, args.paidAmount);
  const fields: SaleFields = {
    customerId: customer?.publicId,
    saleDate: String(args.date),
    amount: prepared.total,
    paymentMethod: args.paymentMethod,
    paymentStatus,
    paidAmount,
    notes: toOptionalString(args.notes),
    items: prepared.items,
  };
  return { customer, fields };
}

/** Saves a new sale inside the caller's write transaction (quotes.convertToSale runs it in its own, with the quote as its source). */
export async function createSale(tx: Db, session: LocalSession, args: Record<string, any>, source?: SaleSource) {
  const { customer, fields } = await readSaleFields(tx, args);
  const publicId = args.id
    ? normalizePublicId(String(args.id))
    : allocatePublicId(tx, "customerSales");

  // The same sale id sent again with a fresh client mutation id: the same sale is fine, a different one is refused.
  const existing = await findByPublicId(tx, customerSales, publicId);
  if (existing) {
    if (!isEquivalent(existing, await loadActiveSaleItems(tx, publicId), fields) || !(await samePicks(tx, publicId, fields.items))) {
      throw new HttpError(409, "Sale ID already exists with different details");
    }
    return { result: { success: true } };
  }

  const now = Date.now();
  const [sale] = await tx
    .insert(customerSales)
    .values({
      publicId,
      customerId: fields.customerId,
      saleDate: fields.saleDate,
      amount: fields.amount,
      currency: (await readSettings(tx)).currency,
      paymentMethod: fields.paymentMethod,
      paymentStatus: fields.paymentStatus,
      paidAmount: fields.paidAmount,
      notes: fields.notes,
      sourceType: source?.type ?? null,
      sourceId: source?.id ?? null,
      ...createStamp(now),
    })
    .returning();
  await takeStock(tx, publicId, await createSaleItems(tx, publicId, fields.items), session.today);
  applyCustomerDelta(tx, customer, fields.amount, 1, fields.saleDate);
  await logEntityActivity(
    { db: tx, session, args },
    { action: "create", entityType: "customer_sale", before: null, after: await snapshot(tx, sale) },
  );
  return { result: { success: true } };
}

async function updateSale(tx: Db, session: LocalSession, args: Record<string, any>, current: Sale, expectedVersion?: number) {
  const { customer, fields } = await readSaleFields(tx, args);
  const currentItems = await loadActiveSaleItems(tx, current.publicId);
  if (isEquivalent(current, currentItems, fields) && (await samePicks(tx, current.publicId, fields.items))) {
    return { result: { success: true, id: current.publicId } };
  }
  const before = await snapshot(tx, current);

  // Customer totals: move the sale between customers, or change its amount.
  const oldCustomer = current.customerId ? await findByPublicId(tx, customers, current.customerId) : null;
  if (oldCustomer && oldCustomer.publicId !== customer?.publicId) {
    applyCustomerDelta(tx, oldCustomer, -Number(current.amount ?? 0), -1);
  } else if (oldCustomer) {
    applyCustomerDelta(tx, oldCustomer, fields.amount - Number(current.amount ?? 0), 0, fields.saleDate);
  }
  if (customer && oldCustomer?.publicId !== customer.publicId) {
    applyCustomerDelta(tx, customer, fields.amount, 1, fields.saleDate);
  }

  // Stock: give back what the sale took, then take what the edited lines need.
  await returnStock(tx, current.publicId);
  const updated = await updateVersioned(tx, customerSales, current, expectedVersion, {
    customerId: fields.customerId ?? null,
    saleDate: fields.saleDate,
    amount: fields.amount,
    paymentMethod: fields.paymentMethod,
    paymentStatus: fields.paymentStatus,
    paidAmount: fields.paidAmount,
    notes: fields.notes ?? null,
  });
  await retireSaleItems(tx, currentItems);
  await takeStock(tx, current.publicId, await createSaleItems(tx, current.publicId, fields.items), session.today);
  await logEntityActivity(
    { db: tx, session, args },
    { action: "update", entityType: "customer_sale", before, after: await snapshot(tx, updated) },
  );
  return { result: { success: true } };
}

export const listCustomerSales = defineHandler("customerSales.listCustomerSales", async ({ db }) => {
  const [sales, allItems, allCustomers, allImpacts] = await Promise.all([
    db.select().from(customerSales),
    // In the order the lines were written (rowid), which is the order they were entered.
    db.select().from(customerSaleItems).orderBy(sql`rowid`),
    db.select().from(customers),
    db.select().from(customerSaleItemStockImpacts),
  ]);
  const customersByPublicId = new Map(allCustomers.map((c) => [c.publicId, c]));
  // The serials or lots each line took, for the sale dialog to show and keep on an edit.
  const picksByLine = new Map<string, TrackingDetail[]>();
  for (const impact of allImpacts) {
    if (impact.deletedAt != null || !impact.trackingDetail) continue;
    picksByLine.set(impact.customerSaleItemId, [...(picksByLine.get(impact.customerSaleItemId) ?? []), impact.trackingDetail]);
  }
  const itemsBySale = new Map<string, SaleItem[]>();
  for (const item of allItems) {
    if (item.deletedAt != null) continue;
    itemsBySale.set(item.customerSaleId, [...(itemsBySale.get(item.customerSaleId) ?? []), item]);
  }
  return sales
    .filter((s) => s.deletedAt == null)
    .sort((l, r) => {
      const ld = l.saleDate ?? "";
      const rd = r.saleDate ?? "";
      return ld !== rd ? rd.localeCompare(ld) : Number(r.createdAt) - Number(l.createdAt) || r.publicId.localeCompare(l.publicId);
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
        date: sale.saleDate ?? "",
        amount: Number(sale.amount ?? 0),
        // A document's totals are the sums of its rounded lines.
        netAmount: roundMoney(lines.reduce((sum, i) => sum + Number(i.netAmount ?? i.lineTotal ?? 0), 0)),
        taxAmount: roundMoney(lines.reduce((sum, i) => sum + Number(i.taxAmount ?? 0), 0)),
        paymentMethod: sale.paymentMethod,
        paymentStatus: sale.paymentStatus ?? DEFAULT_SALE_PAYMENT_STATUS,
        paidAmount: Number(sale.paidAmount ?? sale.amount ?? 0),
        notes: sale.notes ?? undefined,
        sourceType: sale.sourceType ?? undefined,
        sourceId: sale.sourceId ?? undefined,
        items: lines
          .map((i) => ({
            id: i.publicId,
            catalogItemId: i.productServiceId ?? "",
            templateId: i.templateId,
            quantity: Number(i.quantity ?? 0),
            unitPrice: Number(i.unitPrice ?? 0),
            discountAmount: Number(i.discountAmount ?? 0),
            lineTotal: Number(i.lineTotal ?? 0),
            taxGroupId: i.taxGroupId ?? null,
            netAmount: Number(i.netAmount ?? i.lineTotal ?? 0),
            taxAmount: Number(i.taxAmount ?? 0),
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
});

const upsertCustomerSale = defineHandler("customerSales.upsertCustomerSale", async ({ pool, session, args }) =>
  runMutation<{ success: boolean; id?: string }>({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findForUpsert(tx, customerSales, args.id, expectedVersion) : null;
      return existing ? updateSale(tx, session, args, existing, expectedVersion) : createSale(tx, session, args);
    },
  ));

const deleteCustomerSale = defineHandler("customerSales.deleteCustomerSale", async ({ pool, session, args }) => {
  return runMutation<{ success: boolean; id?: string }>({ pool, args },
    async ({ tx, expectedVersion }) => {
      const sale = await findByPublicId(tx, customerSales, String(args.id));
      if (!sale) throw new HttpError(404, "Sale not found");
      if (sale.deletedAt != null) return { result: { success: true, id: sale.publicId } };

      // History keeps the sale with its lines and the stock they took, for undo.
      const before = await snapshot(tx, sale);
      const customer = sale.customerId ? await findByPublicId(tx, customers, sale.customerId) : null;
      applyCustomerDelta(tx, customer, -Number(sale.amount ?? 0), -1);
      await returnStock(tx, sale.publicId);
      await retireSaleItems(tx, await loadActiveSaleItems(tx, sale.publicId));
      await softDelete({ db: tx, session, args }, customerSales, { id: sale.publicId, expectedVersion, what: "Sale", entityType: "customer_sale", before });
      return { result: { success: true } };
    },
  );
});

export const customerSaleHandlers = {
  "customerSales.listCustomerSales": listCustomerSales,
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.deleteCustomerSale": deleteCustomerSale,
} satisfies RpcTable<RpcHandler>;
