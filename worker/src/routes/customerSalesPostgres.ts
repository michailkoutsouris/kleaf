// The Postgres sale save that quotes.convertToSale still runs inside its own
// transaction until "Quotes on SQLite"; customer sales themselves run on the
// business file (./customerSales.ts).
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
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
  loadCustomerSaleStockImpacts,
  persistCustomerSaleStockImpacts,
  resolveCustomerSaleStockImpacts,
} from "../lib/customerSaleStock";
import { logEntityActivity } from "../lib/activity";
import {
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError, type OrgSession } from "../session";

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
