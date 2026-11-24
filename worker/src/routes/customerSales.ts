import { and, eq } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  customers,
  customerSaleItems,
  customerSales,
  productsServices,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
  buildUpdateSyncFields,
} from "../lib/sync";
import {
  applyCustomerSaleStockImpacts,
  assertCustomerSaleStockAvailability,
  deleteCustomerSaleStockImpacts,
  loadCustomerSaleStockImpacts,
  persistCustomerSaleStockImpacts,
  resolveCustomerSaleStockImpacts,
} from "../lib/customerSaleStock";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError, type OrgSession } from "../session";
import type { RpcHandler } from "./types";

type Customer = typeof customers.$inferSelect;
type Sale = typeof customerSales.$inferSelect;
type SaleItem = typeof customerSaleItems.$inferSelect;
type Product = typeof productsServices.$inferSelect;

const REGULAR_VISITS = 5;
const VIP_PURCHASES = 1000;
function deriveCustomerSegment(totalPurchases: number, totalVisits: number) {
  if (totalVisits <= 0) return "new";
  if (totalPurchases > VIP_PURCHASES) return "vip";
  if (totalVisits >= REGULAR_VISITS) return "regular";
  return "new";
}

const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Math.round(f * 100) / 100;
};
const saleQty = (v: unknown) => {
  const n = Number(v);
  return !Number.isFinite(n) || n <= 0 ? 1 : Math.round(n * 1000) / 1000;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);

async function getCustomer(db: Db, orgId: string, pid: string): Promise<Customer | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(customers)
    .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getProduct(db: Db, orgId: string, pid: string): Promise<Product | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}
async function getSaleRow(db: Db, orgId: string, pid: string): Promise<Sale | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(customerSales)
    .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

async function applyCustomerDelta(
  db: Db, customer: Customer | null, amountDelta: number, visitDelta: number,
  saleDate: string | undefined, userId?: string,
) {
  if (!customer) return;
  const totalPurchases = Math.max(0, Number(customer.totalPurchases ?? 0) + amountDelta);
  const totalVisits = Math.max(0, Number(customer.totalVisits ?? 0) + visitDelta);
  const averagePurchaseValue = totalVisits > 0 ? totalPurchases / totalVisits : 0;
  await db.update(customers).set({
    totalPurchases,
    totalVisits,
    averagePurchaseValue,
    lastPurchaseDate: visitDelta >= 0 && saleDate ? saleDate : customer.lastPurchaseDate,
    customerSegment: deriveCustomerSegment(totalPurchases, totalVisits),
    ...buildUpdateSyncFields({ now: Date.now(), currentVersion: customer.version, userId }),
  }).where(eq(customers.id, customer.id));
}

interface PreparedItem {
  requestedItemId?: string;
  requestedStockImpactId?: string;
  requestedStockMovementId?: string;
  requestedStockReversalMovementId?: string;
  catalog: Product;
  productServicePublicId: string;
  templatePublicId: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  vatRate: number;
  lineTotal: number;
  notes?: string;
  name: string;
  unitLabel: string;
  categoryCode: string | null;
  categoryLabel: string | null;
}

async function prepareSaleItems(db: Db, orgId: string, rawItems: any[]): Promise<{ items: PreparedItem[]; total: number }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "At least one product/service item is required");
  }
  const items: PreparedItem[] = [];
  for (const [index, raw] of rawItems.entries()) {
    const catalog = await getProduct(db, orgId, String(raw.catalogItemId));
    if (!catalog) throw new HttpError(404, `Catalog item ${raw.catalogItemId} is not available`);
    if (catalog.isActive === false) throw new HttpError(409, `Catalog item "${catalog.customName}" is currently inactive`);
    const quantity = saleQty(raw.quantity);
    const unitPrice = money(raw.unitPrice, Number(catalog.defaultPrice ?? 0));
    if (unitPrice <= 0) throw new HttpError(400, `Unit price must be valid for item #${index + 1}`);
    const discountAmount = money(raw.discountAmount ?? 0, 0);
    if (discountAmount < 0) throw new HttpError(400, `Discount must be zero or positive for item #${index + 1}`);
    const lineTotal = Math.max(0, money(quantity * unitPrice - discountAmount, 0));
    if (lineTotal <= 0) throw new HttpError(400, `Line total must be positive for item #${index + 1}`);
    items.push({
      requestedItemId: raw.id,
      requestedStockImpactId: raw.stockImpactId,
      requestedStockMovementId: raw.stockMovementId,
      requestedStockReversalMovementId: raw.stockReversalMovementId,
      catalog,
      productServicePublicId: catalog.publicId,
      templatePublicId: catalog.templatePublicId,
      quantity,
      unitPrice,
      discountAmount,
      vatRate: money(Number(catalog.vatRate ?? 0), Number(catalog.vatRate ?? 0)),
      lineTotal,
      notes: toOptionalString(raw.notes),
      name: catalog.customName,
      unitLabel: catalog.unitLabel ?? "τεμ.",
      categoryCode: catalog.categoryCode ?? null,
      categoryLabel: catalog.categoryLabel ?? null,
    });
  }
  const total = money(items.reduce((s, i) => s + i.lineTotal, 0), 0);
  if (total <= 0) throw new HttpError(400, "Sale total must be greater than zero");
  return { items, total };
}

async function createSaleItems(
  db: Db, args: { orgId: string; salePublicId: string; items: PreparedItem[]; userId?: string },
) {
  const now = Date.now();
  const created: Array<SaleItem & { catalog: Product; requestedStockImpactId?: string; requestedStockMovementId?: string; requestedStockReversalMovementId?: string }> = [];
  for (const item of args.items) {
    const publicId = item.requestedItemId
      ? normalizePublicId(item.requestedItemId)
      : await allocatePublicId("customerSaleItems", (c) => existsPublicId(db, customerSaleItems, args.orgId, c));
    const values = {
      customerSaleId: args.salePublicId,
      productServiceId: item.catalog.publicId,
      productServicePublicId: item.productServicePublicId,
      templatePublicId: item.templatePublicId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      lineTotal: item.lineTotal,
      vatRate: item.vatRate,
      notes: item.notes,
      name: item.name,
      unitLabel: item.unitLabel,
      categoryCode: item.categoryCode ?? undefined,
      categoryLabel: item.categoryLabel ?? undefined,
    };
    // Reuse (reactivate) a row with the same publicId if present — the update
    // flow soft-deletes items then re-creates with the same client ids, and the
    // (org, publicId) uniqueness constraint forbids a second row.
    const prior = (
      await db.select().from(customerSaleItems)
        .where(and(eq(customerSaleItems.organizationId, args.orgId), eq(customerSaleItems.publicId, publicId))).limit(1)
    )[0];
    if (prior) {
      await db.update(customerSaleItems).set({
        ...values,
        deletedAt: null,
        deletedByUserId: null,
        ...buildUpdateSyncFields({ now, currentVersion: prior.version, userId: args.userId }),
      }).where(eq(customerSaleItems.id, prior.id));
    } else {
      await db.insert(customerSaleItems).values({
        organizationId: args.orgId,
        publicId,
        ...values,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId: args.userId }),
      });
    }
    const rows = await db.select().from(customerSaleItems)
      .where(and(eq(customerSaleItems.organizationId, args.orgId), eq(customerSaleItems.publicId, publicId))).limit(1);
    created.push({
      ...rows[0]!,
      catalog: item.catalog,
      requestedStockImpactId: item.requestedStockImpactId,
      requestedStockMovementId: item.requestedStockMovementId,
      requestedStockReversalMovementId: item.requestedStockReversalMovementId,
    });
  }
  return created;
}

async function loadActiveSaleItems(db: Db, orgId: string, salePublicId: string) {
  return (await db.select().from(customerSaleItems)
    .where(and(
      eq(customerSaleItems.organizationId, orgId),
      eq(customerSaleItems.customerSaleId, salePublicId),
    )))
    .filter((i) => i.deletedAt == null);
}

function isEquivalent(existing: Sale, existingItems: SaleItem[], a: {
  customerPublicId?: string; saleDate: string; amount: number; paymentMethod: string; paymentStatus: string; paidAmount: number; notes?: string; items: PreparedItem[];
}) {
  if (
    (existing.customerPublicId ?? undefined) !== a.customerPublicId ||
    (existing.saleDate ?? "") !== a.saleDate ||
    Number(existing.amount ?? 0) !== a.amount ||
    (existing.paymentMethod ?? "cash") !== a.paymentMethod ||
    (existing.paymentStatus ?? "paid") !== a.paymentStatus ||
    Number(existing.paidAmount ?? existing.amount ?? 0) !== a.paidAmount ||
    (existing.notes ?? undefined) !== a.notes
  ) return false;
  if (existingItems.length !== a.items.length) return false;
  const byPublic = new Map(existingItems.map((i) => [i.publicId, i]));
  return a.items.every((item) => {
    const ex = item.requestedItemId ? byPublic.get(normalizePublicId(item.requestedItemId)) : undefined;
    return ex !== undefined &&
      ex.productServicePublicId === item.productServicePublicId &&
      Number(ex.quantity ?? 0) === item.quantity &&
      Number(ex.unitPrice ?? 0) === item.unitPrice &&
      Number(ex.discountAmount ?? 0) === item.discountAmount &&
      Number(ex.lineTotal ?? 0) === item.lineTotal &&
      (ex.notes ?? undefined) === item.notes;
  });
}

// Lean projections embedded in activity-log snapshots so the reversal engine
// can restore lines + stock without the rows still existing in their pre-edit
// form. Keys stay camelCase inside the jsonb (raw drizzle rows).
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
  notes: i.notes,
  name: i.name,
  unitLabel: i.unitLabel,
  categoryCode: i.categoryCode,
  categoryLabel: i.categoryLabel,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const snapshotImpact = (imp: any) => ({
  publicId: imp.publicId,
  customerSaleItemId: imp.customerSaleItemId,
  inventoryItemId: imp.inventoryItemId,
  quantityConsumed: imp.quantityConsumed,
  impactSource: imp.impactSource,
  sourceProductServiceId: imp.sourceProductServiceId,
  sourceProductServicePublicId: imp.sourceProductServicePublicId,
  notes: imp.notes,
});

export const CUSTOMER_SALE_ENTITY_KINDS = [
  "customerSales", "customerSaleItems", "customerSaleItemStockImpacts",
  "customers", "inventoryItems", "inventoryStockMovements",
];

export type CustomerSaleTransactionOutcome = {
  result: { success: boolean; id?: string };
  salePublicId: string;
  touchedSyncIds: string[];
  entityKinds: string[];
};

/**
 * Canonical create/stable-upsert implementation for callers that already own
 * the surrounding mutation transaction. It deliberately does not claim or
 * complete a receipt: the outer runOrgMutation owns that boundary.
 */
export async function upsertCustomerSaleInTransaction(input: {
  tx: Db;
  session: OrgSession;
  args: Record<string, any>;
  expectedVersion?: number;
}): Promise<CustomerSaleTransactionOutcome> {
  const { tx, session, args, expectedVersion } = input;
  const { organizationId: orgId, userId } = session;
  const customerPid = args.customerId ? String(args.customerId) : null;
  const date = String(args.date);
  const paymentMethod = String(args.paymentMethod);
  const paymentStatus = (["paid", "partial", "unpaid"].includes(String(args.paymentStatus))
    ? String(args.paymentStatus)
    : "paid") as "paid" | "partial" | "unpaid";
  const notes = toOptionalString(args.notes);
  const now = Date.now();

  if (expectedVersion != null) {
    await resolveConditionalWrite({
      updated: [],
      expectedVersion,
      loadCurrent: async () => null,
      safeCurrent: (current) => current,
    });
  }
  const txCustomer = customerPid
    ? await getCustomer(tx, orgId, customerPid)
    : null;
  if (customerPid && !txCustomer) {
    throw new HttpError(400, "Invalid customerId");
  }
  const txPrepared = await prepareSaleItems(
    tx,
    orgId,
    (Array.isArray(args.items) ? args.items : []).map((item: any) => ({
      ...item,
    })),
  );
  const txSaleTotal = txPrepared.total;
  const txPaidAmount = paymentStatus === "paid"
    ? txSaleTotal
    : paymentStatus === "unpaid"
      ? 0
      : Math.max(0, Math.min(txSaleTotal, money(args.paidAmount, 0)));
  const publicId = args.id
    ? normalizePublicId(String(args.id))
    : safeNormalizePublicId(args.syncId) ??
      await allocatePublicId(
        "customerSales",
        (candidate) => existsPublicId(tx, customerSales, orgId, candidate),
      );
  await lockMutationResources(tx, [
    { table: "customer_sales", publicId },
    ...(txCustomer
      ? [{ table: "customers", publicId: txCustomer.publicId }]
      : []),
  ]);

  const existingStableSale = await getSaleRow(tx, orgId, publicId);
  if (existingStableSale) {
    const existingItems = await loadActiveSaleItems(tx, orgId, publicId);
    if (!isEquivalent(existingStableSale, existingItems, {
      customerPublicId: txCustomer?.publicId,
      saleDate: date,
      amount: txSaleTotal,
      paymentMethod,
      paymentStatus,
      paidAmount: txPaidAmount,
      notes,
      items: txPrepared.items,
    })) {
      throw new HttpError(
        409,
        "Sale ID already exists with different details",
      );
    }
    return {
      result: { success: true },
      salePublicId: publicId,
      touchedSyncIds: [
        String(existingStableSale.syncId ?? args.syncId ?? publicId),
      ],
      entityKinds: CUSTOMER_SALE_ENTITY_KINDS,
    };
  }

  await tx.insert(customerSales).values({
    organizationId: orgId,
    publicId,
    customerId: txCustomer?.publicId,
    customerPublicId: txCustomer?.publicId,
    saleDate: date,
    amount: txSaleTotal,
    paymentMethod,
    paymentStatus,
    paidAmount: txPaidAmount,
    notes,
    createdAt: now,
    ...buildCreateSyncFields({
      now,
      userId,
      syncId: args.syncId ?? publicId,
    }),
  });
  const sale = (await getSaleRow(tx, orgId, publicId))!;
  const createdItems = await createSaleItems(tx, {
    orgId,
    salePublicId: publicId,
    items: txPrepared.items,
    userId,
  });
  const impacts = await resolveCustomerSaleStockImpacts(
    tx,
    orgId,
    createdItems.map((item) => ({
      customerSaleItemId: item.publicId,
      quantity: Number(item.quantity ?? 0),
      product: item.catalog,
      notes: item.notes ?? undefined,
      stockImpactId: item.requestedStockImpactId,
      stockMovementId: item.requestedStockMovementId,
      stockReversalMovementId: item.requestedStockReversalMovementId,
    })),
  );
  await lockMutationResources(
    tx,
    impacts.map((impact) => ({
      table: "inventory_items",
      publicId: impact.inventoryItemId,
    })),
  );
  await assertCustomerSaleStockAvailability(tx, orgId, impacts);
  if (impacts.length) {
    await applyCustomerSaleStockImpacts(tx, {
      organizationId: orgId,
      salePublicId: publicId,
      impacts,
      userId,
    });
    await persistCustomerSaleStockImpacts(tx, {
      organizationId: orgId,
      customerSalePublicId: publicId,
      impacts,
      userId,
    });
  }
  await applyCustomerDelta(
    tx,
    txCustomer,
    txSaleTotal,
    1,
    date,
    userId,
  );

  const createdItemsSnapshot = (
    await loadActiveSaleItems(tx, orgId, publicId)
  ).map(snapshotItem);
  const createdImpactsSnapshot = (
    await loadCustomerSaleStockImpacts(tx, orgId, publicId)
  ).map(snapshotImpact);
  await logEntityActivity(
    { db: tx, session, args },
    {
      action: "create",
      entityType: "customer_sale",
      before: null,
      after: {
        ...sale,
        items: createdItemsSnapshot,
        stockImpacts: createdImpactsSnapshot,
      },
    },
  );
  return {
    result: { success: true },
    salePublicId: publicId,
    touchedSyncIds: [String(sale.syncId ?? args.syncId ?? sale.publicId)],
    entityKinds: CUSTOMER_SALE_ENTITY_KINDS,
  };
}

// ── handlers ────────────────────────────────────────────────────────────────

const listCustomerSales: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [sales, allItems, allCustomers] = await Promise.all([
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    db.select().from(customerSaleItems).where(eq(customerSaleItems.organizationId, orgId)),
    db.select().from(customers).where(eq(customers.organizationId, orgId)),
  ]);
  const customersByPub = new Map(allCustomers.map((c) => [c.publicId, c]));
  const grouped = new Map<string, SaleItem[]>();
  for (const i of allItems) {
    if (i.deletedAt != null) continue;
    const arr = grouped.get(i.customerSaleId) ?? [];
    arr.push(i);
    grouped.set(i.customerSaleId, arr);
  }
  const active = sales.filter((s) => s.deletedAt == null).sort((l, r) => {
    const ld = l.saleDate ?? "";
    const rd = r.saleDate ?? "";
    return ld !== rd ? rd.localeCompare(ld) : Number(r.createdAt) - Number(l.createdAt) || r.publicId.localeCompare(l.publicId);
  });
  return active.map((sale) => {
    // Batched customer lookup (one query above) — never one query per sale.
    const customer = sale.customerPublicId
      ? customersByPub.get(safeNormalizePublicId(sale.customerPublicId) ?? "") ?? null
      : null;
    const items = (grouped.get(sale.publicId) ?? [])
      .sort((l, r) => l.publicId.localeCompare(r.publicId))
      .map((i) => ({
        id: i.publicId,
        catalogItemId: i.productServicePublicId ?? "",
        templateId: i.templatePublicId,
        quantity: Number(i.quantity ?? 0),
        unitPrice: Number(i.unitPrice ?? 0),
        discountAmount: Number(i.discountAmount ?? 0),
        vatRate: Number(i.vatRate ?? 0),
        lineTotal: Number(i.lineTotal ?? 0),
        notes: i.notes ?? null,
        name: i.name ?? null,
        unitLabel: i.unitLabel ?? null,
        categoryCode: i.categoryCode ?? null,
        categoryLabel: i.categoryLabel ?? null,
      }));
    return {
      id: sale.publicId,
      customerId: sale.customerPublicId ?? null,
      customerName: customer?.fullName ?? "",
      companyName: customer?.companyName ?? undefined,
      date: sale.saleDate ?? "",
      amount: Number(sale.amount ?? 0),
      paymentMethod: sale.paymentMethod ?? "cash",
      paymentStatus: (sale.paymentStatus ?? "paid") as "paid" | "partial" | "unpaid",
      paidAmount: Number(sale.paidAmount ?? sale.amount ?? 0),
      notes: sale.notes ?? undefined,
      items,
    };
  });
};

const upsertCustomerSale: RpcHandler = async ({ db, env, session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  const customerPid = args.customerId ? String(args.customerId) : null;
  const date = String(args.date);
  const paymentMethod = String(args.paymentMethod);
  // Receivables: default fully paid; 'partial' clamps paidAmount to [0, total].
  const paymentStatus = (["paid", "partial", "unpaid"].includes(String(args.paymentStatus))
    ? String(args.paymentStatus)
    : "paid") as "paid" | "partial" | "unpaid";
  const notes = toOptionalString(args.notes);
  const now = Date.now();
  const txPool = pool ?? createPool(env);

  if (args.id) {
    const initialExisting = await getSaleRow(db, orgId, String(args.id));
    if (initialExisting) {
      try {
        return await runOrgMutation<{ success: boolean; id?: string }>(
          {
            pool: txPool,
            organizationId: orgId,
            operationName: "customerSales.upsertCustomerSale",
            clientMutationId: String(args.clientMutationId ?? ""),
            request: args,
            expectedVersion: args.expectedVersion,
            deviceId: args.deviceId,
            actorUserId: userId,
            policy: {
              isolation: "serializable",
              versionPolicy: "optional",
              externalEffects: "none",
            },
          },
          async ({ tx, expectedVersion }) => {
            const existing = await getSaleRow(tx, orgId, String(args.id));
            if (!existing) throw new HttpError(404, "Sale not found");
            const txCustomer = customerPid
              ? await getCustomer(tx, orgId, customerPid)
              : null;
            if (customerPid && !txCustomer) {
              throw new HttpError(400, "Invalid customerId");
            }
            const txPrepared = await prepareSaleItems(
              tx,
              orgId,
              (Array.isArray(args.items) ? args.items : []).map((item: any) => ({
                ...item,
              })),
            );
            const txSaleTotal = txPrepared.total;
            const txPaidAmount = paymentStatus === "paid"
              ? txSaleTotal
              : paymentStatus === "unpaid"
                ? 0
                : Math.max(0, Math.min(txSaleTotal, money(args.paidAmount, 0)));
            const previousImpacts = await loadCustomerSaleStockImpacts(
              tx,
              orgId,
              existing.publicId,
            );
            const prospectiveImpacts = await resolveCustomerSaleStockImpacts(
              tx,
              orgId,
              txPrepared.items.map((item, index) => ({
                customerSaleItemId: item.requestedItemId ?? `preview-${index}`,
                quantity: item.quantity,
                product: item.catalog,
                notes: item.notes,
                stockImpactId: item.requestedStockImpactId,
                stockMovementId: item.requestedStockMovementId,
                stockReversalMovementId: item.requestedStockReversalMovementId,
              })),
            );
            await lockMutationResources(tx, [
              { table: "customer_sales", publicId: existing.publicId },
              ...(existing.customerPublicId
                ? [{ table: "customers", publicId: existing.customerPublicId }]
                : []),
              ...(txCustomer
                ? [{ table: "customers", publicId: txCustomer.publicId }]
                : []),
              ...[...previousImpacts, ...prospectiveImpacts].map((impact) => ({
                table: "inventory_items",
                publicId: impact.inventoryItemId,
              })),
            ]);

            const current = await getSaleRow(tx, orgId, existing.publicId);
            if (!current) throw new HttpError(404, "Sale not found");
            if (current.deletedAt != null) {
              return {
                result: { success: true, id: current.publicId },
                touchedSyncIds: [
                  String(current.syncId ?? args.syncId ?? current.publicId),
                ],
                entityKinds: ["customerSales"],
              };
            }
            const currentItems = await loadActiveSaleItems(tx, orgId, current.publicId);
            if (isEquivalent(current, currentItems, {
              customerPublicId: txCustomer?.publicId,
              saleDate: date,
              amount: txSaleTotal,
              paymentMethod,
              paymentStatus,
              paidAmount: txPaidAmount,
              notes,
              items: txPrepared.items,
            })) {
              return {
                result: { success: true, id: current.publicId },
                touchedSyncIds: [
                  String(current.syncId ?? args.syncId ?? current.publicId),
                ],
                entityKinds: CUSTOMER_SALE_ENTITY_KINDS,
              };
            }

            const beforeItemsSnapshot = currentItems.map(snapshotItem);
            const beforeImpactsSnapshot = previousImpacts.map(snapshotImpact);
            const oldCustomer = current.customerPublicId
              ? await getCustomer(tx, orgId, current.customerPublicId)
              : null;
            if (oldCustomer && (!txCustomer || oldCustomer.publicId !== txCustomer.publicId)) {
              await applyCustomerDelta(
                tx,
                oldCustomer,
                -Number(current.amount ?? 0),
                -1,
                undefined,
                userId,
              );
            } else if (oldCustomer && txCustomer) {
              await applyCustomerDelta(
                tx,
                oldCustomer,
                txSaleTotal - Number(current.amount ?? 0),
                0,
                date,
                userId,
              );
            }
            if (txCustomer && (!oldCustomer || oldCustomer.publicId !== txCustomer.publicId)) {
              await applyCustomerDelta(tx, txCustomer, txSaleTotal, 1, date, userId);
            }
            if (previousImpacts.length) {
              await applyCustomerSaleStockImpacts(tx, {
                organizationId: orgId,
                salePublicId: current.publicId,
                impacts: previousImpacts,
                userId,
                reverse: true,
                notes: "Customer sale reversal before update",
              });
            }

            const updatedRows = await tx.update(customerSales).set({
              customerId: txCustomer?.publicId,
              customerPublicId: txCustomer?.publicId,
              saleDate: date,
              amount: txSaleTotal,
              paymentMethod,
              paymentStatus,
              paidAmount: txPaidAmount,
              notes,
              deletedAt: null,
              deletedByUserId: null,
              ...(args.syncId ? { syncId: args.syncId } : {}),
              version: atomicVersionIncrement(customerSales.version),
              updatedByUserId: userId,
              updatedAt: now,
            }).where(
              expectedVersion == null
                ? eq(customerSales.id, current.id)
                : and(
                    eq(customerSales.id, current.id),
                    eq(customerSales.version, expectedVersion),
                  ),
            ).returning();
            if (expectedVersion != null) {
              await resolveConditionalWrite({
                updated: updatedRows,
                expectedVersion,
                loadCurrent: () => getSaleRow(tx, orgId, current.publicId),
                safeCurrent: (record) => ({
                  id: record.publicId,
                  version: record.version,
                  deletedAt: record.deletedAt,
                }),
              });
            }
            for (const item of currentItems) {
              await tx.update(customerSaleItems).set({
                deletedAt: now,
                deletedByUserId: userId,
                version: atomicVersionIncrement(customerSaleItems.version),
                updatedByUserId: userId,
                updatedAt: now,
              }).where(eq(customerSaleItems.id, item.id));
            }
            if (previousImpacts.length) {
              await deleteCustomerSaleStockImpacts(tx, {
                impacts: previousImpacts,
                userId,
              });
            }
            const createdItems = await createSaleItems(tx, {
              orgId,
              salePublicId: current.publicId,
              items: txPrepared.items,
              userId,
            });
            const impacts = await resolveCustomerSaleStockImpacts(
              tx,
              orgId,
              createdItems.map((item) => ({
                customerSaleItemId: item.publicId,
                quantity: Number(item.quantity ?? 0),
                product: item.catalog,
                notes: item.notes ?? undefined,
                stockImpactId: item.requestedStockImpactId,
                stockMovementId: item.requestedStockMovementId,
                stockReversalMovementId: item.requestedStockReversalMovementId,
              })),
            );
            await assertCustomerSaleStockAvailability(tx, orgId, impacts);
            if (impacts.length) {
              await applyCustomerSaleStockImpacts(tx, {
                organizationId: orgId,
                salePublicId: current.publicId,
                impacts,
                userId,
              });
              await persistCustomerSaleStockImpacts(tx, {
                organizationId: orgId,
                customerSalePublicId: current.publicId,
                impacts,
                userId,
              });
            }
            const updated = (await getSaleRow(tx, orgId, current.publicId))!;
            const afterItemsSnapshot = (
              await loadActiveSaleItems(tx, orgId, current.publicId)
            ).map(snapshotItem);
            const afterImpactsSnapshot = (
              await loadCustomerSaleStockImpacts(tx, orgId, current.publicId)
            ).map(snapshotImpact);
            await logEntityActivity(
              { db: tx, session, args },
              {
                action: "update",
                entityType: "customer_sale",
                before: {
                  ...current,
                  items: beforeItemsSnapshot,
                  stockImpacts: beforeImpactsSnapshot,
                },
                after: {
                  ...updated,
                  items: afterItemsSnapshot,
                  stockImpacts: afterImpactsSnapshot,
                },
              },
            );
            return {
              result: { success: true },
              touchedSyncIds: [
                String(current.syncId ?? args.syncId ?? current.publicId),
              ],
              entityKinds: CUSTOMER_SALE_ENTITY_KINDS,
            };
          },
        );
      } finally {
        if (!pool) await txPool.end().catch(() => undefined);
      }
    }
  }

  // Create path: allocation, item rows, stock effects, customer totals, feed,
  // activity, and receipt share one serializable transaction.
  try {
    return await runOrgMutation(
      {
        pool: txPool,
        organizationId: orgId,
        operationName: "customerSales.upsertCustomerSale",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const outcome = await upsertCustomerSaleInTransaction({
          tx,
          session,
          args,
          expectedVersion,
        });
        return {
          result: outcome.result,
          touchedSyncIds: outcome.touchedSyncIds,
          entityKinds: outcome.entityKinds,
        };
      },
    );
  } finally {
    if (!pool) await txPool.end().catch(() => undefined);
  }
};

const deleteCustomerSale: RpcHandler = async ({ db, env, session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation<{ success: boolean; id?: string }>(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "customerSales.deleteCustomerSale",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const initialSale = await getSaleRow(tx, orgId, String(args.id));
        if (!initialSale) throw new HttpError(404, "Sale not found");
        const initialImpacts = await loadCustomerSaleStockImpacts(
          tx,
          orgId,
          initialSale.publicId,
        );
        await lockMutationResources(tx, [
          { table: "customer_sales", publicId: initialSale.publicId },
          ...(initialSale.customerPublicId
            ? [{ table: "customers", publicId: initialSale.customerPublicId }]
            : []),
          ...initialImpacts.map((impact) => ({
            table: "inventory_items",
            publicId: impact.inventoryItemId,
          })),
        ]);

        const sale = await getSaleRow(tx, orgId, initialSale.publicId);
        if (!sale) throw new HttpError(404, "Sale not found");
        if (sale.deletedAt != null) {
          return {
            result: { success: true, id: sale.publicId },
            touchedSyncIds: [String(sale.syncId ?? args.syncId ?? sale.publicId)],
            entityKinds: ["customerSales"],
          };
        }

        const deletedItemsSnapshot = (
          await loadActiveSaleItems(tx, orgId, sale.publicId)
        ).map(snapshotItem);
        const impacts = await loadCustomerSaleStockImpacts(tx, orgId, sale.publicId);
        const deletedImpactsSnapshot = impacts.map(snapshotImpact);
        const customer = sale.customerPublicId
          ? await getCustomer(tx, orgId, sale.customerPublicId)
          : null;
        await applyCustomerDelta(
          tx,
          customer,
          -Number(sale.amount ?? 0),
          -1,
          undefined,
          userId,
        );
        if (impacts.length) {
          await applyCustomerSaleStockImpacts(tx, {
            organizationId: orgId,
            salePublicId: sale.publicId,
            impacts,
            userId,
            reverse: true,
            notes: "Customer sale reversal on delete",
          });
          await deleteCustomerSaleStockImpacts(tx, { impacts, userId });
        }

        const now = Date.now();
        for (const item of await loadActiveSaleItems(tx, orgId, sale.publicId)) {
          await tx.update(customerSaleItems)
            .set({
              deletedAt: now,
              deletedByUserId: userId,
              version: atomicVersionIncrement(customerSaleItems.version),
              updatedByUserId: userId,
              updatedAt: now,
            })
            .where(eq(customerSaleItems.id, item.id));
        }
        const deleted = await tx.update(customerSales)
          .set({
            deletedAt: now,
            deletedByUserId: userId,
            version: atomicVersionIncrement(customerSales.version),
            updatedByUserId: userId,
            updatedAt: now,
          })
          .where(
            expectedVersion == null
              ? eq(customerSales.id, sale.id)
              : and(
                  eq(customerSales.id, sale.id),
                  eq(customerSales.version, expectedVersion),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: () => getSaleRow(tx, orgId, sale.publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              version: current.version,
              deletedAt: current.deletedAt,
            }),
          });
        }

        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "delete",
            entityType: "customer_sale",
            before: {
              ...sale,
              items: deletedItemsSnapshot,
              stockImpacts: deletedImpactsSnapshot,
            },
            after: null,
          },
        );
        return {
          result: { success: true },
          touchedSyncIds: [String(sale.syncId ?? args.syncId ?? sale.publicId)],
          entityKinds: CUSTOMER_SALE_ENTITY_KINDS,
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const customerSaleHandlers: Record<string, RpcHandler> = {
  "customerSales.listCustomerSales": listCustomerSales,
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.deleteCustomerSale": deleteCustomerSale,
};

export const customerSaleMutations = [
  "customerSales.upsertCustomerSale",
  "customerSales.deleteCustomerSale",
];
