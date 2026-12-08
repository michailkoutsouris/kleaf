// Recurring expenses on the business file (ADR-0002): rent, utilities,
// subscriptions. Nothing posts on its own: the owner posts a due one, which
// creates its expense (a header-only purchase order, the Expenses tab's model)
// and moves the next due date on by the cadence in the same write transaction.
import { and, asc, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { addDays, addMonths } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { inventorySuppliers, purchaseOrders, recurringExpenses, roundTo } from "../local/schema";
import { HttpError } from "../session";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler as RpcHandler } from "./types";

type Recurring = typeof recurringExpenses.$inferSelect;

const CADENCES = ["weekly", "monthly", "quarterly", "yearly"] as const;
type Cadence = (typeof CADENCES)[number];

const money = (v: unknown) => (Number.isFinite(Number(v)) ? roundTo(Number(v), 2) : 0);

/** A due date (YYYY-MM-DD) moved on by one cadence period. */
const advanceDate = (date: string, cadence: Cadence) =>
  cadence === "weekly" ? addDays(date, 7) : addMonths(date, { monthly: 1, quarterly: 3, yearly: 12 }[cadence]);

function mapRecurring(row: Recurring) {
  return {
    id: row.publicId,
    name: row.name,
    supplierId: row.supplierId ?? null,
    amount: Number(row.amount ?? 0),
    cadence: row.cadence,
    nextDueDate: row.nextDueDate,
    isActive: row.isActive !== false,
    notes: row.notes ?? undefined,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? row.createdAt,
  };
}

async function findByPublicId(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(recurringExpenses)
    .where(and(eq(recurringExpenses.organizationId, orgId), eq(recurringExpenses.publicId, norm)))
    .limit(1);
  return rows[0] ?? null;
}

const listRecurringExpenses: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(recurringExpenses)
    .where(eq(recurringExpenses.organizationId, session.organizationId))
    .orderBy(asc(recurringExpenses.nextDueDate));
  return rows.filter((r) => r.deletedAt == null).map(mapRecurring);
};

const upsertRecurringExpense: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Name is required");
  const cadence = CADENCES.includes(String(args.cadence) as Cadence)
    ? (String(args.cadence) as Cadence)
    : "monthly";
  const payload = {
    name,
    supplierId: toOptionalString(args.supplierId) ?? null,
    amount: money(args.amount),
    cadence,
    nextDueDate: String(args.nextDueDate), // a calendar date: its schema refuses any other
    isActive: args.isActive === undefined ? true : Boolean(args.isActive),
    notes: toOptionalString(args.notes) ?? null,
  };
  const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "recurringExpenses.upsertRecurringExpense", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      if (requestedId) await lockMutationResources(tx, [{ table: "recurring_expenses", publicId: requestedId }]);
      const existing = requestedId ? await findByPublicId(tx, orgId, requestedId) : null;
      const publicId = existing?.publicId ?? requestedId ?? await allocatePublicId("recurringExpenses", async (c) => (await findByPublicId(tx, orgId, c)) !== null);
      const now = Date.now();
      let saved: Recurring;
      if (existing) {
        const rows = await tx.update(recurringExpenses).set({ ...payload, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.organizationId, orgId), eq(recurringExpenses.publicId, publicId), eq(recurringExpenses.version, expectedVersion ?? existing.version), isNull(recurringExpenses.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => findByPublicId(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, nextDueDate: record.nextDueDate, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(recurringExpenses).values({ organizationId: orgId, publicId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload });
        saved = (await findByPublicId(tx, orgId, publicId))!;
      }
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "recurring_expense", before: existing, after: saved } : { action: "create", entityType: "recurring_expense", before: null, after: saved });
      return { result: mapRecurring(saved), entityKinds: ["recurringExpenses"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
    },
  );
};

const deleteRecurringExpense: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "recurringExpenses.deleteRecurringExpense", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "recurring_expenses", publicId: String(args.id) }]);
      const existing = await findByPublicId(tx, orgId, String(args.id));
      const result = { success: true };
      if (!existing || existing.deletedAt != null) return { result, entityKinds: ["recurringExpenses"], touchedSyncIds: [String(existing?.syncId ?? args.id)] };
      const now = Date.now();
      const rows = await tx.update(recurringExpenses).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.organizationId, orgId), eq(recurringExpenses.publicId, existing.publicId), eq(recurringExpenses.version, expectedVersion ?? existing.version), isNull(recurringExpenses.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => findByPublicId(tx, orgId, existing.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "recurring_expense", before: existing, after: null });
      return { result, entityKinds: ["recurringExpenses"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    },
  );
};

// Post a recurring expense: create its expense (a header-only purchase order
// dated on the due date), then move the next due date on. Both commit together.
const generateRecurringExpenseBill: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "recurringExpenses.generateRecurringExpenseBill", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "recurring_expenses", publicId: String(args.id) }, ...(args.billId ? [{ table: "purchase_orders", publicId: String(args.billId) }] : [])]);
      const rec = await findByPublicId(tx, orgId, String(args.id));
      if (!rec || rec.deletedAt != null) throw new HttpError(404, "Recurring expense not found");
      const now = Date.now();
      const amount = Number(rec.amount ?? 0);
      const billDate = rec.nextDueDate;
      let supplierPublicId: string | null = null;
      if (rec.supplierId) {
        const norm = safeNormalizePublicId(rec.supplierId);
        const supRows = norm ? await tx.select().from(inventorySuppliers).where(and(eq(inventorySuppliers.organizationId, orgId), eq(inventorySuppliers.publicId, norm))).limit(1) : [];
        supplierPublicId = supRows[0] && supRows[0].deletedAt == null ? supRows[0].publicId : null;
      }
      const findOrder = async (publicId: string) => (await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.organizationId, orgId), eq(purchaseOrders.publicId, publicId))).limit(1))[0];
      const billPublicId = args.billId ? normalizePublicId(String(args.billId)) : await allocatePublicId("purchaseOrders", async (c) => (await findOrder(c)) !== undefined);
      if (await findOrder(billPublicId)) throw new HttpError(409, "Purchase order ID already exists");
      await tx.insert(purchaseOrders).values({
        organizationId: orgId,
        publicId: billPublicId,
        supplierId: supplierPublicId ?? "",
        status: "draft",
        orderDate: billDate,
        paymentStatus: "unpaid",
        paidAmount: 0,
        shippingCost: 0,
        discountAmount: 0,
        subtotal: amount,
        taxAmount: 0,
        totalAmount: amount,
        currency: await readBusinessCurrency(tx, orgId),
        notes: `${rec.name}${rec.notes ? ` — ${rec.notes}` : ""}`,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId, syncId: billPublicId }),
      });
      const rows = await tx.update(recurringExpenses).set({ nextDueDate: advanceDate(rec.nextDueDate, rec.cadence as Cadence), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.organizationId, orgId), eq(recurringExpenses.publicId, rec.publicId), eq(recurringExpenses.version, expectedVersion ?? rec.version), isNull(recurringExpenses.deletedAt))).returning();
      const advanced = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? rec.version, loadCurrent: () => findByPublicId(tx, orgId, rec.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, nextDueDate: record.nextDueDate, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "purchase_order", before: null, after: (await findOrder(billPublicId))! });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "recurring_expense", before: rec, after: advanced });
      return { result: { billId: billPublicId, generatedForDate: billDate }, entityKinds: ["purchaseOrders", "recurringExpenses"], touchedSyncIds: [String(rec.syncId ?? rec.publicId), billPublicId] };
    },
  );
};

export const recurringExpenseHandlers: Record<string, RpcHandler> = {
  "recurringExpenses.listRecurringExpenses": listRecurringExpenses,
  "recurringExpenses.upsertRecurringExpense": upsertRecurringExpense,
  "recurringExpenses.deleteRecurringExpense": deleteRecurringExpense,
  "recurringExpenses.generateRecurringExpenseBill": generateRecurringExpenseBill,
};

export const recurringExpenseMutations = [
  "recurringExpenses.upsertRecurringExpense",
  "recurringExpenses.deleteRecurringExpense",
  "recurringExpenses.generateRecurringExpenseBill",
];
