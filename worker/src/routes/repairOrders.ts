import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { requireLocation, resolveRequiredLocation } from "./locationsPostgres";
import { applyTrackedDecrease, itemTrackingMode, type TrackingDetail } from "./trackingPostgres";
import {
  recordVehicleExitForRelated,
  registerVehicleEntryForRelated,
} from "./clientRegistry";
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
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
  buildDeleteSyncFields,
  buildUpdateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";
import { businessToday } from "../lib/zonedDateTime";

type RepairOrder = typeof repairOrders.$inferSelect;
type RepairOrderItem = typeof repairOrderItems.$inferSelect;

const roundMoney = (v: number) => Math.round(v * 100) / 100;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) =>
  allocatePublicId(name, (c) => existsPublicId(db, table, orgId, c));

function calculateLineTotals(item: { quantity: number; unitPrice: number; discountAmount?: number; vatRate?: number }) {
  const gross = item.quantity * item.unitPrice;
  const subtotal = Math.max(0, gross - (item.discountAmount ?? 0));
  return { lineTotal: roundMoney(subtotal), vat: roundMoney(subtotal * ((item.vatRate ?? 0) / 100)) };
}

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
async function listLineItems(db: Db, organizationId: string, roPublicId: string): Promise<RepairOrderItem[]> {
  return (await db.select().from(repairOrderItems).where(and(
    eq(repairOrderItems.organizationId, organizationId),
    eq(repairOrderItems.repairOrderId, roPublicId),
  )))
    .filter((r) => r.deletedAt == null);
}

async function buildResponse(db: Db, ro: RepairOrder) {
  const items = (await listLineItems(db, ro.organizationId, ro.publicId)).sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
  return { ...ro, id: ro.publicId, items: items.map((i) => ({ ...i, id: i.publicId })) };
}

async function replaceLineItems(db: Db, args: {
  organizationId: string; userId: string; roPublicId: string; items: Array<Record<string, any>>; now: number;
}) {
  const existing = await db.select().from(repairOrderItems).where(and(
    eq(repairOrderItems.organizationId, args.organizationId),
    eq(repairOrderItems.repairOrderId, args.roPublicId),
  ));
  const existingByPublic = new Map(existing.map((r) => [r.publicId, r]));
  const nextIds = new Set(args.items.map((i) => (i.id ? normalizePublicId(String(i.id)) : null)).filter(Boolean) as string[]);
  for (const row of existing) {
    if (nextIds.has(row.publicId)) continue;
    if (row.deletedAt != null) continue;
    // Soft-delete like every other line-item table: keeps the activity log /
    // reversal path able to see (and restore) removed RO lines.
    await db.update(repairOrderItems)
      .set(buildDeleteSyncFields({ now: args.now, currentVersion: row.version, userId: args.userId }))
      .where(and(
        eq(repairOrderItems.organizationId, args.organizationId),
        eq(repairOrderItems.repairOrderId, args.roPublicId),
        eq(repairOrderItems.id, row.id),
      ));
  }
  let subtotal = 0;
  let vatAmount = 0;
  for (const item of args.items) {
    const product = item.lineType === "labor" && item.productServiceId
      ? await getActive<typeof productsServices.$inferSelect>(db, productsServices, args.organizationId, String(item.productServiceId))
      : null;
    if (item.lineType === "labor" && item.productServiceId && !product) throw new HttpError(404, "Product or service not found");
    const inv = item.lineType === "part" && item.inventoryItemId
      ? await getActive<typeof inventoryItems.$inferSelect>(db, inventoryItems, args.organizationId, String(item.inventoryItemId))
      : null;
    if (item.lineType === "part" && item.inventoryItemId && !inv) throw new HttpError(404, "Inventory item not found");

    const description = toOptionalString(item.description) || product?.customName || inv?.itemName || "Line item";
    const totals = calculateLineTotals({ quantity: Number(item.quantity ?? 0), unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0), vatRate: Number(item.vatRate ?? 0) });
    subtotal += totals.lineTotal;
    vatAmount += totals.vat;

    const publicId = item.id ? normalizePublicId(String(item.id)) : await alloc(db, repairOrderItems, "repairOrderItems", args.organizationId);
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
      vatRate: Number(item.vatRate ?? 0),
      lineTotal: totals.lineTotal,
      consumedFromStock: false,
      notes: toOptionalString(item.notes),
    };
    const found = existingByPublic.get(publicId);
    if (found) {
      await db.update(repairOrderItems).set({
        ...payload, deletedAt: null, deletedByUserId: null,
        ...buildUpdateSyncFields({ now: args.now, currentVersion: found.version, userId: args.userId }),
      }).where(and(
        eq(repairOrderItems.organizationId, args.organizationId),
        eq(repairOrderItems.repairOrderId, args.roPublicId),
        eq(repairOrderItems.id, found.id),
      ));
    } else {
      const claimed = await db.select().from(repairOrderItems)
        .where(and(eq(repairOrderItems.organizationId, args.organizationId), eq(repairOrderItems.publicId, publicId))).limit(1);
      if (claimed[0] && claimed[0].repairOrderId !== args.roPublicId) throw new HttpError(409, "Repair order item ID collision");
      await db.insert(repairOrderItems).values({
        organizationId: args.organizationId, publicId, repairOrderId: args.roPublicId, createdAt: args.now,
        ...buildCreateSyncFields({ now: args.now, userId: args.userId, syncId: publicId }), ...payload,
      });
    }
  }
  return { subtotalAmount: roundMoney(subtotal), vatAmount: roundMoney(vatAmount) };
}

async function recalculateTotals(db: Db, ro: RepairOrder, discountAmount: number, userId: string, now: number) {
  const items = await listLineItems(db, ro.organizationId, ro.publicId);
  let subtotal = 0;
  let vat = 0;
  for (const item of items) {
    const t = calculateLineTotals({ quantity: Number(item.quantity ?? 0), unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0), vatRate: Number(item.vatRate ?? 0) });
    subtotal += t.lineTotal;
    vat += t.vat;
  }
  const total = Math.max(0, roundMoney(subtotal + vat - discountAmount));
  const rows = await db.update(repairOrders).set({
    subtotalAmount: roundMoney(subtotal),
    vatAmount: roundMoney(vat),
    discountAmount: roundMoney(discountAmount),
    totalAmount: total,
    updatedAt: now,
    updatedByUserId: userId,
    version: atomicVersionIncrement(repairOrders.version),
  }).where(and(
    eq(repairOrders.organizationId, ro.organizationId),
    eq(repairOrders.publicId, ro.publicId),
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

export async function consumePartStock(db: Db, args: {
  organizationId: string; userId: string; ro: RepairOrder; now: number;
  stockMovements?: Array<{ repairOrderItemId: string; movementId: string }>;
}) {
  const items = (await listLineItems(db, args.organizationId, args.ro.publicId)).sort(
    (left, right) =>
      String(left.inventoryItemId ?? "").localeCompare(String(right.inventoryItemId ?? "")) ||
      left.publicId.localeCompare(right.publicId),
  );
  const movementByItem = new Map((args.stockMovements ?? []).map((m) => [m.repairOrderItemId, m.movementId]));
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
        await db.update(repairOrderItems)
          .set({ consumedFromStock: true, ...buildUpdateSyncFields({ now: args.now, currentVersion: item.version, userId: args.userId }) })
          .where(and(
            eq(repairOrderItems.organizationId, args.organizationId),
            eq(repairOrderItems.repairOrderId, args.ro.publicId),
            eq(repairOrderItems.id, item.id),
          ));
        continue;
      }
    }
    const inv = await getActive<typeof inventoryItems.$inferSelect>(db, inventoryItems, args.organizationId, item.inventoryItemId);
    if (!inv) continue;
    if (inv.trackStock === false) {
      await db.update(repairOrderItems).set({
        consumedFromStock: true,
        ...buildUpdateSyncFields({ now: args.now, currentVersion: item.version, userId: args.userId }),
      }).where(and(
        eq(repairOrderItems.organizationId, args.organizationId),
        eq(repairOrderItems.repairOrderId, args.ro.publicId),
        eq(repairOrderItems.id, item.id),
      ));
      continue;
    }
    const previous = Number(inv.currentStock ?? 0);
    const next = previous - Number(item.quantity ?? 0);
    if (inv.allowNegativeStock !== true && next < 0) throw new HttpError(409, `Insufficient stock for ${inv.itemName}`);
    // Unit tracking: parts consume deterministically (FIFO serials / FEFO
    // lots); the allocation is recorded on the movement.
    let trackingDetail: TrackingDetail = {};
    if (itemTrackingMode(inv)) {
      trackingDetail = await applyTrackedDecrease(db, {
        organizationId: args.organizationId,
        userId: args.userId,
        item: inv,
        quantity: Number(item.quantity ?? 0),
        detail: undefined,
        autoPick: true,
        consumeStatus: "consumed",
        refType: "repair_order",
        refId: args.ro.publicId,
      });
    }
    const inventoryRows = await db.update(inventoryItems)
      .set({
        currentStock: next,
        updatedAt: args.now,
        updatedByUserId: args.userId,
        version: atomicVersionIncrement(inventoryItems.version),
      })
      .where(and(
        eq(inventoryItems.organizationId, args.organizationId),
        eq(inventoryItems.publicId, inv.publicId),
        eq(inventoryItems.version, inv.version),
        isNull(inventoryItems.deletedAt),
      ))
      .returning();
    await resolveConditionalWrite({
      updated: inventoryRows,
      expectedVersion: inv.version,
      loadCurrent: () => getActive<typeof inventoryItems.$inferSelect>(
        db,
        inventoryItems,
        args.organizationId,
        inv.publicId,
      ),
      safeCurrent: (record) => ({
        publicId: record.publicId,
        version: record.version,
        currentStock: record.currentStock,
      }),
    });
    const movementPublicId = (requestedMovementId ? normalizePublicId(requestedMovementId) : null)
      ?? await alloc(db, inventoryStockMovements, "inventoryStockMovements", args.organizationId);
    await db.insert(inventoryStockMovements).values({
      organizationId: args.organizationId, publicId: movementPublicId, createdAt: args.now,
      ...buildCreateSyncFields({ now: args.now, userId: args.userId }),
      inventoryItemId: inv.publicId, movementType: "out", quantity: Number(item.quantity ?? 0),
      stockBefore: previous, stockAfter: next, unitCost: Number(inv.costPrice ?? 0),
      referenceType: "repairOrder", referenceId: args.ro.publicId,
      trackingDetail: trackingDetail.serials || trackingDetail.lots ? trackingDetail : null,
      notes: `Repair order ${args.ro.publicId}`,
      performedByUserId: args.userId,
    });
    await db.update(repairOrderItems)
      .set({ consumedFromStock: true, ...buildUpdateSyncFields({ now: args.now, currentVersion: item.version, userId: args.userId }) })
      .where(and(
        eq(repairOrderItems.organizationId, args.organizationId),
        eq(repairOrderItems.repairOrderId, args.ro.publicId),
        eq(repairOrderItems.id, item.id),
      ));
  }
}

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

const upsertRepairOrder: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const requestedPublicId = args.id ? normalizePublicId(String(args.id)) : null;
  const items = (Array.isArray(args.items) ? args.items : []).map((item: Record<string, unknown>) => ({ ...item }));
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "repairOrders.upsertRepairOrder",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        ...(requestedPublicId ? [{ table: "repair_orders", publicId: requestedPublicId }] : []),
        { table: "vehicles", publicId: String(args.vehicleId) },
        ...(args.customerId ? [{ table: "customers", publicId: String(args.customerId) }] : []),
        ...items.filter((item) => item.id).map((item) => ({ table: "repair_order_items", publicId: String(item.id) })),
      ]);
      const vehicle = await getActive<typeof vehicles.$inferSelect>(tx, vehicles, orgId, String(args.vehicleId));
      if (!vehicle) throw new HttpError(404, "Vehicle not found");
      let customerPublicId: string | null = null;
      if (args.customerId) {
        const customer = await getActive<typeof customers.$inferSelect>(tx, customers, orgId, String(args.customerId));
        if (!customer) throw new HttpError(404, "Customer not found");
        customerPublicId = customer.publicId;
      } else if (vehicle.customerPublicId) {
        customerPublicId = vehicle.customerPublicId;
      }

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
        status: String(args.status ?? "draft"),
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
      const existing = requestedPublicId ? await getRO(tx, orgId, requestedPublicId) : null;
      const publicId = existing?.publicId ?? requestedPublicId ?? await alloc(tx, repairOrders, "repairOrders", orgId);
      let ro: RepairOrder;
      if (existing) {
        if (existing.deletedAt == null && existing.status === "invoiced") {
          throw new HttpError(409, "Invoiced repair orders cannot be edited");
        }
        const rows = await tx.update(repairOrders).set({
          ...header,
          ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
          ...(args.syncId ? { syncId: args.syncId } : {}),
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(repairOrders.version),
        }).where(and(
          eq(repairOrders.organizationId, orgId),
          eq(repairOrders.publicId, publicId),
          eq(repairOrders.version, expectedVersion ?? existing.version),
          isNull(repairOrders.deletedAt),
        )).returning();
        ro = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? existing.version,
          loadCurrent: () => getRO(tx, orgId, publicId),
          safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
        });
      } else {
        await tx.insert(repairOrders).values({
          organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
          locationId: providedLocationId ?? vehicle.locationId ?? (await resolveRequiredLocation(tx, orgId, undefined)),
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...header,
        });
        ro = (await getRO(tx, orgId, publicId))!;
      }
      await replaceLineItems(tx, { organizationId: orgId, userId, roPublicId: publicId, items, now });
      const savedRo = await recalculateTotals(tx, ro, Number(args.discountAmount ?? 0), userId, now);
      if (!existing) {
        await registerVehicleEntryForRelated(tx, {
          organizationId: orgId,
          userId,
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
        existing
          ? { action: "update", entityType: "repair_order", before: existing, after: savedRo }
          : { action: "create", entityType: "repair_order", before: null, after: savedRo },
      );
      const result = await buildResponse(tx, savedRo);
      return {
        result,
        entityKinds: ["repairOrders", "repairOrderItems", ...(existing ? [] : ["clientRegistryEntries"])],
        touchedSyncIds: [String(result.syncId ?? publicId)],
      };
    },
  );
};

const deleteRepairOrder: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "repairOrders.deleteRepairOrder",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "repair_orders", publicId: String(args.id) }]);
      const existing = await getRO(tx, orgId, String(args.id));
      if (!existing) throw new HttpError(404, "Repair order not found");
      const result = { success: true };
      if (existing.deletedAt != null || existing.isActive === false) {
        return { result, entityKinds: ["repairOrders"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      }
      if (existing.status === "invoiced") throw new HttpError(409, "Invoiced repair orders cannot be deleted");
      const now = Date.now();
      const rows = await tx.update(repairOrders).set({
        isActive: false,
        deletedAt: now,
        deletedByUserId: userId,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(repairOrders.version),
      }).where(and(
        eq(repairOrders.organizationId, orgId),
        eq(repairOrders.publicId, existing.publicId),
        eq(repairOrders.version, expectedVersion ?? existing.version),
        isNull(repairOrders.deletedAt),
      )).returning();
      await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getRO(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "repair_order", before: existing, after: null });
      return { result, entityKinds: ["repairOrders"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    },
  );
};

const updateRepairOrderStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "repairOrders.updateRepairOrderStatus",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "repair_orders", publicId: String(args.id) }]);
      const existing = await getRO(tx, orgId, String(args.id));
      if (!existing || existing.deletedAt != null) throw new HttpError(404, "Repair order not found");
      if (existing.status === "invoiced") throw new HttpError(409, "Invoiced repair orders cannot change status");
      const status = String(args.status);
      let updated = existing;
      if (existing.status !== status || (expectedVersion !== undefined && expectedVersion !== existing.version)) {
        const rows = await tx.update(repairOrders).set({
          status,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(repairOrders.version),
        }).where(and(
          eq(repairOrders.organizationId, orgId),
          eq(repairOrders.publicId, existing.publicId),
          eq(repairOrders.version, expectedVersion ?? existing.version),
          isNull(repairOrders.deletedAt),
        )).returning();
        updated = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? existing.version,
          loadCurrent: () => getRO(tx, orgId, existing.publicId),
          safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
        });
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "repair_order", before: existing, after: updated },
        );
      }
      const result = await buildResponse(tx, updated);
      return { result, entityKinds: ["repairOrders"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
    },
  );
};

const completeRepairOrder: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  const kinds = ["repairOrders", "repairOrderItems", "inventoryItems", "inventoryStockMovements"];
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "repairOrders.completeRepairOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const initial = await getRO(tx, orgId, String(args.id));
      if (!initial) throw new HttpError(404, "Repair order not found");
      const initialItems = await listLineItems(tx, orgId, initial.publicId);
      await lockMutationResources(tx, [
        { table: "repair_orders", publicId: initial.publicId },
        ...initialItems
          .filter((item) => item.inventoryItemId)
          .map((item) => ({ table: "inventory_items", publicId: String(item.inventoryItemId) })),
      ]);
      const existing = await getRO(tx, orgId, initial.publicId);
      if (!existing || existing.deletedAt != null || existing.isActive === false) {
        throw new HttpError(404, "Repair order not found");
      }
      if (existing.status === "invoiced" || existing.status === "completed") {
        return {
          result: await buildResponse(tx, existing),
          entityKinds: kinds,
          touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
        };
      }
      const now = Date.now();
      await consumePartStock(tx, {
        organizationId: orgId,
        userId,
        ro: existing,
        now,
        stockMovements: args.stockMovements,
      });
      const rows = await tx.update(repairOrders).set({
        status: "completed",
        closedAt: businessToday(session),
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(repairOrders.version),
      }).where(and(
        eq(repairOrders.organizationId, orgId),
        eq(repairOrders.publicId, existing.publicId),
        eq(repairOrders.version, expectedVersion ?? existing.version),
        isNull(repairOrders.deletedAt),
      )).returning();
      const completed = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getRO(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
      });
      await recordVehicleExitForRelated(tx, {
        organizationId: orgId,
        userId,
        relatedEntityType: "repair_order",
        relatedPublicId: existing.publicId,
      });
      return {
        result: await buildResponse(tx, completed),
        entityKinds: kinds,
        touchedSyncIds: [String(completed.syncId ?? completed.publicId)],
      };
    },
  );
};

const invoiceRepairOrder: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  const kinds = ["repairOrders", "repairOrderItems", "customerSales", "customerSaleItems", "inventoryItems", "inventoryStockMovements"];
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "repairOrders.invoiceRepairOrder",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const initial = await getRO(tx, orgId, String(args.id));
      if (!initial) throw new HttpError(404, "Repair order not found");
      const initialItems = await listLineItems(tx, orgId, initial.publicId);
      await lockMutationResources(tx, [
        { table: "repair_orders", publicId: initial.publicId },
        { table: "customers", publicId: String(initial.customerPublicId ?? "") },
        { table: "customer_sales_for_repair_order", publicId: initial.publicId },
        ...initialItems
          .filter((item) => item.inventoryItemId)
          .map((item) => ({ table: "inventory_items", publicId: String(item.inventoryItemId) })),
      ]);
      const existing = await getRO(tx, orgId, initial.publicId);
      if (!existing || existing.deletedAt != null || existing.isActive === false) throw new HttpError(404, "Repair order not found");
      if (existing.status === "invoiced" && existing.customerSaleId) {
        return {
          result: await buildResponse(tx, existing),
          entityKinds: kinds,
          touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
        };
      }
      if (!existing.customerPublicId) throw new HttpError(409, "Repair order must have a customer to invoice");
      const customer = await getActive<typeof customers.$inferSelect>(tx, customers, orgId, existing.customerPublicId);
      if (!customer) throw new HttpError(404, "Customer not found");
      const now = Date.now();
      const saleDate = toOptionalString(args.saleDate) ?? businessToday(session);
      if (existing.status !== "completed") {
        await consumePartStock(tx, { organizationId: orgId, userId, ro: existing, now });
      }
      const items = await listLineItems(tx, orgId, existing.publicId);
      const total = items.reduce((sum, item) => sum + Number(item.lineTotal ?? 0), 0);
      const totalAmount = roundMoney(Math.max(0, total - Number(existing.discountAmount ?? 0)));
      const salePublicId = await alloc(tx, customerSales, "customerSales", orgId);
      await tx.insert(customerSales).values({
        organizationId: orgId, publicId: salePublicId, createdAt: now,
        ...buildCreateSyncFields({ now, userId }),
        customerId: customer.publicId, customerPublicId: customer.publicId,
        saleDate, amount: totalAmount, paymentMethod: String(args.paymentMethod),
        notes: `Repair order ${existing.publicId}`,
      });
      const touched = [String(existing.syncId ?? existing.publicId), salePublicId];
      for (const item of items) {
        const linePublicId = await alloc(tx, customerSaleItems, "customerSaleItems", orgId);
        touched.push(linePublicId);
        await tx.insert(customerSaleItems).values({
          organizationId: orgId, publicId: linePublicId, createdAt: now,
          ...buildCreateSyncFields({ now, userId }),
          customerSaleId: salePublicId,
          productServiceId: item.productServiceId,
          productServicePublicId: item.productServicePublicId,
          quantity: Number(item.quantity ?? 0),
          unitPrice: Number(item.unitPrice ?? 0),
          discountAmount: Number(item.discountAmount ?? 0),
          lineTotal: Number(item.lineTotal ?? 0),
          vatRate: Number(item.vatRate ?? 0),
          notes: item.notes,
          name: item.description ?? undefined,
        });
      }
      const rows = await tx.update(repairOrders).set({
        status: "invoiced", closedAt: existing.closedAt ?? saleDate,
        customerSaleId: salePublicId, customerSalePublicId: salePublicId, totalAmount,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(repairOrders.version),
      }).where(and(
        eq(repairOrders.organizationId, orgId),
        eq(repairOrders.publicId, existing.publicId),
        eq(repairOrders.version, expectedVersion ?? existing.version),
        isNull(repairOrders.deletedAt),
      )).returning();
      const invoiced = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => getRO(tx, orgId, existing.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
      });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "repair_order", before: existing, after: invoiced },
      );
      return {
        result: await buildResponse(tx, invoiced),
        entityKinds: kinds,
        touchedSyncIds: touched,
      };
    },
  );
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
