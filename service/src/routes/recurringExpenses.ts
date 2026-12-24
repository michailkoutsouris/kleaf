// Recurring expenses on the business file (ADR-0002): rent, utilities,
// subscriptions. Nothing posts on its own: the owner posts a due one, which
// creates its expense (a purchase order of kind expense, the Expenses tab's model)
// and steps the next due date from its first due date using RecurrenceRule in
// the same write transaction.
import { asc } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import { logEntityActivity } from "../local/activity";
import { runMutation } from "../local/mutations";
import { inventorySuppliers, recurringExpenses, createStamp } from "../local/schema";
import { readSettings } from "../local/business-settings";
import { roundMoney } from "../../../src/shared/rounding";
import {
  DEFAULT_RECURRING_EXPENSE_RECURRENCE,
  normalizeRecurrence,
  nthRecurrenceDate,
  type RecurrenceRule,
} from "../../../src/shared/recurrence";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, recordNotFound, requireRecord, softDelete, updateVersioned } from "../local/entity-store";
import { createPurchaseOrder } from "./purchaseOrders";

type Recurring = typeof recurringExpenses.$inferSelect;

const money = (v: unknown, currency: string) => (Number.isFinite(Number(v)) ? roundMoney(Number(v), currency) : 0);

/** Strips weekdays: recurring expenses step by period from their first due date. */
const expenseRecurrence = (value: unknown): RecurrenceRule | undefined => {
  const rule = normalizeRecurrence(value);
  if (!rule) return undefined;
  const { weekdays: _weekdays, ...rest } = rule;
  return rest;
};

/** Whether a rule has nothing left to post: its count reached, or its next date past its last. */
const hasEnded = (rule: RecurrenceRule, postedCount: number, nextDueDate: string) =>
  (rule.count != null && postedCount >= rule.count) || (rule.until != null && nextDueDate > rule.until);

function mapRecurring(row: Recurring) {
  return {
    id: row.publicId,
    name: row.name,
    supplierId: row.supplierId ?? null,
    amount: row.amount ?? 0,
    recurrence: row.recurrence,
    firstDueDate: row.firstDueDate,
    postedCount: row.postedCount,
    nextDueDate: row.nextDueDate,
    isActive: row.isActive !== false,
    notes: row.notes ?? undefined,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const getRecurringExpense = defineHandler("recurringExpenses.getRecurringExpense", async ({ db, args }) => {
  const row = await findLive(db, recurringExpenses, args.id);
  return row ? mapRecurring(row) : null;
});

const listRecurringExpenses = defineHandler("recurringExpenses.listRecurringExpenses", async ({ db }) => {
  const rows = await db
    .select()
    .from(recurringExpenses)
    .orderBy(asc(recurringExpenses.nextDueDate));
  return rows.filter((r) => r.deletedAt == null).map(mapRecurring);
});

const upsertRecurringExpense = defineHandler("recurringExpenses.upsertRecurringExpense", async ({ pool, session, args }) => {
  const name: string = args.name;
  const requestedRecurrence = expenseRecurrence(args.recurrence);
  const requestedId = args.id ? normalizePublicId(args.id) : null;
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = requestedId ? await findForUpsert(tx, recurringExpenses, requestedId, expectedVersion) : null;
      const publicId = existing?.publicId ?? requestedId ?? allocatePublicId(tx, "recurringExpenses");
      const recurrence = requestedRecurrence ?? existing?.recurrence ?? DEFAULT_RECURRING_EXPENSE_RECURRENCE;
      // Another date or period starts the count again from the date given; another end keeps both (a 31st stays a 31st).
      const restarts =
        !existing ||
        args.nextDueDate !== existing.nextDueDate ||
        recurrence.frequency !== existing.recurrence.frequency ||
        recurrence.interval !== existing.recurrence.interval;
      const postedCount = restarts ? 0 : existing.postedCount;
      const endChanged = existing != null && (recurrence.count !== existing.recurrence.count || recurrence.until !== existing.recurrence.until);
      const isActive = restarts || endChanged ? !hasEnded(recurrence, postedCount, args.nextDueDate) : existing.isActive;
      const requestedSupplierId = toOptionalString(args.supplierId);
      const supplier = requestedSupplierId ? await findLive(tx, inventorySuppliers, requestedSupplierId) : null;
      if (requestedSupplierId && !supplier) throw recordNotFound("inventory_supplier");
      const { currency } = await readSettings(tx);
      const payload = {
        name,
        supplierId: supplier?.publicId ?? null,
        amount: money(args.amount, currency),
        recurrence,
        firstDueDate: restarts ? args.nextDueDate : existing.firstDueDate,
        postedCount,
        nextDueDate: args.nextDueDate, // a calendar date: its schema refuses any other
        isActive: args.isActive === undefined ? isActive : Boolean(args.isActive),
        notes: toOptionalString(args.notes) ?? null,
      };
      const now = Date.now();
      let saved: Recurring;
      if (existing) {
        saved = await updateVersioned(tx, recurringExpenses, existing, expectedVersion, payload);
      } else {
        await tx.insert(recurringExpenses).values({ publicId, ...createStamp(now), ...payload });
        saved = (await findByPublicId(tx, recurringExpenses, publicId))!;
      }
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "recurring_expense", before: existing, after: saved } : { action: "create", entityType: "recurring_expense", before: null, after: saved });
      return { result: mapRecurring(saved) };
    },
  );
});

const deleteRecurringExpense = defineHandler("recurringExpenses.deleteRecurringExpense", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, recurringExpenses, { id: args.id, expectedVersion, entityType: "recurring_expense" });
    return { result: { success: true } };
  }));

// Post a recurring expense: create its expense (a purchase order of kind expense
// dated on the due date), then step the next due date from firstDueDate. Both commit together.
const generateRecurringExpenseBill = defineHandler("recurringExpenses.generateRecurringExpenseBill", async ({ session, args, pool }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const rec = await requireRecord(tx, recurringExpenses, args.id, "recurring_expense", expectedVersion);
      const billDate = rec.nextDueDate;
      // A recurring expense with no supplier, or one since deleted, posts an expense without one.
      const supplier = rec.supplierId ? await findLive(tx, inventorySuppliers, rec.supplierId) : null;
      const bill = await createPurchaseOrder({ db: tx, session, args }, {
        publicId: args.billId || null,
        kind: "expense",
        supplierId: supplier?.publicId ?? null,
        orderDate: billDate,
        notes: `${rec.name}${rec.notes ? ` — ${rec.notes}` : ""}`,
        amount: rec.amount ?? 0,
      });
      const nextCount = rec.postedCount + 1;
      const nextDueDate = nthRecurrenceDate(rec.recurrence, rec.firstDueDate, nextCount);
      const advanced = await updateVersioned(tx, recurringExpenses, rec, expectedVersion, {
        nextDueDate,
        postedCount: nextCount,
        ...(hasEnded(rec.recurrence, nextCount, nextDueDate) ? { isActive: false } : {}),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "recurring_expense", before: rec, after: advanced });
      return { result: { billId: bill.publicId, generatedForDate: billDate } };
    },
  );
});

export const recurringExpenseHandlers = {
  "recurringExpenses.getRecurringExpense": getRecurringExpense,
  "recurringExpenses.listRecurringExpenses": listRecurringExpenses,
  "recurringExpenses.upsertRecurringExpense": upsertRecurringExpense,
  "recurringExpenses.deleteRecurringExpense": deleteRecurringExpense,
  "recurringExpenses.generateRecurringExpenseBill": generateRecurringExpenseBill,
} satisfies RpcTable<RpcHandler>;
