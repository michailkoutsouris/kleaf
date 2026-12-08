// Customer sales on the business file (ADR-0002): a sale with its lines, what
// each line takes out of stock (../local/customerSaleStock.ts) and its payment
// (paid, partial or unpaid). Saving, editing and deleting a sale move stock and
// the customer's running totals in the same write transaction as the sale and
// its History entry, whose snapshots carry the lines and stock impacts so an
// undo can restore both (../local/reverse.ts).
import { and, eq, sql } from "drizzle-orm";

import { deriveCustomerSegment } from "../../../src/shared/customer-segments";
import { roundMoney, type LineTax } from "../../../src/shared/tax-engine";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields, buildUpdateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import {
  applyCustomerSaleStockImpacts,
  assertCustomerSaleStockAvailability,
  deleteCustomerSaleStockImpacts,
  loadCustomerSaleStockImpacts,
  persistCustomerSaleStockImpacts,
  resolveCustomerSaleStockImpacts,
} from "../local/customerSaleStock";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runOrgMutation } from "../local/mutations";
import { businessToday } from "../../../src/shared/business-dates";
import {
  customers,
  customerSaleItems,
  customerSaleItemStockImpacts,
  customerSales,
  productsServices,
  roundTo,
  type Customer,
  type CustomerSale as Sale,
  type CustomerSaleItem as SaleItem,
  type CustomerSaleItemStockImpact,
} from "../local/schema";
import { HttpError } from "../session";
import { customerHandlers } from "./customers";
import { mapCustomer } from "./customers";
import { resolveCustomerPrices } from "./priceLists";
import { readBusinessCurrency, readTaxSettings, taxLine } from "./settings";
import { cleanLots, cleanSerials, mergeTrackingDetails, type TrackingDetail } from "./tracking";
import type { LocalRpcCtx, LocalRpcHandler as RpcHandler, LocalSession } from "./types";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { PAYMENT_STATUSES, type PaymentStatus } from "../../../src/shared/vocabularies";

type Product = typeof productsServices.$inferSelect;


const money = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return roundTo(Number.isFinite(n) ? n : fallback, 2);
};
const saleQty = (v: unknown) => {
  const n = Number(v);
  return !Number.isFinite(n) || n <= 0 ? 1 : roundTo(n, 3);
};

const publicIdTaken = (db: Db, table: typeof customerSales | typeof customerSaleItems, orgId: string) => async (candidate: string) =>
  (
    await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate)))
      .limit(1)
  ).length > 0;

async function getCustomer(db: Db, orgId: string, publicId: string): Promise<Customer | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [row] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, norm)))
    .limit(1);
  return row ?? null;
}

async function getProduct(db: Db, orgId: string, publicId: string): Promise<Product | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [row] = await db
    .select()
    .from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, norm)))
    .limit(1);
  return row && row.deletedAt == null ? row : null;
}

async function getSaleRow(db: Db, orgId: string, publicId: string): Promise<Sale | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [row] = await db
    .select()
    .from(customerSales)
    .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.publicId, norm)))
    .limit(1);
  return row ?? null;
}

/** Adds a sale's amount and visit to the customer's running totals (negative to take them off). */
async function applyCustomerDelta(db: Db, customer: Customer | null, amountDelta: number, visitDelta: number, saleDate?: string) {
  if (!customer) return;
  const totalPurchases = Math.max(0, Number(customer.totalPurchases ?? 0) + amountDelta);
  const totalVisits = Math.max(0, Number(customer.totalVisits ?? 0) + visitDelta);
  await db
    .update(customers)
    .set({
      totalPurchases,
      totalVisits,
      averagePurchaseValue: totalVisits > 0 ? totalPurchases / totalVisits : 0,
      lastPurchaseDate: visitDelta >= 0 && saleDate ? saleDate : customer.lastPurchaseDate,
      customerSegment: deriveCustomerSegment(totalPurchases, totalVisits),
      ...buildUpdateSyncFields({ now: Date.now(), currentVersion: customer.version }),
    })
    .where(eq(customers.id, customer.id));
}

/**
 * A sale another module records by itself (a vehicle sale, a closed rental,
 * an invoiced repair order) counts in its customer's purchases and visits,
 * as a sale saved here does, so deleting it later takes off what was added.
 */
export async function addSaleToCustomer(db: Db, organizationId: string, customerPublicId: string, amount: number, saleDate: string) {
  const [customer] = await db.select().from(customers)
    .where(and(eq(customers.organizationId, organizationId), eq(customers.publicId, customerPublicId))).limit(1);
  await applyCustomerDelta(db, customer && customer.deletedAt == null ? customer : null, amount, 1, saleDate);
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
  orgId: string,
  rawItems: any[],
  customer: Customer | null,
): Promise<{ items: PreparedItem[]; total: number }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "At least one product/service item is required");
  }
  const taxSettings = await readTaxSettings(db, orgId);
  const { prices } = await resolveCustomerPrices(db, orgId, customer?.publicId, rawItems);
  const items: PreparedItem[] = [];
  for (const [index, raw] of rawItems.entries()) {
    const catalog = await getProduct(db, orgId, String(raw.catalogItemId));
    if (!catalog) throw new HttpError(404, `Catalog item ${raw.catalogItemId} is not available`);
    if (catalog.isActive === false) throw new HttpError(409, `Catalog item "${catalog.customName}" is currently inactive`);
    const quantity = saleQty(raw.quantity);
    const unitPrice = money(raw.unitPrice, Number(catalog.defaultPrice ?? 0));
    if (unitPrice <= 0) throw new HttpError(400, `Unit price must be valid for item #${index + 1}`);
    const discountAmount = money(raw.discountAmount ?? 0);
    if (discountAmount < 0) throw new HttpError(400, `Discount must be zero or positive for item #${index + 1}`);
    const amount = Math.max(0, money(quantity * unitPrice - discountAmount));
    if (amount <= 0) throw new HttpError(400, `Line total must be positive for item #${index + 1}`);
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
async function createSaleItems(db: Db, orgId: string, salePublicId: string, items: PreparedItem[]) {
  const now = Date.now();
  const created: Array<SaleItem & { prepared: PreparedItem }> = [];
  for (const item of items) {
    const publicId = item.requestedItemId
      ? normalizePublicId(item.requestedItemId)
      : await allocatePublicId("customerSaleItems", publicIdTaken(db, customerSaleItems, orgId));
    const values = {
      customerSaleId: salePublicId,
      productServiceId: item.catalog.publicId,
      productServicePublicId: item.catalog.publicId,
      templatePublicId: item.catalog.templatePublicId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      lineTotal: item.lineTotal,
      vatRate: null,
      taxGroupId: item.taxGroupId,
      netAmount: item.netAmount,
      taxAmount: item.taxAmount,
      taxes: item.taxes,
      notes: item.notes,
      name: item.catalog.customName,
      unitLabel: item.catalog.unitLabel ?? "pcs",
      categoryCode: item.catalog.categoryCode ?? undefined,
      categoryLabel: item.catalog.categoryLabel ?? undefined,
    };
    const [prior] = await db
      .select()
      .from(customerSaleItems)
      .where(and(eq(customerSaleItems.organizationId, orgId), eq(customerSaleItems.publicId, publicId)))
      .limit(1);
    if (prior && prior.customerSaleId !== salePublicId) {
      throw new HttpError(409, `Sale line ${publicId} belongs to another sale`);
    }
    const [row] = prior
      ? await db
          .update(customerSaleItems)
          .set({ ...values, deletedAt: null, deletedByUserId: null, ...buildUpdateSyncFields({ now, currentVersion: prior.version }) })
          .where(eq(customerSaleItems.id, prior.id))
          .returning()
      : await db
          .insert(customerSaleItems)
          .values({ organizationId: orgId, publicId, ...values, createdAt: now, ...buildCreateSyncFields({ now }) })
          .returning();
    created.push({ ...row, prepared: item });
  }
  return created;
}

async function loadActiveSaleItems(db: Db, orgId: string, salePublicId: string) {
  return (
    await db
      .select()
      .from(customerSaleItems)
      .where(and(eq(customerSaleItems.organizationId, orgId), eq(customerSaleItems.customerSaleId, salePublicId)))
  ).filter((i) => i.deletedAt == null);
}

type SaleFields = {
  customerPublicId?: string;
  saleDate: string;
  amount: number;
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  paidAmount: number;
  notes?: string;
  items: PreparedItem[];
};

function isEquivalent(existing: Sale, existingItems: SaleItem[], a: SaleFields) {
  if (
    (existing.customerPublicId ?? undefined) !== a.customerPublicId ||
    (existing.saleDate ?? "") !== a.saleDate ||
    Number(existing.amount ?? 0) !== a.amount ||
    (existing.paymentMethod ?? "cash") !== a.paymentMethod ||
    (existing.paymentStatus ?? "paid") !== a.paymentStatus ||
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
      ex.productServicePublicId === item.catalog.publicId &&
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
async function samePicks(db: Db, orgId: string, salePublicId: string, items: PreparedItem[]) {
  const picking = items.filter((item) => item.detail);
  if (picking.length === 0) return true;
  const impacts = await loadCustomerSaleStockImpacts(db, orgId, salePublicId);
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
  productServicePublicId: i.productServicePublicId,
  templatePublicId: i.templatePublicId,
  quantity: i.quantity,
  unitPrice: i.unitPrice,
  discountAmount: i.discountAmount,
  lineTotal: i.lineTotal,
  vatRate: i.vatRate,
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
  sourceProductServicePublicId: i.sourceProductServicePublicId,
  trackingDetail: i.trackingDetail,
  notes: i.notes,
});
const snapshot = async (db: Db, orgId: string, sale: Sale) => ({
  ...sale,
  items: (await loadActiveSaleItems(db, orgId, sale.publicId)).map(snapshotItem),
  stockImpacts: (await loadCustomerSaleStockImpacts(db, orgId, sale.publicId)).map(snapshotImpact),
});

/** Resolves, checks and applies the stock the lines take, and records each impact. */
async function takeStock(db: Db, orgId: string, salePublicId: string, lines: Array<SaleItem & { prepared: PreparedItem }>, today: string) {
  const impacts = await resolveCustomerSaleStockImpacts(
    db,
    orgId,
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
  await assertCustomerSaleStockAvailability(db, orgId, impacts);
  if (impacts.length === 0) return;
  await applyCustomerSaleStockImpacts(db, { organizationId: orgId, salePublicId, impacts, today });
  await persistCustomerSaleStockImpacts(db, { organizationId: orgId, customerSalePublicId: salePublicId, impacts });
}

/** Gives back the stock the sale's current impacts took and retires them. */
async function returnStock(db: Db, orgId: string, salePublicId: string, notes: string) {
  const impacts = await loadCustomerSaleStockImpacts(db, orgId, salePublicId);
  if (impacts.length === 0) return;
  await applyCustomerSaleStockImpacts(db, { organizationId: orgId, salePublicId, impacts, reverse: true, notes });
  await deleteCustomerSaleStockImpacts(db, impacts);
}

async function retireSaleItems(db: Db, items: SaleItem[]) {
  const now = Date.now();
  for (const item of items) {
    await db
      .update(customerSaleItems)
      .set({ deletedAt: now, deletedByUserId: null, version: atomicVersionIncrement(customerSaleItems.version), updatedAt: now })
      .where(eq(customerSaleItems.id, item.id));
  }
}

const touchedSyncIds = (sale: Sale, args: Record<string, any>) => [String(sale.syncId ?? args.syncId ?? sale.publicId)];

async function readSaleFields(tx: Db, orgId: string, args: Record<string, any>) {
  const customerPid = args.customerId ? String(args.customerId) : null;
  const customer = customerPid ? await getCustomer(tx, orgId, customerPid) : null;
  if (customerPid && !customer) throw new HttpError(400, "Invalid customerId");
  const prepared = await prepareSaleItems(tx, orgId, Array.isArray(args.items) ? args.items : [], customer);
  // Receivables: fully paid by default; a partial payment is clamped to [0, total].
  const paymentStatus: PaymentStatus = isEnumValue(PAYMENT_STATUSES, args.paymentStatus) ? args.paymentStatus : "paid";
  const paidAmount =
    paymentStatus === "paid" ? prepared.total : paymentStatus === "unpaid" ? 0 : Math.max(0, Math.min(prepared.total, money(args.paidAmount)));
  const fields: SaleFields = {
    customerPublicId: customer?.publicId,
    saleDate: String(args.date),
    amount: prepared.total,
    paymentMethod: String(args.paymentMethod),
    paymentStatus,
    paidAmount,
    notes: toOptionalString(args.notes),
    items: prepared.items,
  };
  return { customer, fields };
}

/** Saves a new sale inside the caller's write transaction (quotes.convertToSale runs it in its own). */
export async function createSale(tx: Db, session: LocalSession, args: Record<string, any>, expectedVersion?: number) {
  const orgId = session.organizationId;
  if (expectedVersion != null) {
    await resolveConditionalWrite({ updated: [], expectedVersion, loadCurrent: async () => null, safeCurrent: (current) => current });
  }
  const { customer, fields } = await readSaleFields(tx, orgId, args);
  const publicId = args.id
    ? normalizePublicId(String(args.id))
    : (safeNormalizePublicId(args.syncId) ?? (await allocatePublicId("customerSales", publicIdTaken(tx, customerSales, orgId))));

  // The same sale id sent again with a fresh client mutation id: the same sale is fine, a different one is refused.
  const existing = await getSaleRow(tx, orgId, publicId);
  if (existing) {
    if (!isEquivalent(existing, await loadActiveSaleItems(tx, orgId, publicId), fields) || !(await samePicks(tx, orgId, publicId, fields.items))) {
      throw new HttpError(409, "Sale ID already exists with different details");
    }
    return { result: { success: true }, touchedSyncIds: touchedSyncIds(existing, args) };
  }

  const now = Date.now();
  const [sale] = await tx
    .insert(customerSales)
    .values({
      organizationId: orgId,
      publicId,
      customerId: fields.customerPublicId,
      customerPublicId: fields.customerPublicId,
      saleDate: fields.saleDate,
      amount: fields.amount,
      currency: await readBusinessCurrency(tx, orgId),
      paymentMethod: fields.paymentMethod,
      paymentStatus: fields.paymentStatus,
      paidAmount: fields.paidAmount,
      notes: fields.notes,
      createdAt: now,
      ...buildCreateSyncFields({ now, syncId: args.syncId ?? publicId }),
    })
    .returning();
  await takeStock(tx, orgId, publicId, await createSaleItems(tx, orgId, publicId, fields.items), businessToday(session));
  await applyCustomerDelta(tx, customer, fields.amount, 1, fields.saleDate);
  await logEntityActivity(
    { db: tx, session, args },
    { action: "create", entityType: "customer_sale", before: null, after: await snapshot(tx, orgId, sale) },
  );
  return { result: { success: true }, touchedSyncIds: touchedSyncIds(sale, args) };
}

async function updateSale(tx: Db, session: LocalSession, args: Record<string, any>, current: Sale, expectedVersion?: number) {
  const orgId = session.organizationId;
  if (current.deletedAt != null) {
    return { result: { success: true, id: current.publicId }, touchedSyncIds: touchedSyncIds(current, args) };
  }
  const { customer, fields } = await readSaleFields(tx, orgId, args);
  const currentItems = await loadActiveSaleItems(tx, orgId, current.publicId);
  if (isEquivalent(current, currentItems, fields) && (await samePicks(tx, orgId, current.publicId, fields.items))) {
    return { result: { success: true, id: current.publicId }, touchedSyncIds: touchedSyncIds(current, args) };
  }
  const before = await snapshot(tx, orgId, current);

  // Customer totals: move the sale between customers, or change its amount.
  const oldCustomer = current.customerPublicId ? await getCustomer(tx, orgId, current.customerPublicId) : null;
  if (oldCustomer && oldCustomer.publicId !== customer?.publicId) {
    await applyCustomerDelta(tx, oldCustomer, -Number(current.amount ?? 0), -1);
  } else if (oldCustomer) {
    await applyCustomerDelta(tx, oldCustomer, fields.amount - Number(current.amount ?? 0), 0, fields.saleDate);
  }
  if (customer && oldCustomer?.publicId !== customer.publicId) {
    await applyCustomerDelta(tx, customer, fields.amount, 1, fields.saleDate);
  }

  // Stock: give back what the sale took, then take what the edited lines need.
  await returnStock(tx, orgId, current.publicId, "Customer sale reversal before update");
  const now = Date.now();
  const updated = await tx
    .update(customerSales)
    .set({
      customerId: fields.customerPublicId ?? null,
      customerPublicId: fields.customerPublicId ?? null,
      saleDate: fields.saleDate,
      amount: fields.amount,
      paymentMethod: fields.paymentMethod,
      paymentStatus: fields.paymentStatus,
      paidAmount: fields.paidAmount,
      notes: fields.notes ?? null,
      ...(args.syncId ? { syncId: args.syncId } : {}),
      version: atomicVersionIncrement(customerSales.version),
      updatedAt: now,
    })
    .where(
      expectedVersion == null
        ? eq(customerSales.id, current.id)
        : and(eq(customerSales.id, current.id), eq(customerSales.version, expectedVersion)),
    )
    .returning();
  if (expectedVersion != null) {
    await resolveConditionalWrite({
      updated,
      expectedVersion,
      loadCurrent: () => getSaleRow(tx, orgId, current.publicId),
      safeCurrent: (record) => ({ id: record.publicId, version: record.version, deletedAt: record.deletedAt }),
    });
  }
  await retireSaleItems(tx, currentItems);
  await takeStock(tx, orgId, current.publicId, await createSaleItems(tx, orgId, current.publicId, fields.items), businessToday(session));
  await logEntityActivity(
    { db: tx, session, args },
    { action: "update", entityType: "customer_sale", before, after: await snapshot(tx, orgId, updated[0]) },
  );
  return { result: { success: true }, touchedSyncIds: touchedSyncIds(current, args) };
}

// ── handlers ────────────────────────────────────────────────────────────────

const listCustomerSales: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [sales, allItems, allCustomers, allImpacts] = await Promise.all([
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    // In the order the lines were written (rowid), which is the order they were entered.
    db.select().from(customerSaleItems).where(eq(customerSaleItems.organizationId, orgId)).orderBy(sql`rowid`),
    db.select().from(customers).where(eq(customers.organizationId, orgId)),
    db.select().from(customerSaleItemStockImpacts).where(eq(customerSaleItemStockImpacts.organizationId, orgId)),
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
      const customer = sale.customerPublicId ? customersByPublicId.get(sale.customerPublicId) : undefined;
      const lines = itemsBySale.get(sale.publicId) ?? [];
      return {
        id: sale.publicId,
        customerId: sale.customerPublicId ?? null,
        customerName: customer?.fullName ?? "",
        companyName: customer?.companyName ?? undefined,
        date: sale.saleDate ?? "",
        amount: Number(sale.amount ?? 0),
        // A document's totals are the sums of its rounded lines.
        netAmount: roundMoney(lines.reduce((sum, i) => sum + Number(i.netAmount ?? i.lineTotal ?? 0), 0)),
        taxAmount: roundMoney(lines.reduce((sum, i) => sum + Number(i.taxAmount ?? 0), 0)),
        paymentMethod: sale.paymentMethod ?? "cash",
        paymentStatus: (sale.paymentStatus ?? "paid") as PaymentStatus,
        paidAmount: Number(sale.paidAmount ?? sale.amount ?? 0),
        notes: sale.notes ?? undefined,
        items: lines
          .map((i) => ({
            id: i.publicId,
            catalogItemId: i.productServicePublicId ?? "",
            templateId: i.templatePublicId,
            quantity: Number(i.quantity ?? 0),
            unitPrice: Number(i.unitPrice ?? 0),
            discountAmount: Number(i.discountAmount ?? 0),
            lineTotal: Number(i.lineTotal ?? 0),
            taxGroupId: i.taxGroupId ?? null,
            netAmount: Number(i.netAmount ?? i.lineTotal ?? 0),
            taxAmount: Number(i.taxAmount ?? 0),
            taxes: (i.taxes as LineTax[] | null) ?? [],
            notes: i.notes ?? null,
            name: i.name ?? null,
            unitLabel: i.unitLabel ?? null,
            categoryCode: i.categoryCode ?? null,
            categoryLabel: i.categoryLabel ?? null,
            ...mergeTrackingDetails(picksByLine.get(i.publicId) ?? []),
          })),
      };
    });
};

const upsertCustomerSale: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation<{ success: boolean; id?: string }>(
    {
      pool,
      organizationId: session.organizationId,
      operationName: "customerSales.upsertCustomerSale",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: null,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await getSaleRow(tx, session.organizationId, String(args.id)) : null;
      return existing ? updateSale(tx, session, args, existing, expectedVersion) : createSale(tx, session, args, expectedVersion);
    },
  );

const deleteCustomerSale: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  return runOrgMutation<{ success: boolean; id?: string }>(
    {
      pool,
      organizationId: orgId,
      operationName: "customerSales.deleteCustomerSale",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: null,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const sale = await getSaleRow(tx, orgId, String(args.id));
      if (!sale) throw new HttpError(404, "Sale not found");
      if (sale.deletedAt != null) return { result: { success: true, id: sale.publicId }, touchedSyncIds: touchedSyncIds(sale, args) };

      const before = await snapshot(tx, orgId, sale);
      const customer = sale.customerPublicId ? await getCustomer(tx, orgId, sale.customerPublicId) : null;
      await applyCustomerDelta(tx, customer, -Number(sale.amount ?? 0), -1);
      await returnStock(tx, orgId, sale.publicId, "Customer sale reversal on delete");
      await retireSaleItems(tx, await loadActiveSaleItems(tx, orgId, sale.publicId));
      const now = Date.now();
      const deleted = await tx
        .update(customerSales)
        .set({ deletedAt: now, deletedByUserId: null, version: atomicVersionIncrement(customerSales.version), updatedAt: now })
        .where(
          expectedVersion == null
            ? eq(customerSales.id, sale.id)
            : and(eq(customerSales.id, sale.id), eq(customerSales.version, expectedVersion)),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: deleted,
          expectedVersion,
          loadCurrent: () => getSaleRow(tx, orgId, sale.publicId),
          safeCurrent: (current) => ({ id: current.publicId, version: current.version, deletedAt: current.deletedAt }),
        });
      }
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "customer_sale", before, after: null });
      return { result: { success: true }, touchedSyncIds: touchedSyncIds(sale, args) };
    },
  );
};

/** The Sales page's read: customers for the sale dialog, every sale and the page's totals. */
const getReportsPageData: RpcHandler = async (ctx: LocalRpcCtx) => {
  const [customerRows, sales] = await Promise.all([
    customerHandlers["customers.listCustomers"]({ ...ctx, args: {} }) as Promise<unknown[]>,
    listCustomerSales({ ...ctx, args: {} }) as Promise<Array<{ amount: number; customerId: string | null }>>,
  ]);
  const totalRevenue = money(sales.reduce((sum, sale) => sum + sale.amount, 0));
  const totalTransactions = sales.length;
  return {
    customers: customerRows.map(mapCustomer),
    sales,
    metrics: {
      customersWithSales: new Set(sales.filter((s) => s.customerId != null).map((s) => s.customerId)).size,
      totalRevenue,
      totalTransactions,
      averageTransaction: totalTransactions > 0 ? money(totalRevenue / totalTransactions) : 0,
    },
  };
};

export const customerSaleHandlers: Record<string, RpcHandler> = {
  "customerSales.listCustomerSales": listCustomerSales,
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.deleteCustomerSale": deleteCustomerSale,
  "pageData.getReportsPageData": getReportsPageData,
};

export const customerSaleMutations = ["customerSales.upsertCustomerSale", "customerSales.deleteCustomerSale"];
