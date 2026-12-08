// Repair orders on the business file (ADR-0002). Completing an order takes its
// part lines out of stock once (an `out` movement per part, referencing the
// order); invoicing takes nothing out again, except the parts of an order
// invoiced without being completed. Creating an order opens its vehicle
// check-in entry and completing it closes it (./checkInLog.ts).
import { and, eq, isNull } from "drizzle-orm";

import { roundMoney, spreadDiscount } from "../../../src/shared/tax-engine";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId, type PublicIdTableName } from "../lib/publicIds";
import { buildCreateSyncFields, buildDeleteSyncFields, buildUpdateSyncFields } from "../lib/sync";
import { businessToday } from "../../../src/shared/business-dates";
import { REPAIR_ORDER_MACHINE } from "../../../src/shared/vocabularies";
import { assertStatusChange } from "../lib/status-change";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import {
  customers,
  customerSaleItems,
  customerSales,
  inventoryItems,
  inventoryStockMovements,
  productsServices,
  repairOrderItems,
  repairOrders,
  vehicles,
} from "../local/schema";
import { HttpError } from "../session";
import { closeCheckInFor, openCheckInFor } from "./checkInLog";
import { requireLocation, resolveRequiredLocation } from "./locations";
import { readBusinessCurrency, readPricesIncludeTax, readTaxSettings, taxLine } from "./settings";
import { applyTrackedDecrease, itemTrackingMode, type TrackingDetail } from "./tracking";
import { addSaleToCustomer } from "./customerSales";
import type { LocalRpcHandler as RpcHandler } from "./types";

export type RepairOrder = typeof repairOrders.$inferSelect;
export type RepairOrderItem = typeof repairOrderItems.$inferSelect;
type Customer = typeof customers.$inferSelect;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r: unknown[]) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: PublicIdTableName, orgId: string) =>
  allocatePublicId(name, (c) => existsPublicId(db, table, orgId, c));

async function getRO(db: Db, orgId: string, pid: string): Promise<RepairOrder | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(repairOrders)
    .where(and(eq(repairOrders.organizationId, orgId), eq(repairOrders.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getActive<T extends { deletedAt: number | null }>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Db, table: any, orgId: string, pid: string,
): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? (rows[0] as T) : null;
}
export async function listLineItems(db: Db, organizationId: string, roPublicId: string): Promise<RepairOrderItem[]> {
  return (await db.select().from(repairOrderItems).where(and(
    eq(repairOrderItems.organizationId, organizationId),
    eq(repairOrderItems.repairOrderId, roPublicId),
  )))
    .filter((r) => r.deletedAt == null)
    .sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
}

async function buildResponse(db: Db, ro: RepairOrder) {
  const items = await listLineItems(db, ro.organizationId, ro.publicId);
  return { ...ro, id: ro.publicId, items: items.map((i) => ({ ...i, id: i.publicId })) };
}

/** The order with its lines, as History keeps it so undoing an edit puts the lines back. */
const withItems = async (db: Db, ro: RepairOrder) => ({ ...ro, items: await listLineItems(db, ro.organizationId, ro.publicId) });

/**
 * Rewrites the order's lines. Each runs through the tax engine: its group is
 * the line's, else the customer's, else the catalog item's or inventory
 * part's, else the business default; its price follows the business
 * default for whether catalog prices include tax. The order's own discount is
 * spread over the lines before they are taxed (spreadDiscount), so a line
 * stores what is left of it and its tax on that.
 */
async function replaceLineItems(db: Db, args: {
  organizationId: string; roPublicId: string; items: Array<Record<string, any>>; now: number; customer: Customer | null;
  discountAmount: number;
}) {
  const taxSettings = await readTaxSettings(db, args.organizationId);
  const pricesIncludeTax = await readPricesIncludeTax(db, args.organizationId);
  const existing = await db.select().from(repairOrderItems).where(and(
    eq(repairOrderItems.organizationId, args.organizationId),
    eq(repairOrderItems.repairOrderId, args.roPublicId),
  ));
  const existingByPublic = new Map(existing.map((r) => [r.publicId, r]));
  const nextIds = new Set(args.items.map((i) => (i.id ? normalizePublicId(String(i.id)) : null)).filter(Boolean) as string[]);
  for (const row of existing) {
    if (nextIds.has(row.publicId)) continue;
    if (row.deletedAt != null) continue;
    // Soft-delete like every other line table, so History can see (and restore) removed lines.
    await db.update(repairOrderItems)
      .set(buildDeleteSyncFields({ now: args.now, currentVersion: row.version }))
      .where(eq(repairOrderItems.id, row.id));
  }
  const lineAmount = (item: Record<string, any>) =>
    Math.max(0, roundMoney(Number(item.quantity ?? 0) * Number(item.unitPrice ?? 0) - Number(item.discountAmount ?? 0)));
  const shares = spreadDiscount(args.items.map(lineAmount), args.discountAmount);
  for (const [index, item] of args.items.entries()) {
    const product = item.lineType === "labor" && item.productServiceId
      ? await getActive<typeof productsServices.$inferSelect>(db, productsServices, args.organizationId, String(item.productServiceId))
      : null;
    if (item.lineType === "labor" && item.productServiceId && !product) throw new HttpError(404, "Product or service not found");
    const inv = item.lineType === "part" && item.inventoryItemId
      ? await getActive<typeof inventoryItems.$inferSelect>(db, inventoryItems, args.organizationId, String(item.inventoryItemId))
      : null;
    if (item.lineType === "part" && item.inventoryItemId && !inv) throw new HttpError(404, "Inventory item not found");

    const description = toOptionalString(item.description) || product?.customName || inv?.itemName || "Line item";
    const amount = roundMoney(lineAmount(item) - shares[index]!);
    const { gross, ...taxed } = taxLine(taxSettings, amount, pricesIncludeTax, item.taxGroupId, args.customer?.taxGroupId, product?.taxGroupId ?? inv?.taxGroupId);

    const publicId = item.id ? normalizePublicId(String(item.id)) : await alloc(db, repairOrderItems, "repairOrderItems", args.organizationId);
    const found = existingByPublic.get(publicId);
    const payload = {
      lineType: String(item.lineType),
      productServiceId: product?.publicId ?? null,
      productServicePublicId: product?.publicId ?? null,
      inventoryItemId: inv?.publicId ?? null,
      inventoryItemPublicId: inv?.publicId ?? null,
      description,
      quantity: Number(item.quantity ?? 0),
      unitPrice: Number(item.unitPrice ?? 0),
      discountAmount: Number(item.discountAmount ?? 0),
      vatRate: null,
      lineTotal: gross,
      ...taxed,
      // A part already taken out of stock stays taken: completing again must not take it twice.
      consumedFromStock: found?.consumedFromStock === true && found.inventoryItemId === (inv?.publicId ?? null),
      notes: toOptionalString(item.notes),
    };
    if (found) {
      await db.update(repairOrderItems).set({
        ...payload, deletedAt: null, deletedByUserId: null,
        ...buildUpdateSyncFields({ now: args.now, currentVersion: found.version }),
      }).where(eq(repairOrderItems.id, found.id));
    } else {
      const claimed = await db.select().from(repairOrderItems)
        .where(and(eq(repairOrderItems.organizationId, args.organizationId), eq(repairOrderItems.publicId, publicId))).limit(1);
      if (claimed[0] && claimed[0].repairOrderId !== args.roPublicId) throw new HttpError(409, "Repair order item ID collision");
      await db.insert(repairOrderItems).values({
        organizationId: args.organizationId, publicId, repairOrderId: args.roPublicId, createdAt: args.now,
        ...buildCreateSyncFields({ now: args.now, syncId: publicId }), ...payload,
      });
    }
  }
}

/** The order's totals are the sums of its rounded lines, which already carry its own discount (replaceLineItems). */
async function recalculateTotals(db: Db, ro: RepairOrder, discountAmount: number, now: number) {
  const items = await listLineItems(db, ro.organizationId, ro.publicId);
  const sum = (pick: (item: RepairOrderItem) => number | null) => items.reduce((total, item) => total + Number(pick(item) ?? 0), 0);
  const subtotal = sum((item) => item.netAmount);
  const vat = sum((item) => item.taxAmount);
  const total = roundMoney(sum((item) => item.lineTotal));
  const rows = await db.update(repairOrders).set({
    subtotalAmount: roundMoney(subtotal),
    vatAmount: roundMoney(vat),
    discountAmount: roundMoney(discountAmount),
    totalAmount: total,
    updatedAt: now,
    version: atomicVersionIncrement(repairOrders.version),
  }).where(and(
    eq(repairOrders.id, ro.id),
    eq(repairOrders.version, ro.version),
    isNull(repairOrders.deletedAt),
  )).returning();
  return resolveConditionalWrite({
    updated: rows,
    expectedVersion: ro.version,
    loadCurrent: () => getRO(db, ro.organizationId, ro.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
  });
}

/**
 * Takes the order's part lines out of stock: one `out` movement per part not
 * yet consumed (serials picked FIFO, lots FEFO), marking each line consumed so
 * it is never taken twice. A requested movement id already stored for this
 * order marks its line consumed and writes nothing.
 */
export async function consumePartStock(db: Db, args: {
  organizationId: string; ro: RepairOrder; now: number;
  stockMovements?: Array<{ repairOrderItemId: string; movementId: string }>;
}) {
  const items = (await listLineItems(db, args.organizationId, args.ro.publicId)).sort(
    (left, right) =>
      String(left.inventoryItemId ?? "").localeCompare(String(right.inventoryItemId ?? "")) ||
      left.publicId.localeCompare(right.publicId),
  );
  const movementByItem = new Map((args.stockMovements ?? []).map((m) => [normalizePublicId(m.repairOrderItemId), m.movementId]));
  const markConsumed = (item: RepairOrderItem) =>
    db.update(repairOrderItems)
      .set({ consumedFromStock: true, ...buildUpdateSyncFields({ now: args.now, currentVersion: item.version }) })
      .where(eq(repairOrderItems.id, item.id));
  for (const item of items) {
    if (item.lineType !== "part" || !item.inventoryItemId) continue;
    if (item.consumedFromStock) continue;
    const requestedMovementId = movementByItem.get(item.publicId);
    if (requestedMovementId) {
      const norm = safeNormalizePublicId(requestedMovementId);
      const existingMovement = norm
        ? (await db.select().from(inventoryStockMovements).where(and(eq(inventoryStockMovements.organizationId, args.organizationId), eq(inventoryStockMovements.publicId, norm))).limit(1))[0]
        : undefined;
      if (existingMovement && existingMovement.deletedAt == null) {
        if (existingMovement.referenceType !== "repairOrder" || existingMovement.referenceId !== args.ro.publicId) {
          throw new HttpError(409, "Repair order stock movement ID collision");
        }
        await markConsumed(item);
        continue;
      }
    }
    const inv = await getActive<typeof inventoryItems.$inferSelect>(db, inventoryItems, args.organizationId, item.inventoryItemId);
    if (!inv) continue;
    if (inv.trackStock === false) {
      await markConsumed(item);
      continue;
    }
    const quantity = Number(item.quantity ?? 0);
    const previous = Number(inv.currentStock ?? 0);
    const next = previous - quantity;
    if (inv.allowNegativeStock !== true && next < 0) throw new HttpError(409, `Insufficient stock for ${inv.itemName}`);
    let trackingDetail: TrackingDetail = {};
    if (itemTrackingMode(inv)) {
      trackingDetail = applyTrackedDecrease(db, {
        organizationId: args.organizationId,
        item: inv,
        quantity,
        detail: undefined,
        autoPick: true,
        consumeStatus: "consumed",
        refType: "repair_order",
        refId: args.ro.publicId,
      });
    }
    const inventoryRows = await db.update(inventoryItems)
      .set({ currentStock: next, updatedAt: args.now, version: atomicVersionIncrement(inventoryItems.version) })
      .where(and(eq(inventoryItems.id, inv.id), eq(inventoryItems.version, inv.version), isNull(inventoryItems.deletedAt)))
      .returning();
    await resolveConditionalWrite({
      updated: inventoryRows,
      expectedVersion: inv.version,
      loadCurrent: () => getActive<typeof inventoryItems.$inferSelect>(db, inventoryItems, args.organizationId, inv.publicId),
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, currentStock: record.currentStock }),
    });
    const movementPublicId = (requestedMovementId ? normalizePublicId(requestedMovementId) : null)
      ?? await alloc(db, inventoryStockMovements, "inventoryStockMovements", args.organizationId);
    await db.insert(inventoryStockMovements).values({
      organizationId: args.organizationId, publicId: movementPublicId, createdAt: args.now,
      ...buildCreateSyncFields({ now: args.now }),
      inventoryItemId: inv.publicId, movementType: "out", quantity,
      stockBefore: previous, stockAfter: next, unitCost: Number(inv.costPrice ?? 0),
      referenceType: "repairOrder", referenceId: args.ro.publicId,
      trackingDetail: trackingDetail.serials || trackingDetail.lots ? trackingDetail : null,
      notes: `Repair order ${args.ro.publicId}`,
    });
    await markConsumed(item);
  }
}

/** A version-checked change of the order's header, refusing a stale or deleted order. */
async function updateHeader(db: Db, ro: RepairOrder, expectedVersion: number | undefined, set: Partial<RepairOrder>) {
  const rows = await db.update(repairOrders).set({
    ...set,
    updatedAt: Date.now(),
    version: atomicVersionIncrement(repairOrders.version),
  }).where(and(
    eq(repairOrders.id, ro.id),
    eq(repairOrders.version, expectedVersion ?? ro.version),
    isNull(repairOrders.deletedAt),
  )).returning();
  return resolveConditionalWrite({
    updated: rows,
    expectedVersion: expectedVersion ?? ro.version,
    loadCurrent: () => getRO(db, ro.organizationId, ro.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
  });
}

/**
 * The customer sale an invoiced repair order records: one line per order line
 * with its taxes, the order's total as the amount. Shared with
 * invoices.createRepairOrderInvoice, which issues the document beside it.
 */
export async function insertRepairOrderSale(db: Db, a: {
  orgId: string; ro: RepairOrder; customerPublicId: string; saleDate: string; paymentMethod: string; items: RepairOrderItem[];
}) {
  const now = Date.now();
  const salePublicId = await alloc(db, customerSales, "customerSales", a.orgId);
  await db.insert(customerSales).values({
    organizationId: a.orgId, publicId: salePublicId, createdAt: now,
    ...buildCreateSyncFields({ now }),
    customerId: a.customerPublicId, customerPublicId: a.customerPublicId,
    saleDate: a.saleDate, amount: Number(a.ro.totalAmount ?? 0), paymentMethod: a.paymentMethod,
    currency: a.ro.currency ?? (await readBusinessCurrency(db, a.orgId)),
    notes: `Repair order ${a.ro.publicId}`,
  });
  for (const item of a.items) {
    const linePublicId = await alloc(db, customerSaleItems, "customerSaleItems", a.orgId);
    await db.insert(customerSaleItems).values({
      organizationId: a.orgId, publicId: linePublicId, createdAt: now,
      ...buildCreateSyncFields({ now }),
      customerSaleId: salePublicId,
      productServiceId: item.productServicePublicId,
      productServicePublicId: item.productServicePublicId,
      quantity: Number(item.quantity ?? 0),
      unitPrice: Number(item.unitPrice ?? 0),
      discountAmount: Number(item.discountAmount ?? 0),
      lineTotal: Number(item.lineTotal ?? 0),
      vatRate: item.vatRate,
      taxGroupId: item.taxGroupId,
      netAmount: item.netAmount,
      taxAmount: item.taxAmount,
      taxes: item.taxes,
      notes: item.notes,
      name: item.description ?? "Line item",
      unitLabel: item.lineType === "labor" ? "hour" : "pcs",
    });
  }
  await addSaleToCustomer(db, a.orgId, a.customerPublicId, Number(a.ro.totalAmount ?? 0), a.saleDate);
  return salePublicId;
}

const mutation = (session: { organizationId: string; userId: null }, operationName: string, args: Record<string, any>) => ({
  organizationId: session.organizationId,
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  deviceId: args.deviceId,
  actorUserId: session.userId,
  policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } as const,
});

// ── handlers ────────────────────────────────────────────────────────────────

const listRepairOrders: RpcHandler = async ({ db, session, args }) => {
  const orders = await db.select().from(repairOrders).where(eq(repairOrders.organizationId, session.organizationId));
  const filtered = orders
    .filter((o) => o.isActive !== false && o.deletedAt == null)
    .filter((o) => (args.status ? o.status === args.status : true))
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
  return Promise.all(filtered.map((o) => buildResponse(db, o)));
};

const getRepairOrder: RpcHandler = async ({ db, session, args }) => {
  const o = await getRO(db, session.organizationId, String(args.id));
  if (!o || o.deletedAt != null || o.isActive === false) return null;
  return buildResponse(db, o);
};

const upsertRepairOrder: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId } = session;
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  const items = (Array.isArray(args.items) ? args.items : []).map((item: Record<string, unknown>) => ({ ...item }));
  return runOrgMutation({ pool, ...mutation(session, "repairOrders.upsertRepairOrder", args) }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [
      ...(requestedPublicId ? [{ table: "repair_orders", publicId: requestedPublicId }] : []),
      { table: "vehicles", publicId: String(args.vehicleId) },
    ]);
    const vehicle = await getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, String(args.vehicleId));
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    let customer: Customer | null = null;
    if (args.customerId) {
      customer = await getActive<Customer>(tx, customers, orgId, String(args.customerId));
      if (!customer) throw new HttpError(404, "Customer not found");
    }
    const customerPublicId = customer?.publicId ?? vehicle.customerPublicId ?? null;
    customer ??= customerPublicId ? await getActive<Customer>(tx, customers, orgId, customerPublicId) : null;

    const existing = requestedPublicId ? await getRO(tx, orgId, requestedPublicId) : null;
    if (existing?.deletedAt != null) throw new HttpError(409, "Repair order was deleted");
    if (existing?.status === "invoiced") throw new HttpError(409, "Invoiced repair orders cannot be edited");
    // Completing and invoicing are their own actions: an edit only makes a plain status change.
    if (args.status != null) assertStatusChange(REPAIR_ORDER_MACHINE, existing?.status ?? null, String(args.status), "repair order");
    const now = Date.now();
    const providedLocationId =
      args.locationId != null && String(args.locationId).trim() !== ""
        ? await requireLocation(tx, orgId, args.locationId)
        : undefined;
    const header = {
      vehicleId: vehicle.publicId,
      vehiclePublicId: vehicle.publicId,
      customerId: customerPublicId,
      customerPublicId,
      status: String(args.status ?? existing?.status ?? "draft"),
      openedAt: toOptionalString(args.openedAt) ?? businessToday(session),
      mileageAtService: args.mileageAtService ?? null,
      complaint: toOptionalString(args.complaint),
      diagnosis: toOptionalString(args.diagnosis),
      recommendation: toOptionalString(args.recommendation),
      technicianName: toOptionalString(args.technicianName),
      serialNumber: toOptionalString(args.serialNumber),
      isWarrantyWork: Boolean(args.isWarrantyWork),
      notes: toOptionalString(args.notes),
      isActive: true as const,
    };
    const before = existing && (await withItems(tx, existing));
    const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, repairOrders, "repairOrders", orgId);
    let ro: RepairOrder;
    if (existing) {
      ro = await updateHeader(tx, existing, expectedVersion, {
        ...header,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
        ...(args.syncId ? { syncId: args.syncId } : {}),
      });
    } else {
      await tx.insert(repairOrders).values({
        organizationId: orgId, publicId, createdAt: now, currency: await readBusinessCurrency(tx, orgId),
        // A new order is worked on where its vehicle is, unless told otherwise.
        locationId: providedLocationId ?? vehicle.locationId ?? (await resolveRequiredLocation(tx, orgId, undefined)),
        ...buildCreateSyncFields({ now, syncId: args.syncId ?? publicId }), ...header,
      });
      ro = (await getRO(tx, orgId, publicId))!;
    }
    await replaceLineItems(tx, { organizationId: orgId, roPublicId: publicId, items, now, customer, discountAmount: Number(args.discountAmount ?? 0) });
    const savedRo = await recalculateTotals(tx, ro, Number(args.discountAmount ?? 0), now);
    if (!existing) {
      await openCheckInFor(tx, session, {
        vehiclePlate: vehicle.licensePlate,
        vehiclePublicId: vehicle.publicId,
        customerPublicId,
        entryType: "service",
        relatedEntityType: "repair_order",
        relatedPublicId: publicId,
      });
    }
    await logEntityActivity(
      { db: tx, session, args },
      { action: existing ? "update" : "create", entityType: "repair_order", before, after: await withItems(tx, savedRo) },
    );
    const result = await buildResponse(tx, savedRo);
    return {
      result,
      entityKinds: ["repairOrders", "repairOrderItems", ...(existing ? [] : ["vehicleCheckIns"])],
      touchedSyncIds: [String(result.syncId ?? publicId)],
    };
  });
};

const deleteRepairOrder: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "repairOrders.deleteRepairOrder", args) }, async ({ tx, expectedVersion }) => {
    const existing = await getRO(tx, session.organizationId, String(args.id));
    if (!existing) throw new HttpError(404, "Repair order not found");
    const result = { success: true };
    if (existing.deletedAt != null || existing.isActive === false) {
      return { result, entityKinds: ["repairOrders"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    }
    if (existing.status === "invoiced") throw new HttpError(409, "Invoiced repair orders cannot be deleted");
    await updateHeader(tx, existing, expectedVersion, { isActive: false, deletedAt: Date.now() });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "repair_order", before: existing, after: null });
    return { result, entityKinds: ["repairOrders"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
  });

const updateRepairOrderStatus: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "repairOrders.updateRepairOrderStatus", args) }, async ({ tx, expectedVersion }) => {
    const existing = await getRO(tx, session.organizationId, String(args.id));
    if (!existing || existing.deletedAt != null) throw new HttpError(404, "Repair order not found");
    const status = String(args.status);
    assertStatusChange(REPAIR_ORDER_MACHINE, existing.status, status, "repair order");
    let updated = existing;
    if (existing.status !== status || (expectedVersion !== undefined && expectedVersion !== existing.version)) {
      updated = await updateHeader(tx, existing, expectedVersion, { status });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "repair_order", before: existing, after: updated });
    }
    const result = await buildResponse(tx, updated);
    return { result, entityKinds: ["repairOrders"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
  });

const completeRepairOrder: RpcHandler = async ({ session, args, pool }) => {
  const kinds = ["repairOrders", "repairOrderItems", "inventoryItems", "inventoryStockMovements", "vehicleCheckIns"];
  return runOrgMutation({ pool, ...mutation(session, "repairOrders.completeRepairOrder", args) }, async ({ tx, expectedVersion }) => {
    const existing = await getRO(tx, session.organizationId, String(args.id));
    if (!existing || existing.deletedAt != null || existing.isActive === false) {
      throw new HttpError(404, "Repair order not found");
    }
    if (existing.status === "invoiced" || existing.status === "completed") {
      return { result: await buildResponse(tx, existing), entityKinds: kinds, touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    }
    await consumePartStock(tx, { organizationId: session.organizationId, ro: existing, now: Date.now(), stockMovements: args.stockMovements });
    const completed = await updateHeader(tx, existing, expectedVersion, { status: "completed", closedAt: businessToday(session) });
    await closeCheckInFor(tx, session, { relatedEntityType: "repair_order", relatedPublicId: existing.publicId });
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "repair_order", before: existing, after: completed });
    return { result: await buildResponse(tx, completed), entityKinds: kinds, touchedSyncIds: [String(completed.syncId ?? completed.publicId)] };
  });
};

const invoiceRepairOrder: RpcHandler = async ({ session, args, pool }) => {
  const orgId = session.organizationId;
  const kinds = ["repairOrders", "repairOrderItems", "customerSales", "customerSaleItems", "inventoryItems", "inventoryStockMovements"];
  return runOrgMutation({ pool, ...mutation(session, "repairOrders.invoiceRepairOrder", args) }, async ({ tx, expectedVersion }) => {
    const existing = await getRO(tx, orgId, String(args.id));
    if (!existing || existing.deletedAt != null || existing.isActive === false) throw new HttpError(404, "Repair order not found");
    if (existing.status === "invoiced" && existing.customerSaleId) {
      return { result: await buildResponse(tx, existing), entityKinds: kinds, touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    }
    if (!existing.customerPublicId) throw new HttpError(409, "Repair order must have a customer to invoice");
    const customer = await getActive<typeof customers.$inferSelect>(tx, customers, orgId, existing.customerPublicId);
    if (!customer) throw new HttpError(404, "Customer not found");
    const saleDate = toOptionalString(args.saleDate) ?? businessToday(session);
    // Completing took the parts already; an order invoiced straight away takes them now.
    if (existing.status !== "completed") {
      await consumePartStock(tx, { organizationId: orgId, ro: existing, now: Date.now() });
    }
    const salePublicId = await insertRepairOrderSale(tx, {
      orgId, ro: existing, customerPublicId: customer.publicId, saleDate, paymentMethod: String(args.paymentMethod),
      items: await listLineItems(tx, orgId, existing.publicId),
    });
    const invoiced = await updateHeader(tx, existing, expectedVersion, {
      status: "invoiced", closedAt: existing.closedAt ?? saleDate,
      customerSaleId: salePublicId, customerSalePublicId: salePublicId,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "repair_order", before: existing, after: invoiced });
    return { result: await buildResponse(tx, invoiced), entityKinds: kinds, touchedSyncIds: [String(existing.syncId ?? existing.publicId), salePublicId] };
  });
};

export const repairOrderHandlers: Record<string, RpcHandler> = {
  "repairOrders.listRepairOrders": listRepairOrders,
  "repairOrders.getRepairOrder": getRepairOrder,
  "repairOrders.upsertRepairOrder": upsertRepairOrder,
  "repairOrders.deleteRepairOrder": deleteRepairOrder,
  "repairOrders.updateRepairOrderStatus": updateRepairOrderStatus,
  "repairOrders.completeRepairOrder": completeRepairOrder,
  "repairOrders.invoiceRepairOrder": invoiceRepairOrder,
};

export const repairOrderMutations = [
  "repairOrders.upsertRepairOrder",
  "repairOrders.deleteRepairOrder",
  "repairOrders.updateRepairOrderStatus",
  "repairOrders.completeRepairOrder",
  "repairOrders.invoiceRepairOrder",
];
