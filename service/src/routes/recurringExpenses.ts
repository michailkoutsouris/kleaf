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
import { atomicVersionIncrement, runMutation } from "../local/mutations";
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

async function findByPublicId(db: Db, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(recurringExpenses)
    .where(and(eq(recurringExpenses.publicId, norm)))
    .limit(1);
  return rows[0] ?? null;
}

const listRecurringExpenses: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(recurringExpenses)
    .orderBy(asc(recurringExpenses.nextDueDate));
  return rows.filter((r) => r.deletedAt == null).map(mapRecurring);
};

const upsertRecurringExpense: RpcHandler = async ({ pool, session, args }) => {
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
  return runMutation(
    { pool, operationName: "recurringExpenses.upsertRecurringExpense", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const existing = requestedId ? await findByPublicId(tx, requestedId) : null;
      const publicId = existing?.publicId ?? requestedId ?? await allocatePublicId("recurringExpenses", async (c) => (await findByPublicId(tx, c)) !== null);
      const now = Date.now();
      let saved: Recurring;
      if (existing) {
        const rows = await tx.update(recurringExpenses).set({ ...payload, updatedAt: now, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.publicId, publicId), eq(recurringExpenses.version, expectedVersion ?? existing.version), isNull(recurringExpenses.deletedAt))).returning();
        saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => findByPublicId(tx, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, nextDueDate: record.nextDueDate, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(recurringExpenses).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload });
        saved = (await findByPublicId(tx, publicId))!;
      }
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "recurring_expense", before: existing, after: saved } : { action: "create", entityType: "recurring_expense", before: null, after: saved });
      return { result: mapRecurring(saved)};
    },
  );
};

const deleteRecurringExpense: RpcHandler = async ({ pool, session, args }) => {
  return runMutation(
    { pool, operationName: "recurringExpenses.deleteRecurringExpense", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const existing = await findByPublicId(tx, String(args.id));
      const result = { success: true };
      if (!existing || existing.deletedAt != null) return { result};
      const now = Date.now();
      const rows = await tx.update(recurringExpenses).set({ deletedAt: now, updatedAt: now, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.publicId, existing.publicId), eq(recurringExpenses.version, expectedVersion ?? existing.version), isNull(recurringExpenses.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => findByPublicId(tx, existing.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "recurring_expense", before: existing, after: null });
      return { result};
    },
  );
};

// Post a recurring expense: create its expense (a header-only purchase order
// dated on the due date), then move the next due date on. Both commit together.
const generateRecurringExpenseBill: RpcHandler = async ({ session, args, pool }) => {
  return runMutation(
    { pool, operationName: "recurringExpenses.generateRecurringExpenseBill", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const rec = await findByPublicId(tx, String(args.id));
      if (!rec || rec.deletedAt != null) throw new HttpError(404, "Recurring expense not found");
      const now = Date.now();
      const amount = Number(rec.amount ?? 0);
      const billDate = rec.nextDueDate;
      let supplierPublicId: string | null = null;
      if (rec.supplierId) {
        const norm = safeNormalizePublicId(rec.supplierId);
        const supRows = norm ? await tx.select().from(inventorySuppliers).where(and(eq(inventorySuppliers.publicId, norm))).limit(1) : [];
        supplierPublicId = supRows[0] && supRows[0].deletedAt == null ? supRows[0].publicId : null;
      }
      const findOrder = async (publicId: string) => (await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.publicId, publicId))).limit(1))[0];
      const billPublicId = args.billId ? normalizePublicId(String(args.billId)) : await allocatePublicId("purchaseOrders", async (c) => (await findOrder(c)) !== undefined);
      if (await findOrder(billPublicId)) throw new HttpError(409, "Purchase order ID already exists");
      await tx.insert(purchaseOrders).values({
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
        currency: await readBusinessCurrency(tx),
        notes: `${rec.name}${rec.notes ? ` — ${rec.notes}` : ""}`,
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
      const rows = await tx.update(recurringExpenses).set({ nextDueDate: advanceDate(rec.nextDueDate, rec.cadence as Cadence), updatedAt: now, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.publicId, rec.publicId), eq(recurringExpenses.version, expectedVersion ?? rec.version), isNull(recurringExpenses.deletedAt))).returning();
      const advanced = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? rec.version, loadCurrent: () => findByPublicId(tx, rec.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, nextDueDate: record.nextDueDate, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "purchase_order", before: null, after: (await findOrder(billPublicId))! });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "recurring_expense", before: rec, after: advanced });
      return { result: { billId: billPublicId, generatedForDate: billDate } };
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
