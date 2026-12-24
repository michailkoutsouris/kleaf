// Repair orders on the business file (ADR-0002). Completing an order takes its
// part lines out of stock once (an `out` movement per part, referencing the
// order); invoicing takes nothing out again, except the parts of an order
// invoiced without being completed. Its vehicle check-in entry follows its
// status: open while the order is worked on (./checkInLog.ts followCheckIn).
import { and, eq, isNull } from "drizzle-orm";

import { lineAmount, spreadDiscount } from "../../../src/shared/tax-engine";
import { roundMoney } from "../../../src/shared/rounding";
import { orderLineDiscounts } from "../../../src/shared/sale-lines";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";

import { hasStatus } from "../../../src/shared/vocabulary";
import { acceptanceAfter, DEFAULT_REPAIR_ORDER_STATUS, OPEN_REPAIR_ORDER_STATUSES, REPAIR_ORDER_MACHINE, type PaymentMethod, type RepairOrderStatus, LOCKED_REPAIR_ORDER_STATUSES } from "../../../src/shared/vocabularies";
import { assertEditable, assertStatusChange } from "../lib/status-change";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { otherGoodsIn } from "../local/sale-costs";
import { assertStockAvailable, moveStock } from "../local/stock";
import { customers, inventoryItems, inventoryStockMovements, personnel, productsServices, repairOrderItems, repairOrders, vehicles, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { followCheckIn } from "./checkInLog";
import { optionalLocation, resolveLocation } from "./locations";
import { readSettings, taxInCost, taxLine } from "../local/business-settings";
import { resolveCustomerPrices } from "./priceLists";
import { applyTrackedDecrease, itemTrackingMode } from "../local/stock";
import { recordSale } from "./customerSales";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { assertOwnLines, assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, type HistoryCtx, withId, recordNotFound, asEntered } from "../local/entity-store";
import { DEFAULT_UNIT, type UnitCode } from "../../../src/shared/units";

export type RepairOrder = typeof repairOrders.$inferSelect;
export type RepairOrderItem = typeof repairOrderItems.$inferSelect;
type Customer = typeof customers.$inferSelect;

/** Every status write of an order runs this: its check-in entry follows the status. */
const followOrderCheckIn = async (db: Db, ro: RepairOrder, vehicle?: typeof vehicles.$inferSelect | null) =>
  followCheckIn(db, {
    relatedEntityType: "repair_order",
    relatedId: ro.publicId,
    status: ro.status,
    customerId: ro.customerId,
    vehicle: vehicle !== undefined ? vehicle : ro.vehicleId ? await findLive(db, vehicles, ro.vehicleId) : null,
  });

export async function listLineItems(db: Db, roPublicId: string): Promise<RepairOrderItem[]> {
  return db.select().from(repairOrderItems).where(and(eq(repairOrderItems.repairOrderId, roPublicId), isNull(repairOrderItems.deletedAt))).orderBy(asEntered);
}

async function buildResponse(db: Db, ro: RepairOrder) {
  const items = await listLineItems(db, ro.publicId);
  return { ...withId(ro), items: items.map(withId) };
}

/** The order with its lines, as History keeps it so undoing an edit puts the lines back. */
const withItems = async (db: Db, ro: RepairOrder) => ({ ...ro, items: await listLineItems(db, ro.publicId) });

/**
 * Rewrites the order's lines. Each runs through the tax engine: its group is
 * the line's, else the customer's, else the catalog item's or inventory
 * part's, else the business default; catalog labor lines follow the customer's
 * price list (including its tax-inclusive flag), and parts/free lines follow
 * the business default. The order's own discount is spread over the lines
 * before they are taxed (spreadDiscount), so a line stores what is left of it
 * and its tax on that.
 */
async function replaceLineItems(db: Db, args: {
  roPublicId: string; items: Array<Record<string, any>>; now: number; customer: Customer | null;
  discountAmount: number; currency: string;
}) {
  const { tax: taxSettings } = await readSettings(db);
  const { currency } = args;
  await assertOwnLines(db, repairOrderItems, repairOrderItems.repairOrderId, args.roPublicId, args.items.map((item) => item.id));
  const { prices } = await resolveCustomerPrices(
    db,
    args.customer?.publicId,
    args.items.map((item) => ({
      catalogItemId: item.lineType === "labor" ? item.productServiceId : undefined,
      quantity: item.quantity,
    })),
  );
  const existing = await db.select().from(repairOrderItems).where(and(
    eq(repairOrderItems.repairOrderId, args.roPublicId),
  ));
  const existingByPublic = new Map(existing.map((r) => [r.publicId, r]));
  const nextIds = new Set(args.items.map((i) => (i.id ? normalizePublicId(String(i.id)) : null)).filter(Boolean) as string[]);
  for (const row of existing) {
    if (nextIds.has(row.publicId)) continue;
    if (row.deletedAt != null) continue;
    // Soft-delete like every other line table, so History can see (and restore) removed lines.
    await db.update(repairOrderItems)
      .set({ deletedAt: args.now, version: NEXT_VERSION, updatedAt: args.now })
      .where(eq(repairOrderItems.id, row.id));
  }
  const parts = await Promise.all(
    args.items.map((item) => (item.lineType === "part" && item.inventoryItemId ? findLive(db, inventoryItems, String(item.inventoryItemId)) : null)),
  );
  // A line sent without a price takes the customer's for a catalog item, the selling price for a part.
  const unitPrices = args.items.map((item, index) =>
    roundMoney(Number(item.unitPrice ?? (item.lineType === "part" ? parts[index]?.sellingPrice : prices[index]?.unitPrice) ?? 0), currency),
  );
  const amounts = args.items.map((item, index) =>
    lineAmount(Number(item.quantity ?? 0), unitPrices[index]!, Number(item.discountAmount ?? 0), currency),
  );
  const shares = spreadDiscount(amounts, args.discountAmount, currency);
  for (const [index, item] of args.items.entries()) {
    const product = item.lineType === "labor" && item.productServiceId
      ? await findLive(db, productsServices, String(item.productServiceId))
      : null;
    if (item.lineType === "labor" && item.productServiceId && !product) throw recordNotFound("product_service");
    const inv = parts[index] ?? null;
    if (item.lineType === "part" && item.inventoryItemId && !inv) throw recordNotFound("inventory_item");

    // A line with no words of its own stays blank: the window and documents word it.
    const description = toOptionalString(item.description) || product?.customName || inv?.name || null;
    const amount = roundMoney(amounts[index]! - shares[index]!, currency);
    const { gross, ...taxed } = taxLine(taxSettings, {
      amount,
      pricesIncludeTax: prices[index]!.pricesIncludeTax,
      currency,
      groups: [item.taxGroupId, args.customer?.taxGroupId, product?.taxGroupId ?? inv?.taxGroupId],
    });

    const publicId = item.id ? normalizePublicId(String(item.id)) : allocatePublicId(db, "repairOrderItems");
    const found = existingByPublic.get(publicId);
    const payload = {
      lineType: item.lineType,
      productServiceId: product?.publicId ?? null,
      inventoryItemId: inv?.publicId ?? null,
      description,
      quantity: Number(item.quantity ?? 0),
      unitPrice: unitPrices[index]!,
      discountAmount: roundMoney(Number(item.discountAmount ?? 0), currency),
      lineTotal: gross,
      ...taxed,
      // A part already taken out of stock stays taken: completing again must not take it twice.
      consumedFromStock: found?.consumedFromStock === true && found.inventoryItemId === (inv?.publicId ?? null),
      notes: toOptionalString(item.notes),
    };
    if (found) {
      await db.update(repairOrderItems).set({
        ...payload, deletedAt: null, 
        version: NEXT_VERSION, updatedAt: args.now,
      }).where(eq(repairOrderItems.id, found.id));
    } else {
      await db.insert(repairOrderItems).values({
        publicId, repairOrderId: args.roPublicId, ...createStamp(args.now), ...payload,
      });
    }
  }
}

/**
 * What the customer accepted, as an order with these fields comes from `from`: approving it stamps the day and
 * its total. An edit that leaves it approved keeps the stamp, so work added since shows as more than was accepted.
 */
function acceptance(from: RepairOrderStatus | null, { status, totalAmount }: Pick<RepairOrder, "status" | "totalAmount">, today: string) {
  const after = acceptanceAfter(from, status);
  if (after === "kept") return {};
  return after === "recorded" ? { acceptedAt: today, acceptedTotal: totalAmount } : { acceptedAt: null, acceptedTotal: null };
}

/**
 * The order's totals are the sums of its rounded lines, which already carry its own discount (replaceLineItems).
 * `from` is the status it had before this save, null for a new order.
 */
async function recalculateTotals(db: Db, ro: RepairOrder, from: RepairOrderStatus | null, today: string, discountAmount: number, currency: string) {
  const items = await listLineItems(db, ro.publicId);
  const sum = (pick: (item: RepairOrderItem) => number | null) => items.reduce((total, item) => total + (pick(item) ?? 0), 0);
  const subtotal = sum((item) => item.netAmount);
  const vat = sum((item) => item.taxAmount);
  const total = roundMoney(sum((item) => item.lineTotal), currency);
  return updateVersioned(db, repairOrders, ro, undefined, {
    subtotalAmount: roundMoney(subtotal, currency),
    vatAmount: roundMoney(vat, currency),
    discountAmount: roundMoney(discountAmount, currency),
    totalAmount: total,
    ...acceptance(from, { status: ro.status, totalAmount: total }, today),
  });
}

/**
 * Takes the order's part lines out of stock: one `out` movement per part not
 * yet consumed (serials picked FIFO, lots FEFO), marking each line consumed so
 * it is never taken twice.
 */
async function consumePartStock(db: Db, args: { ro: RepairOrder; now: number }) {
  const items = (await listLineItems(db, args.ro.publicId)).sort(
    (left, right) =>
      (left.inventoryItemId ?? "").localeCompare(right.inventoryItemId ?? "") ||
      left.publicId.localeCompare(right.publicId),
  );
  const markConsumed = (item: RepairOrderItem) =>
    db.update(repairOrderItems)
      .set({ consumedFromStock: true, version: NEXT_VERSION, updatedAt: args.now })
      .where(eq(repairOrderItems.id, item.id));
  for (const item of items) {
    if (item.lineType !== "part" || !item.inventoryItemId) continue;
    if (item.consumedFromStock) continue;
    const inv = await findLive(db, inventoryItems, item.inventoryItemId);
    if (!inv) continue;
    if (inv.trackStock === false) {
      await markConsumed(item);
      continue;
    }
    const quantity = item.quantity ?? 0;
    assertStockAvailable(inv, (inv.currentStock ?? 0) - quantity);
    const trackingDetail = itemTrackingMode(inv)
      ? applyTrackedDecrease(db, {
          item: inv,
          quantity,
          detail: undefined,
          autoPick: true,
          consumeStatus: "consumed",
          refType: "repair_order",
          refId: args.ro.publicId,
        })
      : null;
    await moveStock(db, inv, {
      movementType: "out",
      delta: -quantity,
      unitCost: inv.costPrice ?? 0,
      referenceType: "repair_order",
      referenceId: args.ro.publicId,
      trackingDetail,
    });
    await markConsumed(item);
  }
}


/** A repair line's unit: labour in hours, anything else the default unit. The sale and the document both use it. */
export const repairLineUnit = (item: Pick<RepairOrderItem, "lineType">): UnitCode => (item.lineType === "labor" ? "hour" : DEFAULT_UNIT);

/**
 * The customer sale an invoiced repair order records: one line per order line with its taxes and its share of the
 * order's discount, the order's total as the amount.
 */
async function insertRepairOrderSale(ctx: HistoryCtx, a: {
  ro: RepairOrder; customerId: string; saleDate: string; paymentMethod: PaymentMethod; items: RepairOrderItem[];
}) {
  const { db } = ctx;
  const { tax } = await readSettings(db);
  const discounts = orderLineDiscounts(a.items, a.ro.discountAmount, a.ro.currency);
  const took = new Set((await db.select().from(inventoryStockMovements)
    .where(and(eq(inventoryStockMovements.referenceType, "repair_order"), eq(inventoryStockMovements.referenceId, a.ro.publicId)))).map((movement) => movement.inventoryItemId));
  const otherGoods = await Promise.all(a.items.map(async (item) => {
    if (took.has(item.inventoryItemId ?? "")) return { cost: 0 };
    const product = item.productServiceId ? await findByPublicId(db, productsServices, item.productServiceId) : null;
    if (product || item.lineType === "labor") return product ? otherGoodsIn([product], new Set()) : { cost: 0 };
    // A part whose stock is not counted moved none, but its cost may be typed on it.
    const part = item.inventoryItemId ? await findLive(db, inventoryItems, item.inventoryItemId) : null;
    return part?.trackStock === false ? { cost: part.costPrice || null, tax: taxInCost(tax, part.costPrice, part.taxGroupId) } : { cost: null };
  }));
  return recordSale(ctx, {
    customerId: a.customerId, saleDate: a.saleDate, amount: a.ro.totalAmount ?? 0, currency: a.ro.currency,
    paymentMethod: a.paymentMethod, source: { type: "repair_order", id: a.ro.publicId },
    lines: a.items.map((item, index) => ({
      sourceLineId: item.publicId,
      productServiceId: item.productServiceId,
      quantity: item.quantity ?? 0,
      unitPrice: item.unitPrice ?? 0,
      discountAmount: discounts[index]!,
      lineTotal: item.lineTotal,
      taxGroupId: item.taxGroupId,
      netAmount: item.netAmount,
      taxAmount: item.taxAmount,
      taxes: item.taxes,
      notes: item.notes,
      name: item.description,
      unitLabel: repairLineUnit(item),
      otherGoods: otherGoods[index]!,
    })),
  });
}

/**
 * Invoices a repair order once, as invoices.createRepairOrderInvoice does
 * beside its document. An open order is completed on the way (its parts leave
 * stock and the vehicle leaves the check-in log, as completeRepairOrder does);
 * a completed one did that already; a cancelled one is refused until reopened.
 * The sale records each line at its gross and the order is invoiced.
 */
export async function invoiceRepairOrder(ctx: HistoryCtx, a: {
  ro: RepairOrder; items: RepairOrderItem[]; customerId: string; paymentMethod: PaymentMethod; saleDate: string;
}): Promise<RepairOrder> {
  const { db } = ctx;
  const { ro } = a;
  if (ro.status === "invoiced" && ro.customerSaleId) return ro;
  if (OPEN_REPAIR_ORDER_STATUSES.includes(ro.status as RepairOrderStatus)) {
    await consumePartStock(db, { ro, now: Date.now() });
  } else if (ro.status !== "completed" && ro.status !== "invoiced") {
    throw new HttpError(409, "Only an open or completed repair order can be invoiced");
  }
  const customerSaleId = await insertRepairOrderSale(ctx, a);
  const invoiced = await updateVersioned(db, repairOrders, ro, undefined, { status: "invoiced", closedAt: ro.closedAt ?? a.saleDate, customerSaleId });
  await followOrderCheckIn(db, invoiced);
  await logEntityActivity(ctx, { action: "update", entityType: "repair_order", before: ro, after: invoiced });
  return invoiced;
}

export const listRepairOrders = defineHandler("repairOrders.listRepairOrders", async ({ db, args }) => {
  const orders = await db.select().from(repairOrders);
  const filtered = orders
    .filter((o) => o.deletedAt == null)
    .filter((o) => (args.status ? o.status === args.status : true))
    .sort((a, b) => b.createdAt - a.createdAt);
  // Every order's lines in one read: the rental and repair order dialogs read this list too.
  const lines = new Map<string, RepairOrderItem[]>(filtered.map((o) => [o.publicId, []]));
  for (const line of await db.select().from(repairOrderItems).where(isNull(repairOrderItems.deletedAt)).orderBy(asEntered)) lines.get(line.repairOrderId)?.push(line);
  return filtered.map((o) => ({ ...withId(o), items: lines.get(o.publicId)!.map(withId) }));
});

const getRepairOrder = defineHandler("repairOrders.getRepairOrder", async ({ db, args }) => {
  const o = await findByPublicId(db, repairOrders, String(args.id));
  if (!o || o.deletedAt != null) return null;
  return buildResponse(db, o);
});

/** What a repair order holds besides its lines, totals, currency and location. */
type RepairOrderHeader = Omit<typeof repairOrders.$inferInsert, "publicId" | "createdAt" | "version" | "updatedAt" | "currency" | "locationId">;

/**
 * Creates a repair order with its lines, in the caller's transaction: the
 * business currency, its lines through the tax engine and their totals, the
 * vehicle's check-in entry opened, logged to History. The one way an order
 * is created: the order form and an appointment's conversion both use it.
 */
export async function createRepairOrder(ctx: HistoryCtx, a: {
  publicId: string; vehicle: typeof vehicles.$inferSelect | null; customer: Customer | null;
  header: RepairOrderHeader; locationId: string; items?: Array<Record<string, any>>; discountAmount?: number;
}): Promise<RepairOrder> {
  const { db } = ctx;
  const now = Date.now();
  const currency = (await readSettings(db)).currency;
  const [ro] = await db.insert(repairOrders).values({
    publicId: a.publicId, currency,
    locationId: a.locationId, ...createStamp(now), ...a.header,
  }).returning();
  await replaceLineItems(db, { roPublicId: a.publicId, items: a.items ?? [], now, customer: a.customer, discountAmount: a.discountAmount ?? 0, currency });
  const saved = await recalculateTotals(db, ro!, null, ctx.session.today, a.discountAmount ?? 0, currency);
  await followOrderCheckIn(db, saved, a.vehicle);
  await logEntityActivity(ctx, { action: "create", entityType: "repair_order", before: null, after: await withItems(db, saved) });
  return saved;
}

const upsertRepairOrder = defineHandler("repairOrders.upsertRepairOrder", async ({ pool, session, args }) => {
  const requestedPublicId = args.id ? normalizePublicId(args.id) : null;
  const items = (Array.isArray(args.items) ? args.items : []).map((item: Record<string, unknown>) => ({ ...item }));
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const vehicle = await findLive(tx, vehicles, args.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    let customer: Customer | null = null;
    if (args.customerId) {
      customer = await findLive(tx, customers, args.customerId);
      if (!customer) throw recordNotFound("customer");
    }
    // Any staff member on file, so an order keeps a technician who has since left.
    const technician = args.technicianId ? await findLive(tx, personnel, args.technicianId) : null;
    if (args.technicianId && !technician) throw recordNotFound("personnel");
    const customerId = customer?.publicId ?? vehicle.customerId ?? null;
    customer ??= customerId ? await findLive(tx, customers, customerId) : null;

    const existing = requestedPublicId ? await findForUpsert(tx, repairOrders, requestedPublicId, expectedVersion) : null;
    assertEditable(REPAIR_ORDER_MACHINE, existing?.status);
    // Completing and invoicing are their own actions: an edit only makes a plain status change.
    if (args.status != null) assertStatusChange(REPAIR_ORDER_MACHINE, existing?.status ?? null, args.status, "repair order");
    const now = Date.now();
    const providedLocationId =
      await optionalLocation(tx, args.locationId);
    const header = {
      vehicleId: vehicle.publicId,
      customerId: customerId,
      status: args.status ?? existing?.status ?? DEFAULT_REPAIR_ORDER_STATUS,
      openedAt: toOptionalString(args.openedAt) ?? existing?.openedAt ?? session.today,
      mileageAtService: args.mileageAtService ?? null,
      complaint: toOptionalString(args.complaint),
      diagnosis: toOptionalString(args.diagnosis),
      recommendation: toOptionalString(args.recommendation),
      technicianId: technician?.publicId ?? null,
      serialNumber: toOptionalString(args.serialNumber),
      isWarrantyWork: Boolean(args.isWarrantyWork),
      notes: toOptionalString(args.notes),
    };
    const discountAmount = args.discountAmount ?? 0;
    let savedRo: RepairOrder;
    if (existing) {
      const before = await withItems(tx, existing);
      const ro = await updateVersioned(tx, repairOrders, existing, expectedVersion, {
        ...header,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
      });
      const currency = ro.currency ?? (await readSettings(tx)).currency;
      await replaceLineItems(tx, { roPublicId: ro.publicId, items, now, customer, discountAmount, currency });
      savedRo = await recalculateTotals(tx, ro, existing.status, session.today, discountAmount, currency);
      await followOrderCheckIn(tx, savedRo, vehicle);
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "repair_order", before, after: await withItems(tx, savedRo) });
    } else {
      savedRo = await createRepairOrder({ db: tx, session, args }, {
        publicId: requestedPublicId ?? allocatePublicId(tx, "repairOrders"),
        vehicle, customer, header, items, discountAmount,
        // A new order is worked on where its vehicle is, unless told otherwise.
        locationId: providedLocationId ?? (await resolveLocation(tx, undefined, vehicle.locationId)),
      });
    }
    const result = await buildResponse(tx, savedRo);
    return {
      result,
    };
  });
});

const deleteRepairOrder = defineHandler("repairOrders.deleteRepairOrder", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const order = await findLive(tx, repairOrders, args.id);
    if (hasStatus(LOCKED_REPAIR_ORDER_STATUSES, order?.status)) throw new HttpError(409, "Invoiced repair orders cannot be deleted");
    await softDelete({ db: tx, session, args }, repairOrders, { id: args.id, expectedVersion, entityType: "repair_order" });
    return { result: { success: true } };
  }));

const updateRepairOrderStatus = defineHandler("repairOrders.updateRepairOrderStatus", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await requireRecord(tx, repairOrders, args.id, "repair_order", expectedVersion);
    const status = args.status;
    assertStatusChange(REPAIR_ORDER_MACHINE, existing.status, status, "repair order");
    assertVersion(existing, expectedVersion);
    let updated = existing;
    // Approving an order that is approved already is the customer's yes to the total it has come to since: here, unlike in an edit, the status is what was asked for.
    const acceptedAnew = status === "approved" && existing.acceptedTotal !== existing.totalAmount;
    if (existing.status !== status || acceptedAnew) {
      updated = await updateVersioned(tx, repairOrders, existing, expectedVersion, {
        status,
        ...acceptance(acceptedAnew ? null : existing.status, { status, totalAmount: existing.totalAmount }, session.today),
      });
      await followOrderCheckIn(tx, updated);
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "repair_order", before: existing, after: updated });
    }
    const result = await buildResponse(tx, updated);
    return { result};
  }));

const completeRepairOrder = defineHandler("repairOrders.completeRepairOrder", async ({ session, args, pool }) => {
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await requireRecord(tx, repairOrders, args.id, "repair_order", expectedVersion);
    if (existing.status === "invoiced" || existing.status === "completed") {
      return { result: await buildResponse(tx, existing)};
    }
    // A cancelled order takes no parts: it is reopened first.
    if (!OPEN_REPAIR_ORDER_STATUSES.includes(existing.status as RepairOrderStatus)) {
      throw new HttpError(409, "Only an open repair order can be completed");
    }
    await consumePartStock(tx, { ro: existing, now: Date.now() });
    const completed = await updateVersioned(tx, repairOrders, existing, expectedVersion, { status: "completed", closedAt: session.today });
    await followOrderCheckIn(tx, completed);
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "repair_order", before: existing, after: completed });
    return { result: await buildResponse(tx, completed)};
  });
});

export const repairOrderHandlers = {
  "repairOrders.listRepairOrders": listRepairOrders,
  "repairOrders.getRepairOrder": getRepairOrder,
  "repairOrders.upsertRepairOrder": upsertRepairOrder,
  "repairOrders.deleteRepairOrder": deleteRepairOrder,
  "repairOrders.updateRepairOrderStatus": updateRepairOrderStatus,
  "repairOrders.completeRepairOrder": completeRepairOrder,
} satisfies RpcTable<RpcHandler>;
