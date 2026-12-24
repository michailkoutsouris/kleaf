// Purchase orders on the business file (ADR-0002): orders and their items,
// receipts (partial, full and receive-now), reorder-driven replenishment
// drafts and approval. Only receiving changes stock. Approval has no role
// gate: a business file has none, and its owner approves.
import { roundMoney, roundQuantity, roundTo } from "../../../src/shared/rounding";
import { and, eq, isNull, notInArray } from "drizzle-orm";

import { percentLineAmount, type LineTax } from "../../../src/shared/tax-engine";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import {
  APPROVAL_GATED_PURCHASE_ORDER_STATUSES,
  CLOSED_PURCHASE_ORDER_STATUSES,
  DEFAULT_BILL_PAYMENT_STATUS,
  DEFAULT_PURCHASE_ORDER_STATUS,
  PURCHASE_ORDER_MACHINE,
  RECEIVABLE_PURCHASE_ORDER_STATUSES,
  type PaymentMethod,
  type PaymentStatus,
  type PurchaseOrderKind,
  type PurchaseOrderStatus,
  type OrderSourceType,
} from "../../../src/shared/vocabularies";
import { hasStatus } from "../../../src/shared/vocabulary";
import { assertStatusChange } from "../lib/status-change";
import { toOptionalString } from "../lib/normalize";
import { dateInTimeZone } from "../../../src/shared/business-dates";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { bringPaidTo, lastMethod, movePayments, paidSums, paidTarget, paymentViews, recordPayment, removePayment, snapshotPayments, type PaidRecord } from "../local/payments";
import { isLowStock, moveStock, supplierLink, supplierPrices } from "../local/stock";
import {
  inventoryItems,
  inventoryItemSuppliers,
  inventoryStockMovements,
  inventorySuppliers,
  purchaseOrderItems,
  purchaseOrderReceiptItems,
  purchaseOrderReceipts,
  purchaseOrders,
  createStamp,
} from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { optionalLocation, resolveLocation } from "./locations";
import { readSettings, taxLine } from "../local/business-settings";
import { applyTrackedIncrease, itemTrackingMode, requestedDetail } from "../local/stock";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import {
  assertOwnLines,
  assertVersion,
  findByPublicId,
  findForUpsert,
  findLive,
  lineIdsOnce,
  requireRecord,
  softDelete,
  updateVersioned,
  type HistoryCtx,
  recordNotFound,
  asEntered,
} from "../local/entity-store";
import { searchKey } from "../../../src/shared/search";

type Order = typeof purchaseOrders.$inferSelect;
type OrderItem = typeof purchaseOrderItems.$inferSelect;
type Item = typeof inventoryItems.$inferSelect;
type Receipt = typeof purchaseOrderReceipts.$inferSelect;

type BusinessSettings = Awaited<ReturnType<typeof readSettings>>;

/** The business day a moment fell on: a record's date when it names none. */
const businessDay = (ms: number, settings: Pick<BusinessSettings, "timeZone">) => dateInTimeZone(settings.timeZone, ms);

/**
 * What every read of a purchase order or expense says about it (the order's
 * own response and the Expenses tab's rows): its date (the order date, else
 * the business day it was made), its currency (its own, else the business's),
 * and what is paid of it.
 */
export function orderReadModel(order: Order, settings: Pick<BusinessSettings, "timeZone" | "currency">) {
  return {
    date: order.orderDate ?? businessDay(order.createdAt, settings),
    currency: normalizeCurrencyCode(order.currency) ?? settings.currency,
    paymentStatus: order.paymentStatus,
    paidAmount: order.paidAmount ?? 0,
  };
}

/** The order as its payments are counted against it. */
const paidOrder = (order: Pick<Order, "publicId" | "totalAmount" | "currency">): PaidRecord => ({
  kind: "purchase_order", publicId: order.publicId, total: order.totalAmount ?? 0, currency: order.currency,
});
// Rounded as the money() and quantity() columns store them, so totals add up the stored values.
const finite = (v: unknown, f: number) => (Number.isFinite(Number(v)) ? Number(v) : f);
const money = (v: unknown, currency: string | null | undefined, f = 0) => roundMoney(finite(v, f), currency);
const qty = (v: unknown, f = 0) => roundQuantity(finite(v, f));

async function mapOrderItem(db: Db, item: OrderItem) {
  const inv = item.inventoryItemId ? await findLive(db, inventoryItems, item.inventoryItemId) : null;
  return {
    id: item.publicId,
    itemId: inv?.publicId ?? "",
    sku: inv?.sku ?? undefined,
    itemName: inv?.name ?? undefined,
    // Receiving a serial- or lot-tracked item takes its serials or lots.
    trackingMode: inv ? itemTrackingMode(inv) : null,
    description: item.description ?? undefined,
    quantityOrdered: item.quantityOrdered ?? 0,
    quantityReceived: item.quantityReceived ?? 0,
    unitPrice: item.unitPrice ?? 0,
    discountPercent: item.discountPercent ?? 0,
    lineTotal: item.lineTotal,
    taxGroupId: item.taxGroupId ?? null,
    netAmount: item.netAmount,
    taxAmount: item.taxAmount,
    taxes: (item.taxes as LineTax[] | null) ?? [],
    notes: item.notes ?? undefined,
  };
}

async function mapReceipt(db: Db, receipt: Receipt, settings: BusinessSettings) {
  const items = (
    await db.select().from(purchaseOrderReceiptItems)
      .where(eq(purchaseOrderReceiptItems.receiptId, receipt.publicId))
  ).filter((r) => r.deletedAt == null);
  return {
    id: receipt.publicId,
    receivedDate: receipt.receiptDate ?? businessDay(receipt.receivedAt ?? receipt.createdAt, settings),
    notes: receipt.notes ?? undefined,
    createdAt: receipt.createdAt,
    items: items.map((ri) => ({
      itemId: ri.inventoryItemId, // already a publicId (FK convention)
      quantityReceived: ri.quantityReceived ?? 0,
      notes: ri.notes ?? undefined,
    })),
  };
}

/** An order's lines, in the order they were entered. */
const liveOrderItems = (db: Db, orderId: string) =>
  db.select().from(purchaseOrderItems)
    .where(and(eq(purchaseOrderItems.purchaseOrderId, orderId), isNull(purchaseOrderItems.deletedAt)))
    .orderBy(asEntered);

/** How much of each inventory item the open purchase orders, drafts included, still bring in. */
async function quantitiesOnOrder(db: Db): Promise<Map<string, number>> {
  const lines = await db
    .select({ itemId: purchaseOrderItems.inventoryItemId, ordered: purchaseOrderItems.quantityOrdered, received: purchaseOrderItems.quantityReceived })
    .from(purchaseOrderItems)
    .innerJoin(purchaseOrders, eq(purchaseOrders.publicId, purchaseOrderItems.purchaseOrderId))
    .where(and(isNull(purchaseOrderItems.deletedAt), isNull(purchaseOrders.deletedAt), notInArray(purchaseOrders.status, [...CLOSED_PURCHASE_ORDER_STATUSES])));
  const totals = new Map<string, number>();
  for (const { itemId, ordered, received } of lines) {
    if (itemId) totals.set(itemId, qty((totals.get(itemId) ?? 0) + Math.max(0, (ordered ?? 0) - (received ?? 0))));
  }
  return totals;
}

async function mapPurchaseOrder(
  db: Db,
  order: Order,
  opts?: { includeItems?: boolean; includeReceipts?: boolean; settings?: BusinessSettings },
) {
  const settings = opts?.settings ?? (await readSettings(db));
  const read = orderReadModel(order, settings);
  const supplier = order.supplierId ? await findLive(db, inventorySuppliers, order.supplierId) : null;
  const allItems = await liveOrderItems(db, order.publicId);

  const items = opts?.includeItems
    ? await Promise.all(allItems.map((i) => mapOrderItem(db, i)))
    : undefined;

  const receipts = opts?.includeReceipts
    ? await Promise.all(
        (
          await db.select().from(purchaseOrderReceipts)
            .where(eq(purchaseOrderReceipts.purchaseOrderId, order.publicId))
        )
          .filter((r) => r.deletedAt == null)
          .sort((l, r) => (r.receivedAt ?? r.createdAt) - (l.receivedAt ?? l.createdAt))
          .map((r) => mapReceipt(db, r, settings)),
      )
    : undefined;

  return {
    id: order.publicId,
    kind: order.kind,
    supplierId: supplier ? supplier.publicId : "",
    locationId: order.locationId ?? null,
    supplierName: supplier?.name ?? undefined,
    supplierEmail: supplier?.email ?? undefined,
    supplierPhone: supplier?.phone ?? undefined,
    status: order.status,
    orderDate: read.date,
    expectedDate: order.expectedDeliveryDate ?? undefined,
    receivedDate: order.receivedDate ?? undefined,
    subtotal: order.subtotal ?? 0,
    taxAmount: order.taxAmount ?? 0,
    shippingCost: order.shippingCost ?? 0,
    discountAmount: order.discountAmount ?? 0,
    total: order.totalAmount ?? 0,
    paidAmount: read.paidAmount,
    payments: paymentViews(db, "purchase_order", order.publicId).get(order.publicId) ?? [],
    currency: read.currency,
    paymentStatus: read.paymentStatus,
    paymentMethod: order.paymentMethod ?? undefined,
    paymentReference: order.paymentReference ?? undefined,
    shippingAddress: order.shippingAddress ?? undefined,
    notes: order.notes ?? undefined,
    internalNotes: order.internalNotes ?? undefined,
    sourceType: order.sourceType ?? undefined,
    approvedAt: order.approvedAt ?? undefined,
    needsApproval: orderNeedsApproval(order, settings.procurement.poApprovalThreshold),
    version: order.version,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    itemCount: allItems.length,
    items,
    receipts,
  };
}

/**
 * Whether the lines and charges an edit sends are the ones the order has: a
 * whole order sent back with a new note changes neither. A line's field left
 * out is no change.
 */
function sameAmounts(order: Order, lines: OrderItem[], args: Record<string, any>, currency: string) {
  const sameCharge = (sent: unknown, stored: number | null) => sent === undefined || money(sent ?? 0, currency, 0) === money(stored ?? 0, currency, 0);
  const sameText = (sent: unknown, stored: string | null) => sent === undefined || toOptionalString(sent) === stored;
  if ((order.currency ?? currency) !== currency || !sameCharge(args.shippingCost, order.shippingCost) || !sameCharge(args.discountAmount, order.discountAmount)) return false;
  const sent: Array<Record<string, any>> = args.items ?? [];
  if (sent.length === 0) return true;
  const stored = new Map(lines.map((line) => [line.publicId, line]));
  return sent.length === lines.length && sent.every((item) => {
    const line = stored.get(normalizePublicId(String(item.id ?? "")));
    return line !== undefined
      && normalizePublicId(String(item.itemId)) === line.inventoryItemId
      && qty(item.quantityOrdered, 0) === line.quantityOrdered
      && sameCharge(item.unitPrice ?? undefined, line.unitPrice)
      && (item.discountPercent == null || roundTo(finite(item.discountPercent, 0), 2) === (line.discountPercent ?? 0))
      && (item.taxGroupId == null || item.taxGroupId === line.taxGroupId)
      && sameText(item.description, line.description)
      && sameText(item.notes, line.notes);
  });
}

/** Refuses an edit that takes a line with received goods off the order, gives it another item, or orders less than came in. */
async function assertKeepsReceived(db: Db, existing: OrderItem[], items: Array<Record<string, any>>) {
  const sent = new Map(items.filter((item) => item.id).map((item) => [normalizePublicId(String(item.id)), item]));
  for (const line of existing) {
    const received = line.quantityReceived ?? 0;
    const next = sent.get(line.publicId);
    if (received <= 0 || (!next && line.deletedAt != null)) continue;
    if (next && normalizePublicId(String(next.itemId)) === line.inventoryItemId && qty(next.quantityOrdered, 0) >= received) continue;
    const item = await findByPublicId(db, inventoryItems, line.inventoryItemId);
    throw new HttpError(409, 'Already received of "{{item}}": {{received}}. The line cannot be removed or order less', { received, item: item?.name ?? line.inventoryItemId });
  }
}

/** Whether nothing the order asks for is still to come. */
const allReceived = async (db: Db, orderId: string) =>
  (await liveOrderItems(db, orderId)).every((item) => (item.quantityReceived ?? 0) >= (item.quantityOrdered ?? 0));

/**
 * Rewrites the order's lines. Each runs through the tax engine: its group is
 * the line's, else the inventory item's, else the business default; its price
 * follows the business default for whether catalog prices include tax.
 */
async function replaceOrderItems(
  db: Db,
  order: Order,
  items: Array<Record<string, any>>,
) {
  const now = Date.now();
  await assertOwnLines(db, purchaseOrderItems, purchaseOrderItems.purchaseOrderId, order.publicId, items.map((item) => item.id));
  // Deleted lines too: a line sent again is restored, not duplicated.
  const existing = await db.select().from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.purchaseOrderId, order.publicId));
  await assertKeepsReceived(db, existing, items);
  const existingByPublic = new Map(existing.map((i) => [i.publicId, i]));
  const incoming = new Set(
    items.map((i) => (i.id ? normalizePublicId(String(i.id)) : null)).filter(Boolean) as string[],
  );
  for (const it of existing) {
    if (incoming.has(it.publicId) || it.deletedAt != null) continue;
    await db.update(purchaseOrderItems)
      .set({
        deletedAt: now,
        version: NEXT_VERSION,
        updatedAt: now,
      })
      .where(eq(purchaseOrderItems.id, it.id));
  }

  const { tax: taxSettings, pricesIncludeTax, currency: businessCurrency } = await readSettings(db);
  const currency = order.currency ?? businessCurrency;
  // What a line sent without a price costs: what this supplier charges, else the item's usual cost, both in the business currency.
  const charged = currency === businessCurrency ? supplierPrices(db, order.supplierId) : null;
  const usualPrice = (item: Item) => (charged ? (charged.get(item.publicId) ?? item.costPrice ?? 0) : 0);
  let subtotal = 0;
  let taxAmount = 0;
  let total = 0;
  for (const it of items) {
    const inv = await findLive(db, inventoryItems, String(it.itemId));
    if (!inv) throw recordNotFound("inventory_item", it.itemId);
    const quantityOrdered = qty(it.quantityOrdered, 0);
    const stored = it.id ? existingByPublic.get(normalizePublicId(String(it.id))) : undefined;
    const unitPrice = money(it.unitPrice ?? stored?.unitPrice ?? usualPrice(inv), currency, 0);
    const discountPercent = roundTo(finite(it.discountPercent ?? 0, 0), 2);
    const amount = percentLineAmount(quantityOrdered, unitPrice, discountPercent, currency);
    const { gross, ...taxed } = taxLine(taxSettings, { amount, pricesIncludeTax, currency, groups: [it.taxGroupId, inv.taxGroupId] });
    subtotal += taxed.netAmount;
    taxAmount += taxed.taxAmount;
    total += gross;

    const publicId = it.id
      ? normalizePublicId(String(it.id))
      : allocatePublicId(db, "purchaseOrderItems");
    const payload = {
      description: toOptionalString(it.description),
      quantityOrdered,
      unitPrice,
      discountPercent,
      lineTotal: gross,
      ...taxed,
      notes: toOptionalString(it.notes),
    };
    const found = existingByPublic.get(publicId);
    if (found) {
      // An edit keeps what was already received, so it can never be received again.
      const received = found.quantityReceived ?? 0;
      await db.update(purchaseOrderItems).set({
        ...payload,
        status: received <= 0 ? "pending" : received >= quantityOrdered ? "received" : "partial",
        inventoryItemId: inv.publicId,
        deletedAt: null,
        version: NEXT_VERSION,
        updatedAt: now,
      }).where(eq(purchaseOrderItems.id, found.id));
    } else {
      await db.insert(purchaseOrderItems).values({
        publicId,
        purchaseOrderId: order.publicId,
        inventoryItemId: inv.publicId,
        ...createStamp(now),
        ...payload,
        quantityReceived: 0,
        status: "pending",
      });
    }
  }
  // A document's totals are the sums of its rounded lines.
  return { subtotal: money(subtotal, currency, 0), taxAmount: money(taxAmount, currency, 0), total: money(total, currency, 0) };
}

export const listPurchaseOrders = defineHandler("purchaseOrders.listPurchaseOrders", async ({ db, args }) => {
  // A whole list: every live order unless the caller asks for fewer (the procurement totals count them all).
  const limit = args.limit;
  const q = searchKey(args.q ?? "");
  const supplier = args.supplierId ? await findLive(db, inventorySuppliers, args.supplierId) : null;

  let orders = (await db.select().from(purchaseOrders)).filter((o) => o.deletedAt == null);
  if (supplier) orders = orders.filter((o) => o.supplierId === supplier.publicId);
  if (args.status) orders = orders.filter((o) => o.status === args.status);
  if (args.from) orders = orders.filter((o) => (o.orderDate ?? "") >= String(args.from));
  if (args.to) orders = orders.filter((o) => (o.orderDate ?? "") <= String(args.to));
  if (q) {
    const sups = new Map(
      (await db.select().from(inventorySuppliers))
        .map((s) => [s.publicId, s]),
    );
    orders = orders.filter((o) =>
      searchKey([o.publicId, sups.get(o.supplierId ?? "")?.name].filter(Boolean).join(" ")).includes(q),
    );
  }
  const settings = await readSettings(db);
  return Promise.all(
    orders
      .sort((l, r) =>
        (r.orderDate ?? "").localeCompare(l.orderDate ?? "") ||
        r.updatedAt - l.updatedAt ||
        r.publicId.localeCompare(l.publicId),
      )
      .slice(0, limit)
      .map((o) => mapPurchaseOrder(db, o, { settings })),
  );
});

const getPurchaseOrder = defineHandler("purchaseOrders.getPurchaseOrder", async ({ db, args }) => {
  const order = await findLive(db, purchaseOrders, String(args.id));
  if (!order) return null;
  return mapPurchaseOrder(db, order, {
    includeItems: true,
    includeReceipts: true,
  });
});

/** A new purchase order (kind `order`, made of its lines) or expense (kind `expense`, made of its amount). */
export type NewPurchaseOrder = {
  /** The id the caller proposed; one is allocated otherwise. */
  publicId?: string | null;
  kind: PurchaseOrderKind;
  /** A live supplier's id. Only an expense may have none (a recurring expense posted without one): it stores "". */
  supplierId: string | null;
  /** The location asked for, else `inheritedLocationId`, else the default (`resolveLocation`). */
  locationId?: unknown;
  inheritedLocationId?: string | null;
  status?: PurchaseOrderStatus;
  orderDate: string;
  expectedDate?: string | null;
  notes?: string | null;
  internalNotes?: string | null;
  /** What made the order by itself; the window words it. */
  sourceType?: OrderSourceType;
  paymentStatus?: PaymentStatus | null;
  paidAmount?: number | null;
  paymentMethod?: PaymentMethod | null;
  paymentReference?: string | null;
  shippingAddress?: string | null;
  shippingCost?: number;
  discountAmount?: number;
  currency?: string | null;
  /** An order's lines. */
  items?: Array<Record<string, any>> | null;
  /** An expense's amount. */
  amount?: number;
};

/**
 * Creates a purchase order or expense and logs it to History: the one writer
 * of a new purchase_orders row (the order form, replenishment drafts and
 * recurring expenses). Applies the supplier, location, status and approval
 * rules, and works out the totals from the lines or the amount.
 */
export async function createPurchaseOrder(ctx: HistoryCtx, input: NewPurchaseOrder): Promise<Order> {
  const tx = ctx.db;
  let supplierId = "";
  if (input.supplierId != null || input.kind !== "expense") {
    const supplier = await findLive(tx, inventorySuppliers, String(input.supplierId));
    if (!supplier) throw recordNotFound("inventory_supplier");
    supplierId = supplier.publicId;
  }
  const publicId = input.publicId ? normalizePublicId(input.publicId) : allocatePublicId(tx, "purchaseOrders");
  if (input.publicId && (await findByPublicId(tx, purchaseOrders, publicId))) throw new HttpError(409, "Purchase order ID already exists");
  const status = input.status ?? DEFAULT_PURCHASE_ORDER_STATUS;
  const currency = normalizeCurrencyCode(input.currency) ?? (await readSettings(tx)).currency;
  const shippingCost = money(input.shippingCost, currency, 0);
  const discountAmount = money(input.discountAmount, currency, 0);
  const now = Date.now();
  await tx.insert(purchaseOrders).values({
    publicId,
    supplierId,
    kind: input.kind,
    status,
    locationId: await resolveLocation(tx, input.locationId, input.inheritedLocationId),
    orderDate: input.orderDate,
    expectedDeliveryDate: input.expectedDate ?? null,
    notes: input.notes ?? null,
    internalNotes: input.internalNotes ?? null,
    sourceType: input.sourceType ?? null,
    paymentStatus: DEFAULT_BILL_PAYMENT_STATUS,
    paidAmount: 0,
    paymentMethod: input.paymentMethod ?? null,
    paymentReference: input.paymentReference ?? null,
    shippingAddress: input.shippingAddress ?? null,
    shippingCost,
    discountAmount,
    currency,
    subtotal: 0,
    taxAmount: 0,
    totalAmount: 0,
    ...createStamp(now),
  });
  const order = (await findLive(tx, purchaseOrders, publicId))!;
  const expenseAmount = money(input.amount, currency, 0);
  const totals = input.kind === "expense"
    ? { subtotal: expenseAmount, taxAmount: 0, total: expenseAmount }
    : await replaceOrderItems(tx, order, input.items ?? []);
  const total = money(totals.total + shippingCost - discountAmount, currency, 0);
  await assertOrderStatusChange(tx, null, status, total);
  const record: PaidRecord = { kind: "purchase_order", publicId, total, currency };
  bringPaidTo(tx, record, paidTarget(input, total, currency) ?? 0, { paidOn: input.orderDate, paymentMethod: input.paymentMethod ?? null, reference: input.paymentReference ?? null });
  const created = await updateVersioned(tx, purchaseOrders, order, undefined, {
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    totalAmount: total,
    ...paidSums(tx, record, input.paymentStatus ?? DEFAULT_BILL_PAYMENT_STATUS),
  });
  await logEntityActivity(ctx, { action: "create", entityType: "purchase_order", before: null, after: { ...created, payments: snapshotPayments(tx, record) } });
  return created;
}

const upsertPurchaseOrder = defineHandler("purchaseOrders.upsertPurchaseOrder", async ({ pool, session, args }) => {
  const hasLineItems = Array.isArray(args.items) && args.items.length > 0;
  const rawSubtotal = typeof args.subtotal === "number" ? args.subtotal : null;

  if (!args.id && !args.supplierId) throw new HttpError(400, "Supplier is required");
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findForUpsert(tx, purchaseOrders, args.id, expectedVersion) : null;
      const currency =
        (args.currency !== undefined ? normalizeCurrencyCode(args.currency) : null) ??
        existing?.currency ??
        (await readSettings(tx)).currency;
      const subtotal = rawSubtotal == null ? null : money(rawSubtotal, currency, 0);
      // The kind is fixed on create: an order is its lines, an expense its amount (the subtotal).
      const kind: PurchaseOrderKind = existing?.kind ?? args.kind ?? "order";
      if (kind === "expense" && hasLineItems) throw new HttpError(400, "An expense has no lines");
      // An edit that sends no list keeps the lines; an order never has none.
      if (kind === "order" && !hasLineItems && (!existing || Array.isArray(args.items))) throw new HttpError(400, "At least one item is required");
      if (!existing && kind === "expense" && !(subtotal! > 0)) throw new HttpError(400, "An expense needs an amount");

      if (!existing) {
        const created = await createPurchaseOrder({ db: tx, session, args }, {
          publicId: args.id || null,
          kind,
          supplierId: String(args.supplierId),
          locationId: args.locationId,
          status: args.status ?? DEFAULT_PURCHASE_ORDER_STATUS,
          orderDate: toOptionalString(args.orderDate) ?? session.today,
          expectedDate: toOptionalString(args.expectedDate),
          notes: toOptionalString(args.notes),
          internalNotes: toOptionalString(args.internalNotes),
          paymentStatus: args.paymentStatus,
          paidAmount: args.paidAmount,
          paymentMethod: args.paymentMethod ?? null,
          paymentReference: toOptionalString(args.paymentReference),
          shippingAddress: toOptionalString(args.shippingAddress),
          shippingCost: money(args.shippingCost, currency, 0),
          discountAmount: money(args.discountAmount, currency, 0),
          currency,
          items: args.items,
          amount: subtotal ?? 0,
        });
        return { result: await mapPurchaseOrder(tx, created, { includeItems: true, includeReceipts: true }) };
      }

      // What was ordered and what it costs are fixed once an order is received, cancelled or closed; its header and payment can still change.
      const fixed = kind === "order" && hasStatus(CLOSED_PURCHASE_ORDER_STATUSES, existing.status);
      if (fixed && !sameAmounts(existing, await liveOrderItems(tx, existing.publicId), args, currency)) {
        throw new HttpError(409, "This record is closed and cannot be edited");
      }
      const editsLines = hasLineItems && !fixed;

      // An edit logs the payments it may change, and the lines when it changes them, so its undo puts them back with the totals.
      const logged = async (order: Order) => ({
        ...order,
        payments: snapshotPayments(tx, paidOrder(order)),
        ...(editsLines ? { items: await liveOrderItems(tx, order.publicId) } : {}),
      });
      const before = await logged(existing);
      const set: Record<string, any> = {};
      if (args.status != null) set.status = args.status;
      if (args.orderDate !== undefined) set.orderDate = toOptionalString(args.orderDate);
      if (args.expectedDate !== undefined) {
        set.expectedDeliveryDate = toOptionalString(args.expectedDate);
      }
      if (args.shippingCost !== undefined) set.shippingCost = money(args.shippingCost, currency, 0);
      if (args.discountAmount !== undefined) {
        set.discountAmount = money(args.discountAmount, currency, 0);
      }
      if (args.currency !== undefined) {
        const normalized = normalizeCurrencyCode(args.currency);
        if (normalized) set.currency = normalized;
      }
      if (args.paymentMethod !== undefined) {
        set.paymentMethod = args.paymentMethod ?? null;
      }
      if (args.paymentReference !== undefined) {
        set.paymentReference = toOptionalString(args.paymentReference);
      }
      if (args.shippingAddress !== undefined) {
        set.shippingAddress = toOptionalString(args.shippingAddress);
      }
      const locationId = await optionalLocation(tx, args.locationId);
      if (locationId) set.locationId = locationId;
      if (args.notes !== undefined) set.notes = toOptionalString(args.notes);
      if (args.internalNotes !== undefined) {
        set.internalNotes = toOptionalString(args.internalNotes);
      }
      if (args.supplierId !== undefined) {
        const supplier = await findLive(tx, inventorySuppliers, String(args.supplierId));
        if (!supplier) throw recordNotFound("inventory_supplier");
        set.supplierId = supplier.publicId;
      }
      const shippingCost = args.shippingCost !== undefined
        ? money(args.shippingCost, currency, 0)
        : money(existing.shippingCost, currency, 0);
      const discountAmount = args.discountAmount !== undefined
        ? money(args.discountAmount, currency, 0)
        : money(existing.discountAmount, currency, 0);
      if (kind === "expense" && subtotal != null) {
        set.subtotal = subtotal;
        set.taxAmount = 0;
        set.totalAmount = money(subtotal + shippingCost - discountAmount, currency, 0);
      }
      if (editsLines) {
        const totals = await replaceOrderItems(
          tx,
          { ...existing, currency, supplierId: set.supplierId ?? existing.supplierId },
          args.items ?? [],
        );
        set.subtotal = totals.subtotal;
        set.taxAmount = totals.taxAmount;
        set.totalAmount = money(totals.total + shippingCost - discountAmount, currency, 0);
        // Lowered to what came in, a partly received order waits for nothing more: it is received, once it is approved.
        if (
          (set.status ?? existing.status) === "partial" && existing.status === "partial" &&
          (await allReceived(tx, existing.publicId)) &&
          !orderNeedsApproval({ ...existing, totalAmount: set.totalAmount ?? null }, (await readSettings(tx)).procurement.poApprovalThreshold)
        ) {
          set.status = "received";
          set.receivedDate = session.today;
        }
      } else if (set.totalAmount === undefined && (args.shippingCost !== undefined || args.discountAmount !== undefined)) {
        const baseSubtotal = set.subtotal ?? existing.subtotal ?? 0;
        const baseTax = set.taxAmount ?? existing.taxAmount ?? 0;
        set.totalAmount = money(baseSubtotal + baseTax + shippingCost - discountAmount, currency, 0);
      }
      const nextTotal = money(Number(set.totalAmount ?? existing.totalAmount ?? 0), currency, 0);
      if (args.status != null) await assertOrderStatusChange(tx, existing, args.status, nextTotal);
      const record: PaidRecord = { kind: "purchase_order", publicId: existing.publicId, total: nextTotal, currency };
      const method: PaymentMethod | null = args.paymentMethod === undefined ? existing.paymentMethod : (args.paymentMethod ?? null);
      const paid = paidTarget(args, nextTotal, currency, existing);
      const pays = paid !== undefined && paid > (existing.paidAmount ?? 0);
      if (pays && existing.status === "cancelled") throw new HttpError(409, CANCELLED_UNPAID);
      // A method sent with more money is how that money went, not a correction of what was paid before.
      movePayments(tx, record, { from: existing.orderDate, to: set.orderDate ?? existing.orderDate, method: method === existing.paymentMethod || pays ? undefined : method });
      if (paid !== undefined) {
        bringPaidTo(tx, record, paid, { paidOn: session.today, paymentMethod: method, reference: set.paymentReference ?? null });
      }
      Object.assign(set, paidSums(tx, record, args.paymentStatus ?? existing.paymentStatus));
      set.paymentMethod = lastMethod(tx, record, method);
      const updated = await updateVersioned(tx, purchaseOrders, existing, expectedVersion, set);
      if (kind === "order" && !fixed) await recostDeliveries(tx, updated, before.items ?? [], (await readSettings(tx)).currency);
      const result = await mapPurchaseOrder(tx, updated, {
        includeItems: true,
        includeReceipts: true,
      });
      await logEntityActivity(
        { db: tx, session, args },
        {
          action: "update",
          entityType: "purchase_order",
          before,
          after: await logged(updated),
        },
      );
      return {
        result,
      };
    },
  );
});

// Orders at or over the business's approval threshold need an approval before
// they can advance or receive stock; an order done with needs none.
function orderNeedsApproval(order: Pick<Order, "totalAmount" | "approvedAt" | "status">, threshold: number | null): boolean {
  return (
    threshold != null &&
    (order.totalAmount ?? 0) >= threshold &&
    order.approvedAt == null &&
    !CLOSED_PURCHASE_ORDER_STATUSES.includes(order.status as PurchaseOrderStatus)
  );
}

const APPROVAL_REQUIRED = "This purchase order requires approval first";
const CANCELLED_UNPAID = "This order is cancelled, so nothing more is paid for it";

/**
 * A plain status change (the status RPC, or an upsert that names a status):
 * one the machine allows, and for an order at or over the approval threshold
 * not past approval before it is approved. `order` is null for a new order;
 * `totalAmount` is the order's total once this write is saved.
 */
async function assertOrderStatusChange(
  tx: Db,
  order: Order | null,
  next: string,
  totalAmount: number,
) {
  assertStatusChange(PURCHASE_ORDER_MACHINE, order ? order.status : null, next, "purchase order");
  if (
    next !== order?.status &&
    APPROVAL_GATED_PURCHASE_ORDER_STATUSES.includes(next as PurchaseOrderStatus) &&
    orderNeedsApproval({ totalAmount, approvedAt: order?.approvedAt ?? null, status: order?.status ?? DEFAULT_PURCHASE_ORDER_STATUS }, (await readSettings(tx)).procurement.poApprovalThreshold)
  ) {
    throw new HttpError(409, APPROVAL_REQUIRED);
  }
}

const approvePurchaseOrder = defineHandler("purchaseOrders.approvePurchaseOrder", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "purchase_order", expectedVersion);
      if (order.approvedAt == null) {
        // One that waits for no more goods, only for this approval, is received with it.
        const complete = order.status === "partial" && (await allReceived(tx, order.publicId));
        await updateVersioned(tx, purchaseOrders, order, expectedVersion, {
          approvedAt: Date.now(),
          ...(order.status === "draft" || order.status === "pending" ? { status: "approved" } : {}),
          ...(complete ? { status: "received", receivedDate: session.today } : {}),
        });
        const after = (await findLive(tx, purchaseOrders, order.publicId))!;
        const result = await mapPurchaseOrder(tx, after);
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "update",
            entityType: "purchase_order",
            before: order,
            after,
          },
        );
        return { result };
      }
      return { result: await mapPurchaseOrder(tx, order) };
    },
  );
});

const updatePurchaseOrderStatus = defineHandler("purchaseOrders.updatePurchaseOrderStatus", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "purchase_order", expectedVersion);
      assertVersion(order, expectedVersion);
      if (order.status === args.status) return { result: await mapPurchaseOrder(tx, order) };
      await assertOrderStatusChange(tx, order, args.status, order.totalAmount ?? 0);
      const after = await updateVersioned(tx, purchaseOrders, order, expectedVersion, { status: args.status });
      const result = await mapPurchaseOrder(tx, after);
      await logEntityActivity(
        { db: tx, session, args },
        {
          action: "update",
          entityType: "purchase_order",
          before: order,
          after,
        },
      );
      return {
        result,
      };
    },
  );
});

/**
 * What a delivered unit cost: its order line's price after its discount and its share of the order's
 * own, without tax. A line with no price, or in another currency, says nothing of it in the
 * business's, so the item's typed cost stands in.
 */
function deliveredCost(order: Order, line: OrderItem, item: Pick<Item, "costPrice">, currency: string) {
  if ((order.currency ?? currency) !== currency || !line.unitPrice || !line.quantityOrdered) return { unitCost: item.costPrice ?? null, costBasis: null };
  const gross = (order.subtotal ?? 0) + (order.taxAmount ?? 0);
  const afterDiscount = gross > 0 ? Math.max(0, 1 - (order.discountAmount ?? 0) / gross) : 1;
  return { unitCost: ((line.netAmount ?? 0) * afterDiscount) / line.quantityOrdered, costBasis: "net" as const };
}

/**
 * Keeps the price a supplier delivered an item at, after its discount, on their link, for the next
 * order to them. A link made for it is the preferred one only where the item already names them.
 */
async function rememberSupplierPrice(tx: Db, order: Order, line: OrderItem, item: Pick<Item, "publicId" | "primarySupplierId">, currency: string) {
  const costPrice = money((line.unitPrice ?? 0) * (1 - (line.discountPercent ?? 0) / 100), currency);
  if (costPrice <= 0 || (order.currency ?? currency) !== currency) return;
  const link = supplierLink(tx, order.supplierId, item.publicId);
  const now = Date.now();
  if (link) {
    if (link.costPrice !== costPrice) await tx.update(inventoryItemSuppliers).set({ costPrice, version: NEXT_VERSION, updatedAt: now }).where(eq(inventoryItemSuppliers.id, link.id));
  } else if (await findLive(tx, inventorySuppliers, order.supplierId)) {
    await tx.insert(inventoryItemSuppliers).values({
      publicId: allocatePublicId(tx, "inventoryItemSuppliers"), inventoryItemId: item.publicId, supplierId: order.supplierId, costPrice,
      isPrimary: item.primarySupplierId === order.supplierId, ...createStamp(now),
    });
  }
}

/**
 * Lets a correction of a partly received order reach what already came in: its deliveries cost what
 * the order says now. Two lines of one item are left alone: a delivery does not say which it was of.
 */
async function recostDeliveries(tx: Db, order: Order, was: OrderItem[], currency: string) {
  const lines = await liveOrderItems(tx, order.publicId);
  for (const line of lines) {
    if (!line.quantityReceived || lines.filter((one) => one.inventoryItemId === line.inventoryItemId).length > 1) continue;
    const item = await findLive(tx, inventoryItems, line.inventoryItemId);
    if (!item) continue;
    const cost = deliveredCost(order, line, item, currency);
    await tx.update(inventoryStockMovements).set({ ...cost, version: NEXT_VERSION, updatedAt: Date.now() }).where(and(
      eq(inventoryStockMovements.referenceType, "purchase_order"), eq(inventoryStockMovements.referenceId, order.publicId),
      eq(inventoryStockMovements.inventoryItemId, line.inventoryItemId), isNull(inventoryStockMovements.deletedAt),
      // The typed cost of the day it came in stays, unless the order now gives a price.
      cost.costBasis ? undefined : eq(inventoryStockMovements.costBasis, "net"),
    ));
    const before = was.find((one) => one.publicId === line.publicId);
    if (before && (before.unitPrice !== line.unitPrice || before.discountPercent !== line.discountPercent)) await rememberSupplierPrice(tx, order, line, item, currency);
  }
}

/** Runs `change` on the payments of the order or expense a call names, and writes what is then paid on it. */
const changePayments = <Args extends { id: string }>({ pool, session, args }: LocalRpcCtx<Args>, change: (ctx: HistoryCtx, record: PaidRecord, args: Args, order: Order) => Promise<string | void>) =>
  runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "purchase_order", expectedVersion);
      const record = paidOrder(order);
      const paymentId = await change({ db: tx, session, args }, record, args, order);
      const updated = await updateVersioned(tx, purchaseOrders, order, expectedVersion, {
        ...paidSums(tx, record, order.paymentStatus), paymentMethod: lastMethod(tx, record, order.paymentMethod),
      });
      return { result: { ...(await mapPurchaseOrder(tx, updated, { includeItems: true, includeReceipts: true })), ...(paymentId ? { paymentId } : {}) } };
    },
  );

const recordOrderPayment = defineHandler("purchaseOrders.recordPayment", async (call) =>
  changePayments(call, async (ctx, record, args, order) => {
    if (order.status === "cancelled" && !args.paymentId) throw new HttpError(409, CANCELLED_UNPAID);
    return recordPayment(ctx, record, args);
  }));

const deleteOrderPayment = defineHandler("purchaseOrders.deletePayment", async (call) =>
  changePayments(call, (ctx, record, { paymentId }) => removePayment(ctx, record, paymentId)));

const receivePurchaseOrder = defineHandler("purchaseOrders.receivePurchaseOrder", async ({ pool, session, args }) => {
  const inputItems = args.items;
  const received = await runMutation<{ receiptId: string; orderStatus: PurchaseOrderStatus }>({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "purchase_order", expectedVersion);
      if (order.kind !== "order") {
        throw new HttpError(409, "Only purchase orders can receive items");
      }
      if (!RECEIVABLE_PURCHASE_ORDER_STATUSES.includes(order.status as PurchaseOrderStatus)) {
        throw new HttpError(409, "Purchase order cannot receive items in its current status");
      }
      if (orderNeedsApproval(order, (await readSettings(tx)).procurement.poApprovalThreshold)) {
        throw new HttpError(409, APPROVAL_REQUIRED);
      }

      lineIdsOnce(inputItems.map((input: { orderItemId: string }) => input.orderItemId));
      const orderItems = await liveOrderItems(tx, order.publicId);
      const { currency } = await readSettings(tx);
      const byPublic = new Map(orderItems.map((item) => [item.publicId, item]));
      const now = Date.now();

      for (const input of inputItems) {
        const oi = byPublic.get(safeNormalizePublicId(input.orderItemId) ?? "");
        if (!oi) throw recordNotFound("purchase_order_item", input.orderItemId);
        const inv = await findLive(tx, inventoryItems, oi.inventoryItemId);
        if (!inv) throw recordNotFound("inventory_item");
        const receivedSoFar = oi.quantityReceived ?? 0;
        const toReceive = qty(input.quantityReceived, 0);
        const nextReceived = qty(receivedSoFar + toReceive);
        if (nextReceived > (oi.quantityOrdered ?? 0)) {
          throw new HttpError(409, "Order line {{line}} cannot receive more than was ordered", { line: String(input.orderItemId) });
        }
        await tx.update(purchaseOrderItems).set({
          quantityReceived: nextReceived,
          status: nextReceived >= (oi.quantityOrdered ?? 0) ? "received" : "partial",
          notes: toOptionalString(input.notes) ?? oi.notes,
          version: NEXT_VERSION,
          updatedAt: now,
        }).where(eq(purchaseOrderItems.id, oi.id));

        // Unit tracking (strict): receiving a tracked item requires the units'
        // serial numbers / lot allocations on the receive line.
        const trackingDetail = toReceive > 0 && itemTrackingMode(inv)
          ? applyTrackedIncrease(tx, {
              item: inv,
              quantity: toReceive,
              detail: requestedDetail(input),
              sourceType: "purchase_order",
              sourceId: order.publicId,
            })
          : undefined;

        await moveStock(tx, inv, {
          movementType: "in",
          delta: toReceive,
          ...deliveredCost(order, oi, inv, currency),
          referenceType: "purchase_order",
          referenceId: order.publicId,
          notes: toOptionalString(input.notes),
          trackingDetail,
        });
        if (toReceive > 0) await rememberSupplierPrice(tx, order, oi, inv, currency);
      }

      const isComplete = await allReceived(tx, order.publicId);
      const nextStatus = isComplete ? "received" : "partial";
      await updateVersioned(tx, purchaseOrders, order, expectedVersion, {
        status: nextStatus,
        receivedDate: isComplete ? session.today : order.receivedDate,
      });

      const receiptPublicId = allocatePublicId(tx, "purchaseOrderReceipts");
      await tx.insert(purchaseOrderReceipts).values({
        publicId: receiptPublicId,
        purchaseOrderId: order.publicId,
        status: "received",
        receivedAt: now,
        receiptDate: session.today,
        notes: toOptionalString(args.notes),
        ...createStamp(now),
      });
      for (const input of inputItems) {
        const oi = byPublic.get(safeNormalizePublicId(input.orderItemId) ?? "");
        if (!oi) continue;
        await tx.insert(purchaseOrderReceiptItems).values({
          publicId: allocatePublicId(tx, "purchaseOrderReceiptItems"),
          receiptId: receiptPublicId,
          purchaseOrderItemId: oi.publicId,
          inventoryItemId: oi.inventoryItemId,
          quantityReceived: qty(input.quantityReceived, 0),
          notes: toOptionalString(input.notes),
          ...createStamp(now),
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        {
          action: "update",
          entityType: "purchase_order",
          before: order,
          after: await findLive(tx, purchaseOrders, order.publicId),
        },
      );
      return {
        result: { receiptId: receiptPublicId, orderStatus: nextStatus },
      };
    },
  );
  return received;
});

const deletePurchaseOrder = defineHandler("purchaseOrders.deletePurchaseOrder", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await findByPublicId(tx, purchaseOrders, args.id);
      if (!order) throw recordNotFound("purchase_order");
      if (order.deletedAt != null) return { result: { success: true, status: "deleted" } };
      // A draft is deleted, with its lines (cascadeRefs); an order already sent is cancelled instead.
      if (order.status !== "draft") {
        assertStatusChange(PURCHASE_ORDER_MACHINE, order.status, "cancelled", "purchase order");
        const after = await updateVersioned(tx, purchaseOrders, order, expectedVersion, { status: "cancelled" });
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "purchase_order", before: order, after });
        return { result: { success: true, status: "cancelled" } };
      }
      await softDelete({ db: tx, session, args }, purchaseOrders, { id: order.publicId, expectedVersion, entityType: "purchase_order" });
      return { result: { success: true, status: "deleted" } };
    },
  );
});

/**
 * Replenishment: create DRAFT purchase orders from low-stock items,
 * grouped by preferred (primary) supplier. Each line orders `reorderQuantity`,
 * and never less than what brings the item up to its minimum, at its cost
 * price. What open orders still bring in counts as there: an item they bring up
 * to its minimum is left out, so a second run orders nothing twice. Those items
 * and the ones with no primary supplier are reported back. Nothing is
 * received/costed here — the drafts are editable before sending.
 */
const createReplenishmentDraft = defineHandler("purchaseOrders.createReplenishmentDraft", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx }) => {
      const live = (await tx.select().from(inventoryItems)).filter((item) => item.deletedAt == null);
      const named = new Set<string>((args.itemIds ?? []).map((value: string) => normalizePublicId(value)));
      for (const id of named) if (!live.some((item) => item.publicId === id)) throw recordNotFound("inventory_item", id);
      const wanted = named.size ? live.filter((item) => named.has(item.publicId)) : live;
      const lowStock = wanted.filter(isLowStock);
      /** The items the caller named that need no order. */
      const notLow = named.size ? wanted.filter((item) => !isLowStock(item)).map((item) => ({ itemId: item.publicId, itemName: item.name })) : [];

      const incoming = await quantitiesOnOrder(tx);
      /** What the item is short of its minimum once its open orders arrive. */
      const shortOf = (item: (typeof lowStock)[number]) =>
        qty((item.minimumStock ?? 0) - (item.currentStock ?? 0) - (incoming.get(item.publicId) ?? 0));
      const bySupplier = new Map<string, typeof lowStock>();
      const skipped: Array<{ itemId: string; itemName: string }> = [];
      const alreadyOrdered: Array<{ itemId: string; itemName: string; quantityOnOrder: number }> = [];
      for (const item of lowStock) {
        const quantityOnOrder = incoming.get(item.publicId) ?? 0;
        if (quantityOnOrder > 0 && shortOf(item) <= 0) {
          alreadyOrdered.push({ itemId: item.publicId, itemName: item.name, quantityOnOrder });
          continue;
        }
        if (!item.primarySupplierId) {
          skipped.push({ itemId: item.publicId, itemName: item.name });
          continue;
        }
        const group = bySupplier.get(item.primarySupplierId) ?? [];
        group.push(item);
        bySupplier.set(item.primarySupplierId, group);
      }
      const createdOrders: Array<{
        purchaseOrderId: string;
        supplierId: string;
        supplierName: string;
        lineCount: number;
        items: Array<{ itemId: string; itemName: string; quantityOrdered: number }>;
        total: number;
        currency: string | null;
        version: number;
      }> = [];

      for (const [supplierPublicId, group] of bySupplier) {
        const supplier = await findLive(tx, inventorySuppliers, supplierPublicId);
        if (!supplier) {
          for (const item of group) {
            skipped.push({ itemId: item.publicId, itemName: item.name });
          }
          continue;
        }
        const lines = group.map((item) => ({
          itemId: item.publicId,
          // An item at its minimum with no reorder quantity is short of nothing: one is ordered.
          quantityOrdered: Math.max(item.reorderQuantity ?? 0, shortOf(item)) || 1,
          description: item.name,
        }));
        const order = await createPurchaseOrder({ db: tx, session, args }, {
          kind: "order",
          supplierId: supplier.publicId,
          locationId: args.locationId,
          inheritedLocationId: group.find((item) => item.locationId)?.locationId,
          orderDate: session.today,
          sourceType: "auto_replenishment",
          currency: args.currency,
          items: lines,
        });
        createdOrders.push({
          purchaseOrderId: order.publicId,
          supplierId: supplier.publicId,
          supplierName: supplier.name,
          lineCount: lines.length,
          items: lines.map((line) => ({ itemId: line.itemId, itemName: line.description, quantityOrdered: line.quantityOrdered })),
          total: order.totalAmount ?? 0,
          currency: order.currency,
          version: order.version,
        });
      }
      const result = {
        createdOrders,
        ordersCreated: createdOrders.length,
        skipped,
        alreadyOrdered,
        notLow,
      };
      return {
        result,
      };
    },
  );
});

export const purchaseOrderHandlers = {
  "purchaseOrders.listPurchaseOrders": listPurchaseOrders,
  "purchaseOrders.getPurchaseOrder": getPurchaseOrder,
  "purchaseOrders.upsertPurchaseOrder": upsertPurchaseOrder,
  "purchaseOrders.updatePurchaseOrderStatus": updatePurchaseOrderStatus,
  "purchaseOrders.approvePurchaseOrder": approvePurchaseOrder,
  "purchaseOrders.receivePurchaseOrder": receivePurchaseOrder,
  "purchaseOrders.recordPayment": recordOrderPayment,
  "purchaseOrders.deletePayment": deleteOrderPayment,
  "purchaseOrders.deletePurchaseOrder": deletePurchaseOrder,
  "purchaseOrders.createReplenishmentDraft": createReplenishmentDraft,
} satisfies RpcTable<RpcHandler>;
