// Purchase orders on the business file (ADR-0002): orders and their items,
// receipts (partial, full and receive-now), reorder-driven replenishment
// drafts and approval. Only receiving changes stock. Approval has no role
// gate: a business file has none, and its owner approves.
import { and, eq, isNull } from "drizzle-orm";

import type { LineTax } from "../../../src/shared/tax-engine";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { isEnumValue } from "../../../src/shared/vocabulary";
import {
  APPROVAL_GATED_PURCHASE_ORDER_STATUSES,
  PAYMENT_STATUSES,
  PURCHASE_ORDER_MACHINE,
  type PaymentMethod,
  type PaymentStatus,
  type PurchaseOrderKind,
  type PurchaseOrderStatus,
} from "../../../src/shared/vocabularies";
import { assertStatusChange } from "../lib/status-change";
import { iso, toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { isLowStock, moveStock } from "../local/stock";
import {
  inventoryItems,
  inventorySuppliers,
  purchaseOrderItems,
  purchaseOrderReceiptItems,
  purchaseOrderReceipts,
  purchaseOrders,
  roundTo,
} from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { optionalLocation, resolveLocation } from "./locations";
import { readSettings, taxLine } from "../local/business-settings";
import { applyTrackedIncrease, itemTrackingMode, requestedDetail } from "./tracking";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, type HistoryCtx } from "../local/entity-store";

type Order = typeof purchaseOrders.$inferSelect;
type OrderItem = typeof purchaseOrderItems.$inferSelect;
type Receipt = typeof purchaseOrderReceipts.$inferSelect;

const isoDate = (ms?: number | null) => iso(ms).slice(0, 10);
// Rounded as the money() and quantity() columns store them, so totals add up the stored values.
const finite = (v: unknown, f: number) => (Number.isFinite(Number(v)) ? Number(v) : f);
const money = (v: unknown, f = 0) => roundTo(finite(v, f), 2);
const qty = (v: unknown, f = 0) => roundTo(finite(v, f), 3);

/** A stored or sent payment status; none (or an unknown one) is unpaid. */
const paymentStatusOf = (s: unknown): PaymentStatus => (isEnumValue(PAYMENT_STATUSES, s) ? s : "unpaid");
function computePaidAmount(
  status: PaymentStatus,
  totalAmount: number,
  nextPaid: number | null | undefined,
  fallback = 0,
) {
  if (status === "paid") return money(totalAmount, totalAmount);
  if (status === "unpaid") return 0;
  const normalized = money(nextPaid, fallback);
  return Math.max(0, Math.min(money(totalAmount, 0), normalized));
}

// ── mappers ─────────────────────────────────────────────────────────────────

async function mapOrderItem(db: Db, item: OrderItem) {
  const inv = item.inventoryItemId ? await findLive(db, inventoryItems, item.inventoryItemId) : null;
  return {
    id: item.publicId,
    itemId: inv?.publicId ?? "",
    sku: inv?.sku ?? undefined,
    itemName: inv?.itemName ?? undefined,
    // Receiving a serial- or lot-tracked item takes its serials or lots.
    trackingMode: inv ? itemTrackingMode(inv) : null,
    description: item.description ?? undefined,
    quantityOrdered: Number(item.quantityOrdered ?? 0),
    quantityReceived: Number(item.quantityReceived ?? 0),
    unitPrice: Number(item.unitPrice ?? 0),
    discountPercent: Number(item.discountPercent ?? 0),
    lineTotal: Number(item.lineTotal ?? 0),
    taxGroupId: item.taxGroupId ?? null,
    netAmount: Number(item.netAmount ?? item.lineTotal ?? 0),
    taxAmount: Number(item.taxAmount ?? 0),
    taxes: (item.taxes as LineTax[] | null) ?? [],
    notes: item.notes ?? undefined,
  };
}

async function mapReceipt(db: Db, receipt: Receipt) {
  const items = (
    await db.select().from(purchaseOrderReceiptItems)
      .where(eq(purchaseOrderReceiptItems.receiptId, receipt.publicId))
  ).filter((r) => r.deletedAt == null);
  return {
    id: receipt.publicId,
    receivedDate: receipt.receiptDate ?? isoDate(receipt.receivedAt ?? receipt.createdAt),
    notes: receipt.notes ?? undefined,
    createdAt: iso(receipt.createdAt),
    items: items.map((ri) => ({
      itemId: ri.inventoryItemId, // already a publicId (FK convention)
      quantityReceived: Number(ri.quantityReceived ?? 0),
      notes: ri.notes ?? undefined,
    })),
  };
}

async function mapPurchaseOrder(
  db: Db,
  order: Order,
  opts?: { includeItems?: boolean; includeReceipts?: boolean },
) {
  const supplier = order.supplierId ? await findLive(db, inventorySuppliers, order.supplierId) : null;
  const allItems = (
    await db.select().from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.purchaseOrderId, order.publicId))
  ).filter((i) => i.deletedAt == null);

  const items = opts?.includeItems
    ? await Promise.all(
        allItems
          .sort((l, r) => l.publicId.localeCompare(r.publicId))
          .map((i) => mapOrderItem(db, i)),
      )
    : undefined;

  const receipts = opts?.includeReceipts
    ? await Promise.all(
        (
          await db.select().from(purchaseOrderReceipts)
            .where(eq(purchaseOrderReceipts.purchaseOrderId, order.publicId))
        )
          .filter((r) => r.deletedAt == null)
          .sort((l, r) => Number(r.receivedAt ?? r.createdAt) - Number(l.receivedAt ?? l.createdAt))
          .map((r) => mapReceipt(db, r)),
      )
    : undefined;

  return {
    id: order.publicId,
    kind: order.kind,
    supplierId: supplier ? supplier.publicId : "",
    locationId: order.locationId ?? null,
    supplierName: supplier?.companyName ?? undefined,
    supplierEmail: supplier?.email ?? undefined,
    supplierPhone: supplier?.phone ?? undefined,
    status: order.status ?? "draft",
    orderDate: order.orderDate ?? isoDate(order.createdAt),
    expectedDate: order.expectedDeliveryDate ?? undefined,
    receivedDate: order.receivedDate ?? undefined,
    subtotal: Number(order.subtotal ?? 0),
    taxAmount: Number(order.taxAmount ?? 0),
    shippingCost: Number(order.shippingCost ?? 0),
    discountAmount: Number(order.discountAmount ?? 0),
    total: Number(order.totalAmount ?? 0),
    paidAmount: Number(order.paidAmount ?? 0),
    currency: normalizeCurrencyCode(order.currency),
    paymentStatus: order.paymentStatus ?? "unpaid",
    paymentMethod: order.paymentMethod ?? undefined,
    paymentReference: order.paymentReference ?? undefined,
    shippingAddress: order.shippingAddress ?? undefined,
    notes: order.notes ?? undefined,
    internalNotes: order.internalNotes ?? undefined,
    sourceType: order.sourceType ?? undefined,
    approvedAt: order.approvedAt ? iso(order.approvedAt) : undefined,
    version: order.version,
    createdAt: iso(order.createdAt),
    updatedAt: iso(order.updatedAt ?? order.createdAt),
    itemCount: allItems.length,
    items,
    receipts,
  };
}

// ── line-item replace (returns the net, tax and gross sums) ─────────────────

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
  // Deleted lines too: a line sent again is restored, not duplicated.
  const existing = await db.select().from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.purchaseOrderId, order.publicId));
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

  const { tax: taxSettings, taxIncluded: pricesIncludeTax } = await readSettings(db);
  let subtotal = 0;
  let taxAmount = 0;
  let total = 0;
  for (const it of items) {
    const inv = await findLive(db, inventoryItems, String(it.itemId));
    if (!inv) throw new HttpError(404, `Inventory item ${it.itemId} not found`);
    const quantityOrdered = qty(it.quantityOrdered, 0);
    const unitPrice = money(it.unitPrice, 0);
    const discountPercent = money(it.discountPercent ?? 0, 0);
    const amount = money(quantityOrdered * unitPrice * (1 - discountPercent / 100), 0);
    const { gross, ...taxed } = taxLine(taxSettings, amount, pricesIncludeTax, it.taxGroupId, inv.taxGroupId);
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
      const received = Number(found.quantityReceived ?? 0);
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
        createdAt: now,
        ...buildCreateSyncFields({ now }),
        ...payload,
        quantityReceived: 0,
        status: "pending",
      });
    }
  }
  // A document's totals are the sums of its rounded lines.
  return { subtotal: money(subtotal, 0), taxAmount: money(taxAmount, 0), total: money(total, 0) };
}

// ── queries ─────────────────────────────────────────────────────────────────

export const listPurchaseOrders = defineHandler("purchaseOrders.listPurchaseOrders", async ({ db, args }) => {
  const limit = args.limit ?? 200;
  const q = String(args.q ?? "").trim().toLowerCase();
  const supplier = args.supplierId ? await findLive(db, inventorySuppliers, String(args.supplierId)) : null;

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
      [o.publicId, sups.get(o.supplierId ?? "")?.companyName].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  }
  return Promise.all(
    orders
      .sort((l, r) =>
        (r.orderDate ?? "").localeCompare(l.orderDate ?? "") ||
        Number(r.updatedAt ?? r.createdAt) - Number(l.updatedAt ?? l.createdAt) ||
        r.publicId.localeCompare(l.publicId),
      )
      .slice(0, limit)
      .map((o) => mapPurchaseOrder(db, o)),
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

/** Every live expense and order as the Expenses tab and the dashboard list them (not an RPC of its own). */
export const listExpenses = async ({ db }: { db: Db }) => {
  const [orders, suppliers, defaultCurrency] = await Promise.all([
    db.select().from(purchaseOrders),
    db.select().from(inventorySuppliers),
    readSettings(db).then((s) => s.currency),
  ]);
  const supById = new Map(suppliers.filter((s) => s.deletedAt == null).map((s) => [s.publicId, s]));
  const visible = orders.filter((o) => o.deletedAt == null && o.status !== "cancelled");
  return visible
      .sort((l, r) =>
        (r.orderDate ?? isoDate(r.createdAt)).localeCompare(l.orderDate ?? isoDate(l.createdAt)) ||
        Number(r.updatedAt ?? r.createdAt) - Number(l.updatedAt ?? l.createdAt) ||
        r.publicId.localeCompare(l.publicId),
      )
      .map((o) => {
        const amount = Number(o.totalAmount ?? 0);
        const ps = paymentStatusOf(o.paymentStatus);
        return {
          id: o.publicId,
          supplierId: supById.get(o.supplierId ?? "")?.publicId ?? "",
          // An expense's title is its notes; an order has none.
          name: o.kind === "expense" ? o.notes || null : null,
          amount,
          // An expense that names no currency is in the business currency (as in the accountant export).
          currency: normalizeCurrencyCode(o.currency) ?? defaultCurrency,
          paidAmount: computePaidAmount(ps, amount, o.paidAmount ?? undefined, ps === "paid" ? amount : 0),
          status: ps,
          date: o.orderDate ?? isoDate(o.createdAt),
          createdAt: o.createdAt,
          updatedAt: o.updatedAt ?? o.createdAt,
          version: o.version ?? 1,
          kind: o.kind,
          orderStatus: o.status ?? "draft",
        };
      });
};

// ── mutations ───────────────────────────────────────────────────────────────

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
  sourceType?: "auto_replenishment";
  paymentStatus?: unknown;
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
    if (!supplier) throw new HttpError(404, "Supplier not found");
    supplierId = supplier.publicId;
  }
  const publicId = input.publicId ? normalizePublicId(input.publicId) : allocatePublicId(tx, "purchaseOrders");
  if (input.publicId && (await findByPublicId(tx, purchaseOrders, publicId))) throw new HttpError(409, "Purchase order ID already exists");
  const paymentStatus = paymentStatusOf(input.paymentStatus);
  const status = input.status ?? "draft";
  const shippingCost = input.shippingCost ?? 0;
  const discountAmount = input.discountAmount ?? 0;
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
    paymentStatus,
    paidAmount: 0,
    paymentMethod: input.paymentMethod ?? null,
    paymentReference: input.paymentReference ?? null,
    shippingAddress: input.shippingAddress ?? null,
    shippingCost,
    discountAmount,
    currency: normalizeCurrencyCode(input.currency) ?? ((await readSettings(tx)).currency),
    subtotal: 0,
    taxAmount: 0,
    totalAmount: 0,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  });
  const order = (await findLive(tx, purchaseOrders, publicId))!;
  const totals = input.kind === "expense"
    ? { subtotal: input.amount ?? 0, taxAmount: 0, total: input.amount ?? 0 }
    : await replaceOrderItems(tx, order, input.items ?? []);
  const total = money(totals.total + shippingCost - discountAmount, 0);
  await assertOrderStatusChange(tx, null, status, total);
  const created = await updateVersioned(tx, purchaseOrders, order, undefined, {
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    totalAmount: total,
    paidAmount: computePaidAmount(paymentStatus, total, input.paidAmount),
  });
  await logEntityActivity(ctx, { action: "create", entityType: "purchase_order", before: null, after: created });
  return created;
}

const upsertPurchaseOrder = defineHandler("purchaseOrders.upsertPurchaseOrder", async ({ pool, session, args }) => {
  const hasLineItems = Array.isArray(args.items) && args.items.length > 0;
  const subtotal = typeof args.subtotal === "number" ? money(args.subtotal, 0) : null;

  if (!args.id && !args.supplierId) throw new HttpError(400, "Supplier is required");
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findForUpsert(tx, purchaseOrders, args.id, expectedVersion) : null;
      // The kind is fixed on create: an order is its lines, an expense its amount (the subtotal).
      const kind: PurchaseOrderKind = existing?.kind ?? args.kind ?? "order";
      if (kind === "expense" && hasLineItems) throw new HttpError(400, "An expense has no lines");
      if (!existing && kind === "order" && !hasLineItems) throw new HttpError(400, "At least one item is required");
      if (!existing && kind === "expense" && !(subtotal! > 0)) throw new HttpError(400, "An expense needs an amount");

      if (!existing) {
        const created = await createPurchaseOrder({ db: tx, session, args }, {
          publicId: args.id ? String(args.id) : null,
          kind,
          supplierId: String(args.supplierId),
          locationId: args.locationId,
          status: args.status ?? "draft",
          orderDate: toOptionalString(args.orderDate) ?? session.today,
          expectedDate: toOptionalString(args.expectedDate),
          notes: toOptionalString(args.notes),
          internalNotes: toOptionalString(args.internalNotes),
          paymentStatus: args.paymentStatus,
          paidAmount: args.paidAmount,
          paymentMethod: args.paymentMethod ?? null,
          paymentReference: toOptionalString(args.paymentReference),
          shippingAddress: toOptionalString(args.shippingAddress),
          shippingCost: money(args.shippingCost, 0),
          discountAmount: money(args.discountAmount, 0),
          currency: args.currency,
          items: args.items,
          amount: subtotal ?? 0,
        });
        return { result: await mapPurchaseOrder(tx, created, { includeItems: true, includeReceipts: true }) };
      }

      const set: Record<string, any> = {};
      if (args.status != null) set.status = args.status;
      if (args.orderDate !== undefined) set.orderDate = toOptionalString(args.orderDate);
      if (args.expectedDate !== undefined) {
        set.expectedDeliveryDate = toOptionalString(args.expectedDate);
      }
      if (args.shippingCost !== undefined) set.shippingCost = money(args.shippingCost, 0);
      if (args.discountAmount !== undefined) {
        set.discountAmount = money(args.discountAmount, 0);
      }
      if (args.currency !== undefined) set.currency = normalizeCurrencyCode(args.currency);
      if (args.paymentStatus !== undefined) set.paymentStatus = args.paymentStatus;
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
        if (!supplier) throw new HttpError(404, "Supplier not found");
        set.supplierId = supplier.publicId;
      }
      const nextPaymentStatus = paymentStatusOf(args.paymentStatus ?? existing.paymentStatus);
      const shippingCost = args.shippingCost !== undefined
        ? money(args.shippingCost, 0)
        : money(existing.shippingCost, 0);
      const discountAmount = args.discountAmount !== undefined
        ? money(args.discountAmount, 0)
        : money(existing.discountAmount, 0);
      if (kind === "expense" && subtotal != null) {
        set.subtotal = subtotal;
        set.taxAmount = 0;
        set.totalAmount = money(subtotal + shippingCost - discountAmount, 0);
      }
      if (hasLineItems) {
        const totals = await replaceOrderItems(
          tx,
          existing,
          args.items ?? [],
        );
        set.subtotal = totals.subtotal;
        set.taxAmount = totals.taxAmount;
        set.totalAmount = money(totals.total + shippingCost - discountAmount, 0);
      }
      const nextTotal = money(Number(set.totalAmount ?? existing.totalAmount ?? 0), 0);
      if (args.status != null) await assertOrderStatusChange(tx, existing, String(args.status), nextTotal);
      set.paidAmount = computePaidAmount(
        nextPaymentStatus,
        nextTotal,
        args.paidAmount,
        Number(existing.paidAmount ?? 0),
      );
      const updated = await updateVersioned(tx, purchaseOrders, existing, expectedVersion, set);
      const result = await mapPurchaseOrder(tx, updated, {
        includeItems: true,
        includeReceipts: true,
      });
      await logEntityActivity(
        { db: tx, session, args },
        {
          action: "update",
          entityType: "purchase_order",
          before: existing,
          after: updated,
        },
      );
      return {
        result,
      };
    },
  );
});

// ── approval workflow: orders at/over the business's threshold need an
//    approval before they can advance or receive stock ─────────────────────

function orderNeedsApproval(order: Pick<Order, "totalAmount" | "approvedAt">, threshold: number | null): boolean {
  return threshold != null && Number(order.totalAmount ?? 0) >= threshold && order.approvedAt == null;
}

const APPROVAL_REQUIRED = "This purchase order requires approval first";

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
  assertStatusChange(PURCHASE_ORDER_MACHINE, order ? (order.status ?? "draft") : null, next, "purchase order");
  if (
    next !== order?.status &&
    APPROVAL_GATED_PURCHASE_ORDER_STATUSES.includes(next as PurchaseOrderStatus) &&
    orderNeedsApproval({ totalAmount, approvedAt: order?.approvedAt ?? null }, (await readSettings(tx)).approvalThreshold)
  ) {
    throw new HttpError(409, APPROVAL_REQUIRED);
  }
}

const approvePurchaseOrder = defineHandler("purchaseOrders.approvePurchaseOrder", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "Purchase order", expectedVersion);
      if (order.approvedAt == null) {
        await updateVersioned(tx, purchaseOrders, order, expectedVersion, {
          approvedAt: Date.now(),
          ...(order.status === "draft" || order.status === "pending" ? { status: "approved" } : {}),
        });
      }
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
      return {
        result,
      };
    },
  );
});

const updatePurchaseOrderStatus = defineHandler("purchaseOrders.updatePurchaseOrderStatus", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "Purchase order", expectedVersion);
      await assertOrderStatusChange(tx, order, String(args.status), Number(order.totalAmount ?? 0));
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

const receivePurchaseOrder = defineHandler("purchaseOrders.receivePurchaseOrder", async ({ pool, session, args }) => {
  const inputItems: any[] = Array.isArray(args.items) ? args.items : [];
  const received = await runMutation<{ receiptId: string; orderStatus: PurchaseOrderStatus }>({ pool, args },
    async ({ tx, expectedVersion }) => {
      const order = await requireRecord(tx, purchaseOrders, args.id, "Purchase order", expectedVersion);
      if (orderNeedsApproval(order, (await readSettings(tx)).approvalThreshold)) {
        throw new HttpError(409, APPROVAL_REQUIRED);
      }

      const existingReceipt = await findLive(tx, purchaseOrderReceipts, args.receiptId);
      if (existingReceipt) {
        if (existingReceipt.purchaseOrderId !== order.publicId) {
          throw new HttpError(409, "Receipt ID belongs to another purchase order");
        }
        return {
          result: {
            receiptId: existingReceipt.publicId,
            orderStatus: order.status ?? "partial",
          },
        };
      }

      if (inputItems.length === 0) {
        throw new HttpError(400, "At least one receipt item is required");
      }
      const receivedOrderItemIds = new Set<string>();
      for (const input of inputItems) {
        const orderItemId = safeNormalizePublicId(input.orderItemId) ??
          String(input.orderItemId);
        if (receivedOrderItemIds.has(orderItemId)) {
          throw new HttpError(400, `Duplicate receipt item ${input.orderItemId}`);
        }
        receivedOrderItemIds.add(orderItemId);
        if (qty(input.quantityReceived, 0) <= 0) {
          throw new HttpError(400, "Received quantity must be greater than zero");
        }
      }

      const orderItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.purchaseOrderId, order.publicId),
          ),
        );
      const byPublic = new Map(orderItems.map((item) => [item.publicId, item]));
      const now = Date.now();

      for (const input of inputItems) {
        const oi = byPublic.get(safeNormalizePublicId(input.orderItemId) ?? "");
        if (!oi) throw new HttpError(404, `Order item ${input.orderItemId} not found`);
        const inv = await findLive(tx, inventoryItems, oi.inventoryItemId);
        if (!inv) throw new HttpError(404, "Inventory item not found");
        const receivedSoFar = Number(oi.quantityReceived ?? 0);
        const toReceive = qty(input.quantityReceived, 0);
        const nextReceived = qty(receivedSoFar + toReceive);
        if (nextReceived > Number(oi.quantityOrdered ?? 0)) {
          throw new HttpError(409, `Cannot receive more than ordered for item ${input.orderItemId}`);
        }
        await tx.update(purchaseOrderItems).set({
          quantityReceived: nextReceived,
          status: nextReceived >= Number(oi.quantityOrdered ?? 0) ? "received" : "partial",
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
          unitCost: inv.costPrice ?? null,
          referenceType: "purchase_order",
          referenceId: order.publicId,
          notes: toOptionalString(input.notes),
          trackingDetail,
        });
      }

      const refreshed = await tx.select().from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.purchaseOrderId, order.publicId),
          ),
        );
      const isComplete = refreshed.every(
        (item) => item.deletedAt != null || Number(item.quantityReceived ?? 0) >= Number(item.quantityOrdered ?? 0),
      );
      const nextStatus = isComplete ? "received" : "partial";
      await updateVersioned(tx, purchaseOrders, order, expectedVersion, {
        status: nextStatus,
        receivedDate: isComplete ? session.today : order.receivedDate,
      });

      const receiptPublicId = args.receiptId
        ? normalizePublicId(String(args.receiptId))
        : allocatePublicId(tx, "purchaseOrderReceipts");
      await tx.insert(purchaseOrderReceipts).values({
        publicId: receiptPublicId,
        purchaseOrderId: order.publicId,
        status: "received",
        receivedAt: now,
        receiptDate: session.today,
        notes: toOptionalString(args.notes),
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
      for (const input of inputItems) {
        const oi = byPublic.get(safeNormalizePublicId(input.orderItemId) ?? "");
        if (!oi) continue;
        const receiptItemPublicId = input.receiptItemId
          ? normalizePublicId(String(input.receiptItemId))
          : allocatePublicId(tx, "purchaseOrderReceiptItems");
        await tx.insert(purchaseOrderReceiptItems).values({
          publicId: receiptItemPublicId,
          receiptId: receiptPublicId,
          purchaseOrderItemId: oi.publicId,
          inventoryItemId: oi.inventoryItemId,
          quantityReceived: qty(input.quantityReceived, 0),
          notes: toOptionalString(input.notes),
          createdAt: now,
          ...buildCreateSyncFields({ now }),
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
      if (!order) throw new HttpError(404, "Purchase order not found");
      if (order.deletedAt != null) return { result: { success: true, status: "deleted" } };
      // A draft is deleted, with its lines (cascadeRefs); an order already sent is cancelled instead.
      if (order.status !== "draft") {
        const after = await updateVersioned(tx, purchaseOrders, order, expectedVersion, { status: "cancelled" });
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "purchase_order", before: order, after });
        return { result: { success: true, status: "cancelled" } };
      }
      const now = Date.now();
      const receipts = await tx.select().from(purchaseOrderReceipts).where(eq(purchaseOrderReceipts.purchaseOrderId, order.publicId));
      for (const receipt of receipts) {
        await tx.update(purchaseOrderReceiptItems)
          .set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now })
          .where(and(eq(purchaseOrderReceiptItems.receiptId, receipt.publicId), isNull(purchaseOrderReceiptItems.deletedAt)));
        await tx.update(purchaseOrderReceipts)
          .set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now })
          .where(and(eq(purchaseOrderReceipts.id, receipt.id), isNull(purchaseOrderReceipts.deletedAt)));
      }
      await softDelete({ db: tx, session, args }, purchaseOrders, { id: order.publicId, expectedVersion, what: "Purchase order", entityType: "purchase_order" });
      return { result: { success: true, status: "deleted" } };
    },
  );
});

/**
 * Replenishment: create DRAFT purchase orders from low-stock items,
 * grouped by preferred (primary) supplier. Each line orders `reorderQuantity`
 * (or the shortfall to minimum, min 1) at the item's cost price. Items with no
 * primary supplier are skipped and reported back. Nothing is received/costed
 * here — the drafts are editable before sending.
 */
const createReplenishmentDraft = defineHandler("purchaseOrders.createReplenishmentDraft", async ({ pool, session, args }) => {
  return await runMutation({ pool, args },
    async ({ tx }) => {
      const candidates = (
        await tx.select().from(inventoryItems)
      ).filter((item) => item.deletedAt == null && isLowStock(item));
      const scoped = Array.isArray(args.itemIds) && args.itemIds.length > 0
        ? new Set(args.itemIds.map((value: unknown) =>
            normalizePublicId(String(value))))
        : null;
      const lowStock = scoped
        ? candidates.filter((item) => scoped.has(item.publicId))
        : candidates;

      const bySupplier = new Map<string, typeof lowStock>();
      const skipped: Array<{ itemId: string; itemName: string }> = [];
      for (const item of lowStock) {
        if (!item.primarySupplierId) {
          skipped.push({ itemId: item.publicId, itemName: item.itemName });
          continue;
        }
        const group = bySupplier.get(item.primarySupplierId) ?? [];
        group.push(item);
        bySupplier.set(item.primarySupplierId, group);
      }
      const createdOrders: Array<{
        purchaseOrderId: string;
        supplierId: string;
        lineCount: number;
      }> = [];

      for (const [supplierPublicId, group] of bySupplier) {
        const supplier = await findLive(tx, inventorySuppliers, supplierPublicId);
        if (!supplier) {
          for (const item of group) {
            skipped.push({ itemId: item.publicId, itemName: item.itemName });
          }
          continue;
        }
        const lines = group.map((item) => {
          const shortfall = Number(item.minimumStock ?? 0) -
            Number(item.currentStock ?? 0);
          return {
            itemId: item.publicId,
            quantityOrdered: Math.max(
              1,
              Number(item.reorderQuantity ?? 0) || shortfall,
            ),
            unitPrice: Number(item.costPrice ?? 0),
            description: item.itemName,
          };
        });
        const { publicId } = await createPurchaseOrder({ db: tx, session, args }, {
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
          purchaseOrderId: publicId,
          supplierId: supplier.publicId,
          lineCount: lines.length,
        });
      }
      const result = {
        createdOrders,
        ordersCreated: createdOrders.length,
        skipped,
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
  "purchaseOrders.deletePurchaseOrder": deletePurchaseOrder,
  "purchaseOrders.createReplenishmentDraft": createReplenishmentDraft,
} satisfies RpcTable<RpcHandler>;
