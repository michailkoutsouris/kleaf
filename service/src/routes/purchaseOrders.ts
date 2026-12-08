// Purchase orders on the business file (ADR-0002): orders and their items,
// receipts (partial, full and receive-now), reorder-driven replenishment
// drafts and approval. Only receiving changes stock. Approval has no role
// gate: a business file has none, and its owner approves.
import { and, eq, isNull } from "drizzle-orm";

import type { LineTax } from "../../../src/shared/tax-engine";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { isEnumValue } from "../../../src/shared/vocabulary";
import {
  ACTIVE_PURCHASE_ORDER_STATUSES,
  APPROVAL_GATED_PURCHASE_ORDER_STATUSES,
  PAYMENT_STATUSES,
  PURCHASE_ORDER_MACHINE,
  type PaymentStatus,
  type PurchaseOrderStatus,
} from "../../../src/shared/vocabularies";
import { assertStatusChange } from "../lib/status-change";
import { toOptionalString } from "../lib/normalize";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { businessToday } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import {
  inventoryItems,
  inventoryStockMovements,
  inventorySuppliers,
  purchaseOrderItems,
  purchaseOrderReceiptItems,
  purchaseOrderReceipts,
  purchaseOrders,
  roundTo,
} from "../local/schema";
import { HttpError } from "../session";
import { inventoryHandlers } from "./inventory";
import { requireLocation, resolveRequiredLocation } from "./locations";
import { readApprovalThreshold, readBusinessCurrency as businessCurrency, readPricesIncludeTax, readTaxSettings, taxLine } from "./settings";
import { supplierHandlers } from "./suppliers";
import { applyTrackedIncrease, itemTrackingMode, requestedDetail } from "./tracking";
import type { LocalRpcHandler as RpcHandler } from "./types";

type Order = typeof purchaseOrders.$inferSelect;
type OrderItem = typeof purchaseOrderItems.$inferSelect;
type Receipt = typeof purchaseOrderReceipts.$inferSelect;

const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();
const isoDate = (ms?: number | null) => iso(ms).slice(0, 10);
// Rounded as the money() and quantity() columns store them, so totals add up the stored values.
const finite = (v: unknown, f: number) => (Number.isFinite(Number(v)) ? Number(v) : f);
const money = (v: unknown, f = 0) => roundTo(finite(v, f), 2);
const qty = (v: unknown, f = 0) => roundTo(finite(v, f), 3);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function publicIdExists(db: Db, table: any, candidate: string) {
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.publicId, candidate)))
    .limit(1);
  return rows.length > 0;
}
const alloc = (db: Db, table: any, name: any) =>
  allocatePublicId(name, (c) => publicIdExists(db, table, c));

async function getSupplier(db: Db, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(inventorySuppliers).where(
    and(eq(inventorySuppliers.publicId, norm)),
  ).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getItem(db: Db, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(inventoryItems).where(
    and(eq(inventoryItems.publicId, norm)),
  ).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getOrder(db: Db, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(purchaseOrders).where(
    and(eq(purchaseOrders.publicId, norm)),
  ).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getReceipt(db: Db, publicId?: string | null) {
  const norm = safeNormalizePublicId(publicId ?? "");
  if (!norm) return null;
  const rows = await db.select().from(purchaseOrderReceipts).where(
    and(eq(purchaseOrderReceipts.publicId, norm)),
  ).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}

/** A stored or sent payment status; none (or an unknown one) is unpaid. */
const paymentStatusOf = (s: unknown): PaymentStatus => (isEnumValue(PAYMENT_STATUSES, s) ? s : "unpaid");
function computePaidAmount(
  status: PaymentStatus,
  totalAmount: number,
  nextPaid: number | undefined,
  fallback = 0,
) {
  if (status === "paid") return money(totalAmount, totalAmount);
  if (status === "unpaid") return 0;
  const normalized = money(nextPaid, fallback);
  return Math.max(0, Math.min(money(totalAmount, 0), normalized));
}

// ── mappers ─────────────────────────────────────────────────────────────────

async function mapOrderItem(db: Db, item: OrderItem) {
  const inv = item.inventoryItemId ? await getItem(db, item.inventoryItemId) : null;
  return {
    id: item.publicId,
    itemId: inv?.publicId ?? "",
    sku: inv?.sku ?? undefined,
    itemName: inv?.itemName ?? undefined,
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
  const supplier = order.supplierId ? await getSupplier(db, order.supplierId) : null;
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
  const existing = await db.select().from(purchaseOrderItems)
    .where(
      and(
        eq(purchaseOrderItems.purchaseOrderId, order.publicId),
      ),
    );
  const existingByPublic = new Map(existing.map((i) => [i.publicId, i]));
  const incoming = new Set(
    items.map((i) => (i.id ? normalizePublicId(String(i.id)) : null)).filter(Boolean) as string[],
  );
  for (const it of existing) {
    if (incoming.has(it.publicId) || it.deletedAt != null) continue;
    await db.update(purchaseOrderItems)
      .set({
        deletedAt: now,
        version: atomicVersionIncrement(purchaseOrderItems.version),
        updatedAt: now,
      })
      .where(eq(purchaseOrderItems.id, it.id));
  }

  const taxSettings = await readTaxSettings(db);
  const pricesIncludeTax = await readPricesIncludeTax(db);
  let subtotal = 0;
  let taxAmount = 0;
  let total = 0;
  for (const it of items) {
    const inv = await getItem(db, String(it.itemId));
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
      : await alloc(db, purchaseOrderItems, "purchaseOrderItems");
    const payload = {
      description: toOptionalString(it.description),
      quantityOrdered,
      unitPrice,
      discountPercent,
      taxRate: null,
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
        version: atomicVersionIncrement(purchaseOrderItems.version),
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

const listPurchaseOrders: RpcHandler = async ({ db, session, args }) => {
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 200)), 1), 500);
  const q = String(args.q ?? "").trim().toLowerCase();
  const supplier = args.supplierId ? await getSupplier(db, String(args.supplierId)) : null;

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
};

const getPurchaseOrder: RpcHandler = async ({ db, session, args }) => {
  const order = await getOrder(db, String(args.id));
  if (!order) return null;
  return mapPurchaseOrder(db, order, {
    includeItems: true,
    includeReceipts: true,
  });
};

export const listExpenses: RpcHandler = async ({ db, session }) => {
  const [orders, suppliers, defaultCurrency] = await Promise.all([
    db.select().from(purchaseOrders),
    db.select().from(inventorySuppliers),
    businessCurrency(db),
  ]);
  const supById = new Map(suppliers.filter((s) => s.deletedAt == null).map((s) => [s.publicId, s]));
  const visible = orders.filter((o) => o.deletedAt == null && o.status !== "cancelled");
  return Promise.all(
    visible
      .sort((l, r) =>
        (r.orderDate ?? isoDate(r.createdAt)).localeCompare(l.orderDate ?? isoDate(l.createdAt)) ||
        Number(r.updatedAt ?? r.createdAt) - Number(l.updatedAt ?? l.createdAt) ||
        r.publicId.localeCompare(l.publicId),
      )
      .map(async (o) => {
        const itemCount = (
          await db.select({ id: purchaseOrderItems.id }).from(purchaseOrderItems)
            .where(eq(purchaseOrderItems.purchaseOrderId, o.publicId))
        ).length;
        const amount = Number(o.totalAmount ?? 0);
        const ps = paymentStatusOf(o.paymentStatus);
        return {
          id: o.publicId,
          supplierId: supById.get(o.supplierId ?? "")?.publicId ?? "",
          // A header-only expense's title (the notes); an order with lines has none.
          name: itemCount > 0 ? null : o.notes || null,
          amount,
          // An expense that names no currency is in the business currency (as in the accountant export).
          currency: normalizeCurrencyCode(o.currency) ?? defaultCurrency,
          paidAmount: computePaidAmount(ps, amount, o.paidAmount ?? undefined, ps === "paid" ? amount : 0),
          status: ps,
          date: o.orderDate ?? isoDate(o.createdAt),
          createdAt: o.createdAt,
          updatedAt: o.updatedAt ?? o.createdAt,
          version: o.version ?? 1,
          hasItemLines: itemCount > 0,
          orderStatus: o.status ?? "draft",
        };
      }),
  );
};

// ── mutations ───────────────────────────────────────────────────────────────

const upsertPurchaseOrder: RpcHandler = async ({ pool, session, args }) => {
  const now = Date.now();
  const hasLineItems = Array.isArray(args.items) && args.items.length > 0;
  const headerOnlySubtotal =
    !hasLineItems && typeof args.subtotal === "number" && args.subtotal > 0 ? money(args.subtotal, 0) : 0;
  const isHeaderOnlyBill = !hasLineItems && headerOnlySubtotal > 0;

  if (!args.id && !args.supplierId) throw new HttpError(400, "Supplier is required");
  if (!args.id && !hasLineItems && !isHeaderOnlyBill) {
    throw new HttpError(400, "At least one item or a subtotal is required");
  }
  return await runMutation(
    {
      pool,
      operationName: "purchaseOrders.upsertPurchaseOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const initial = args.id ? await getOrder(tx, String(args.id)) : null;
      const initialItems = initial
        ? await tx.select().from(purchaseOrderItems).where(
            and(
              eq(purchaseOrderItems.purchaseOrderId, initial.publicId),
            ),
          )
        : [];
      const existing = args.id ? await getOrder(tx, String(args.id)) : null;

      if (!existing) {
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: async () => null,
            safeCurrent: (current) => current,
          });
        }
        const supplier = await getSupplier(tx, String(args.supplierId));
        if (!supplier) throw new HttpError(404, "Supplier not found");
        const publicId = args.id
          ? normalizePublicId(String(args.id))
          : await alloc(tx, purchaseOrders, "purchaseOrders");
        const stableExisting = await getOrder(tx, publicId);
        if (stableExisting) {
          throw new HttpError(409, "Purchase order ID already exists");
        }
        const paymentStatus = paymentStatusOf(args.paymentStatus);
        const status = toOptionalString(args.status) ?? "draft";
        await tx.insert(purchaseOrders).values({
          publicId,
          supplierId: supplier.publicId,
          status,
          locationId: await resolveRequiredLocation(tx, args.locationId),
          orderDate: toOptionalString(args.orderDate) ?? businessToday(session),
          expectedDeliveryDate: toOptionalString(args.expectedDate),
          notes: toOptionalString(args.notes),
          internalNotes: toOptionalString(args.internalNotes),
          paymentStatus,
          paidAmount: 0,
          paymentMethod: toOptionalString(args.paymentMethod),
          paymentReference: toOptionalString(args.paymentReference),
          shippingAddress: toOptionalString(args.shippingAddress),
          shippingCost: money(args.shippingCost, 0),
          discountAmount: money(args.discountAmount, 0),
          currency: normalizeCurrencyCode(args.currency) ?? (await businessCurrency(tx)),
          subtotal: 0,
          taxAmount: 0,
          totalAmount: 0,
          createdAt: now,
          ...buildCreateSyncFields({
            now,
          }),
        });
        const order = (await getOrder(tx, publicId))!;
        const totals = isHeaderOnlyBill
          ? { subtotal: headerOnlySubtotal, taxAmount: 0, total: headerOnlySubtotal }
          : await replaceOrderItems(tx, order, args.items);
        const total = money(
          totals.total + money(args.shippingCost, 0) - money(args.discountAmount, 0),
          0,
        );
        await assertOrderStatusChange(tx, null, status, total);
        await tx.update(purchaseOrders).set({
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: total,
          paidAmount: computePaidAmount(paymentStatus, total, args.paidAmount),
          version: atomicVersionIncrement(purchaseOrders.version),
          updatedAt: now,
        }).where(eq(purchaseOrders.id, order.id));
        const created = (await getOrder(tx, publicId))!;
        const result = await mapPurchaseOrder(tx, created, {
          includeItems: true,
          includeReceipts: true,
        });
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "create",
            entityType: "purchase_order",
            before: null,
            after: created,
          },
        );
        return {
          result,
        };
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
        set.paymentMethod = toOptionalString(args.paymentMethod);
      }
      if (args.paymentReference !== undefined) {
        set.paymentReference = toOptionalString(args.paymentReference);
      }
      if (args.shippingAddress !== undefined) {
        set.shippingAddress = toOptionalString(args.shippingAddress);
      }
      if (args.locationId !== undefined && String(args.locationId).trim() !== "") {
        set.locationId = await requireLocation(tx, args.locationId);
      }
      if (args.notes !== undefined) set.notes = toOptionalString(args.notes);
      if (args.internalNotes !== undefined) {
        set.internalNotes = toOptionalString(args.internalNotes);
      }
      if (args.supplierId !== undefined) {
        const supplier = await getSupplier(tx, String(args.supplierId));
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
      if (!hasLineItems && typeof args.subtotal === "number" && !initialItems.some((i) => i.deletedAt == null)) {
        // A header-only expense: its amount is the subtotal it is saved with.
        set.subtotal = money(args.subtotal, 0);
        set.taxAmount = 0;
        set.totalAmount = money(set.subtotal + shippingCost - discountAmount, 0);
      }
      if (hasLineItems) {
        const totals = await replaceOrderItems(
          tx,
          existing,
          args.items,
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
      const updatedRows = await tx.update(purchaseOrders).set({
        ...set,
        deletedAt: null,
        version: atomicVersionIncrement(purchaseOrders.version),
        updatedAt: now,
      }).where(
        expectedVersion == null
          ? eq(purchaseOrders.id, existing.id)
          : and(
              eq(purchaseOrders.id, existing.id),
              eq(purchaseOrders.version, expectedVersion),
            ),
      ).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: updatedRows,
          expectedVersion,
          loadCurrent: () => getOrder(tx, existing.publicId),
          safeCurrent: (current) => ({
            id: current.publicId,
            status: current.status,
            version: current.version,
            deletedAt: current.deletedAt,
          }),
        });
      }
      const updated = (await getOrder(tx, existing.publicId))!;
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
};

// ── approval workflow (Tier 2): orders at/over the org threshold need an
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
    orderNeedsApproval({ totalAmount, approvedAt: order?.approvedAt ?? null }, await readApprovalThreshold(tx))
  ) {
    throw new HttpError(409, APPROVAL_REQUIRED);
  }
}

const approvePurchaseOrder: RpcHandler = async ({ pool, session, args }) => {
  return await runMutation(
    {
      pool,
      operationName: "purchaseOrders.approvePurchaseOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const order = await getOrder(tx, String(args.id));
      if (!order) throw new HttpError(404, "Purchase order not found");
      if (order.approvedAt == null) {
        const updated = await tx.update(purchaseOrders).set({
          approvedAt: Date.now(),
          ...(order.status === "draft" || order.status === "pending"
            ? { status: "approved" }
            : {}),
          version: atomicVersionIncrement(purchaseOrders.version),
          updatedAt: Date.now(),
        }).where(
          expectedVersion == null
            ? eq(purchaseOrders.id, order.id)
            : and(
                eq(purchaseOrders.id, order.id),
                eq(purchaseOrders.version, expectedVersion),
              ),
        ).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => getOrder(tx, order.publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              status: current.status,
              approvedAt: current.approvedAt,
              version: current.version,
              deletedAt: current.deletedAt,
            }),
          });
        }
      }
      const after = (await getOrder(tx, order.publicId))!;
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
};

const updatePurchaseOrderStatus: RpcHandler = async ({ pool, session, args }) => {
  return await runMutation(
    {
      pool,
      operationName: "purchaseOrders.updatePurchaseOrderStatus",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const order = await getOrder(tx, String(args.id));
      if (!order) throw new HttpError(404, "Purchase order not found");
      await assertOrderStatusChange(tx, order, String(args.status), Number(order.totalAmount ?? 0));
      const updated = await tx.update(purchaseOrders).set({
        status: String(args.status),
        version: atomicVersionIncrement(purchaseOrders.version),
        updatedAt: Date.now(),
      }).where(
        expectedVersion == null
          ? eq(purchaseOrders.id, order.id)
          : and(
              eq(purchaseOrders.id, order.id),
              eq(purchaseOrders.version, expectedVersion),
            ),
      ).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => getOrder(tx, order.publicId),
          safeCurrent: (current) => ({
            id: current.publicId,
            status: current.status,
            version: current.version,
            deletedAt: current.deletedAt,
          }),
        });
      }
      const after = (await getOrder(tx, order.publicId))!;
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
};

const receivePurchaseOrder: RpcHandler = async ({ pool, session, args }) => {
  const inputItems: any[] = Array.isArray(args.items) ? args.items : [];
  const received = await runMutation(
    {
      pool,
      operationName: "purchaseOrders.receivePurchaseOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const initialOrder = await getOrder(tx, String(args.id));
      if (!initialOrder) throw new HttpError(404, "Purchase order not found");
      const initialItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.purchaseOrderId, initialOrder.publicId),
          ),
        );

      const order = await getOrder(tx, initialOrder.publicId);
      if (!order) throw new HttpError(404, "Purchase order not found");
      if (orderNeedsApproval(order, await readApprovalThreshold(tx))) {
        throw new HttpError(409, APPROVAL_REQUIRED);
      }

      const existingReceipt = await getReceipt(tx, args.receiptId);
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
        const inv = await getItem(tx, oi.inventoryItemId);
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
          version: atomicVersionIncrement(purchaseOrderItems.version),
          updatedAt: now,
        }).where(eq(purchaseOrderItems.id, oi.id));

        const stockBefore = Number(inv.currentStock ?? 0);
        const stockAfter = stockBefore + toReceive;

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

        await tx.update(inventoryItems).set({
          currentStock: stockAfter,
          version: atomicVersionIncrement(inventoryItems.version),
          updatedAt: now,
        }).where(eq(inventoryItems.id, inv.id));

        await tx.insert(inventoryStockMovements).values({
          publicId: await alloc(tx, inventoryStockMovements, "inventoryStockMovements"),
          inventoryItemId: inv.publicId,
          movementType: "in",
          quantity: toReceive,
          stockBefore,
          stockAfter,
          unitCost: inv.costPrice ?? null,
          referenceType: "purchase_order",
          referenceId: order.publicId,
          notes: toOptionalString(input.notes) ?? "Purchase order receipt",
          trackingDetail: trackingDetail?.serials || trackingDetail?.lots ? trackingDetail : null,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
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
      const updatedOrder = await tx.update(purchaseOrders).set({
        status: nextStatus,
        receivedDate: isComplete ? businessToday(session) : order.receivedDate,
        version: atomicVersionIncrement(purchaseOrders.version),
        updatedAt: now,
      }).where(
        expectedVersion == null
          ? eq(purchaseOrders.id, order.id)
          : and(
              eq(purchaseOrders.id, order.id),
              eq(purchaseOrders.version, expectedVersion),
            ),
      ).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: updatedOrder,
          expectedVersion,
          loadCurrent: () => getOrder(tx, order.publicId),
          safeCurrent: (current) => ({
            id: current.publicId,
            status: current.status,
            version: current.version,
            deletedAt: current.deletedAt,
          }),
        });
      }

      const receiptPublicId = args.receiptId
        ? normalizePublicId(String(args.receiptId))
        : await alloc(tx, purchaseOrderReceipts, "purchaseOrderReceipts");
      await tx.insert(purchaseOrderReceipts).values({
        publicId: receiptPublicId,
        purchaseOrderId: order.publicId,
        status: "received",
        receivedAt: now,
        receiptDate: businessToday(session),
        notes: toOptionalString(args.notes),
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
      for (const input of inputItems) {
        const oi = byPublic.get(safeNormalizePublicId(input.orderItemId) ?? "");
        if (!oi) continue;
        const receiptItemPublicId = input.receiptItemId
          ? normalizePublicId(String(input.receiptItemId))
          : await alloc(tx, purchaseOrderReceiptItems, "purchaseOrderReceiptItems");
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
          after: await getOrder(tx, order.publicId),
        },
      );
      return {
        result: { receiptId: receiptPublicId, orderStatus: nextStatus },
      };
    },
  );
  return received;
};

const deletePurchaseOrder: RpcHandler = async ({ pool, session, args }) => {
  return await runMutation(
    {
      pool,
      operationName: "purchaseOrders.deletePurchaseOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const initialOrder = await getOrder(tx, String(args.id));
      if (!initialOrder) throw new HttpError(404, "Purchase order not found");
      const [initialItems, initialReceipts] = await Promise.all([
        tx.select().from(purchaseOrderItems).where(
          and(
            eq(purchaseOrderItems.purchaseOrderId, initialOrder.publicId),
          ),
        ),
        tx.select().from(purchaseOrderReceipts).where(
          and(
            eq(purchaseOrderReceipts.purchaseOrderId, initialOrder.publicId),
          ),
        ),
      ]);
      const initialReceiptItems = (
        await Promise.all(initialReceipts.map((receipt) =>
          tx.select().from(purchaseOrderReceiptItems).where(
            and(
              eq(purchaseOrderReceiptItems.receiptId, receipt.publicId),
            ),
          ),
        ))
      ).flat();
      const order = await getOrder(tx, initialOrder.publicId);
      if (!order) throw new HttpError(404, "Purchase order not found");
      if (order.deletedAt != null) {
        return {
          result: { success: true, status: "deleted" },
        };
      }
      const now = Date.now();
      const entityKinds = ["purchaseOrders"];
      let result: { success: true; status: string };

      if (order.status === "draft") {
        for (const receiptItem of initialReceiptItems) {
          await tx.update(purchaseOrderReceiptItems).set({
            deletedAt: now,
            version: atomicVersionIncrement(purchaseOrderReceiptItems.version),
            updatedAt: now,
          }).where(eq(purchaseOrderReceiptItems.id, receiptItem.id));
        }
        for (const receipt of initialReceipts) {
          await tx.update(purchaseOrderReceipts).set({
            deletedAt: now,
            version: atomicVersionIncrement(purchaseOrderReceipts.version),
            updatedAt: now,
          }).where(eq(purchaseOrderReceipts.id, receipt.id));
        }
        for (const item of initialItems) {
          await tx.update(purchaseOrderItems).set({
            deletedAt: now,
            version: atomicVersionIncrement(purchaseOrderItems.version),
            updatedAt: now,
          }).where(eq(purchaseOrderItems.id, item.id));
        }
        const deleted = await tx.update(purchaseOrders).set({
          deletedAt: now,
          version: atomicVersionIncrement(purchaseOrders.version),
          updatedAt: now,
        }).where(
          expectedVersion == null
            ? eq(purchaseOrders.id, order.id)
            : and(
                eq(purchaseOrders.id, order.id),
                eq(purchaseOrders.version, expectedVersion),
              ),
        ).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: () => getOrder(tx, order.publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              status: current.status,
              version: current.version,
              deletedAt: current.deletedAt,
            }),
          });
        }
        entityKinds.push(
          "purchaseOrderItems",
          "purchaseOrderReceipts",
          "purchaseOrderReceiptItems",
        );
        result = { success: true, status: "deleted" };
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "delete",
            entityType: "purchase_order",
            before: order,
            after: null,
          },
        );
      } else {
        const cancelled = await tx.update(purchaseOrders).set({
          status: "cancelled",
          version: atomicVersionIncrement(purchaseOrders.version),
          updatedAt: now,
        }).where(
          expectedVersion == null
            ? eq(purchaseOrders.id, order.id)
            : and(
                eq(purchaseOrders.id, order.id),
                eq(purchaseOrders.version, expectedVersion),
              ),
        ).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: cancelled,
            expectedVersion,
            loadCurrent: () => getOrder(tx, order.publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              status: current.status,
              version: current.version,
              deletedAt: current.deletedAt,
            }),
          });
        }
        result = { success: true, status: "cancelled" };
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "update",
            entityType: "purchase_order",
            before: order,
            after: await getOrder(tx, order.publicId),
          },
        );
      }
      return {
        result,
      };
    },
  );
};

/**
 * Replenishment (Tier 1): create DRAFT purchase orders from low-stock items,
 * grouped by preferred (primary) supplier. Each line orders `reorderQuantity`
 * (or the shortfall to minimum, min 1) at the item's cost price. Items with no
 * primary supplier are skipped and reported back. Nothing is received/costed
 * here — the drafts are editable before sending.
 */
const createReplenishmentDraft: RpcHandler = async ({ pool, session, args }) => {
  return await runMutation(
    {
      pool,
      operationName: "purchaseOrders.createReplenishmentDraft",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      versionPolicy: "not-applicable",
    },
    async ({ tx }) => {
      const candidates = (
        await tx.select().from(inventoryItems)
      ).filter(
        (item) =>
          item.deletedAt == null &&
          item.isActive !== false &&
          item.trackStock !== false &&
          Number(item.currentStock ?? 0) <= Number(item.minimumStock ?? 0),
      );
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
      const now = Date.now();
      const createdOrders: Array<{
        purchaseOrderId: string;
        supplierId: string;
        lineCount: number;
      }> = [];
      const explicitLocation =
        args.locationId != null && String(args.locationId).trim() !== ""
          ? await requireLocation(tx, args.locationId)
          : null;
      let fallbackLocation: string | null = explicitLocation;
      const resolveGroupLocation = async (group: typeof lowStock) => {
        if (explicitLocation) return explicitLocation;
        const fromItem = group.find((item) => item.locationId)?.locationId;
        if (fromItem) return fromItem;
        if (!fallbackLocation) {
          try {
            fallbackLocation = await resolveRequiredLocation(tx, undefined);
          } catch {
            fallbackLocation = candidates.find((item) => item.locationId)?.locationId ?? null;
          }
        }
        if (!fallbackLocation) throw new HttpError(400, "Location is required");
        return fallbackLocation;
      };

      for (const [supplierPublicId, group] of bySupplier) {
        const supplier = await getSupplier(tx, supplierPublicId);
        if (!supplier) {
          for (const item of group) {
            skipped.push({ itemId: item.publicId, itemName: item.itemName });
          }
          continue;
        }
        const publicId = await alloc(tx, purchaseOrders, "purchaseOrders");
        await tx.insert(purchaseOrders).values({
          publicId,
          supplierId: supplier.publicId,
          status: "draft",
          locationId: await resolveGroupLocation(group),
          orderDate: businessToday(session),
          notes: "Auto-replenishment draft",
          paymentStatus: "unpaid",
          paidAmount: 0,
          currency: normalizeCurrencyCode(args.currency) ?? (await businessCurrency(tx)),
          subtotal: 0,
          taxAmount: 0,
          totalAmount: 0,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
        });
        const order = (await getOrder(tx, publicId))!;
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
        const totals = await replaceOrderItems(tx, order, lines);
        await tx.update(purchaseOrders).set({
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.total,
          version: atomicVersionIncrement(purchaseOrders.version),
          updatedAt: now,
        }).where(eq(purchaseOrders.id, order.id));
        const savedOrder = (await getOrder(tx, publicId))!;
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "create",
            entityType: "purchase_order",
            before: null,
            after: savedOrder,
          },
        );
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
};

/** The Suppliers & Orders page: suppliers, orders, optionally items, and its metrics. */
const getProcurementPageData: RpcHandler = async (ctx) => {
  const [suppliers, orders, items] = (await Promise.all([
    supplierHandlers["inventory.listInventorySuppliers"]({ ...ctx, args: {} }),
    listPurchaseOrders({ ...ctx, args: {} }),
    ctx.args.includeInventoryItems === true
      ? inventoryHandlers["inventory.listInventoryItems"]({ ...ctx, args: {} })
      : [],
  ])) as [unknown[], Array<{ status: string; total: number }>, unknown[]];
  const active = orders.filter((o) => (ACTIVE_PURCHASE_ORDER_STATUSES as readonly string[]).includes(o.status));
  return {
    suppliers,
    orders,
    inventoryItems: items,
    metrics: {
      suppliers: suppliers.length,
      activeOrders: active.length,
      receivedOrders: orders.filter((o) => o.status === "received").length,
      pendingValue: money(active.reduce((sum, o) => sum + o.total, 0)),
    },
  };
};

/** The Expenses tab: the suppliers and every live order as an expense, header-only ones by their title. */
const getExpensesPageData: RpcHandler = async (ctx) => {
  const [suppliers, bills] = await Promise.all([
    supplierHandlers["inventory.listInventorySuppliers"]({ ...ctx, args: {} }),
    listExpenses({ ...ctx, args: {} }),
  ]);
  return { suppliers, bills };
};

export const purchaseOrderHandlers: Record<string, RpcHandler> = {
  "pageData.getProcurementPageData": getProcurementPageData,
  "pageData.getExpensesPageData": getExpensesPageData,
  "purchaseOrders.listPurchaseOrders": listPurchaseOrders,
  "purchaseOrders.getPurchaseOrder": getPurchaseOrder,
  "purchaseOrders.upsertPurchaseOrder": upsertPurchaseOrder,
  "purchaseOrders.updatePurchaseOrderStatus": updatePurchaseOrderStatus,
  "purchaseOrders.approvePurchaseOrder": approvePurchaseOrder,
  "purchaseOrders.receivePurchaseOrder": receivePurchaseOrder,
  "purchaseOrders.deletePurchaseOrder": deletePurchaseOrder,
  "purchaseOrders.createReplenishmentDraft": createReplenishmentDraft,
};

export const purchaseOrderMutations = [
  "purchaseOrders.upsertPurchaseOrder",
  "purchaseOrders.updatePurchaseOrderStatus",
  "purchaseOrders.approvePurchaseOrder",
  "purchaseOrders.receivePurchaseOrder",
  "purchaseOrders.deletePurchaseOrder",
  "purchaseOrders.createReplenishmentDraft",
];
