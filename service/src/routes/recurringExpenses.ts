// Recurring expenses on the business file (ADR-0002): rent, utilities,
// subscriptions. Nothing posts on its own: the owner posts a due one, which
// creates its expense (a purchase order of kind expense, the Expenses tab's model)
// and moves the next due date on by the cadence in the same write transaction.
import { asc } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { addDays, addMonths } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import { runMutation } from "../local/mutations";
import { inventorySuppliers, purchaseOrders, recurringExpenses, roundTo } from "../local/schema";
import { HttpError } from "../session";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned } from "../local/entity-store";
import { resolveLocation } from "./locations";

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

const listRecurringExpenses = defineHandler(async ({ db, session }) => {
  const rows = await db
    .select()
    .from(recurringExpenses)
    .orderBy(asc(recurringExpenses.nextDueDate));
  return rows.filter((r) => r.deletedAt == null).map(mapRecurring);
});

const upsertRecurringExpense = defineHandler(async ({ pool, session, args }) => {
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
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = requestedId ? await findForUpsert(tx, recurringExpenses, requestedId, expectedVersion) : null;
      const publicId = existing?.publicId ?? requestedId ?? allocatePublicId(tx, "recurringExpenses");
      const now = Date.now();
      let saved: Recurring;
      if (existing) {
        saved = await updateVersioned(tx, recurringExpenses, existing, expectedVersion, payload);
      } else {
        await tx.insert(recurringExpenses).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload });
        saved = (await findByPublicId(tx, recurringExpenses, publicId))!;
      }
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "recurring_expense", before: existing, after: saved } : { action: "create", entityType: "recurring_expense", before: null, after: saved });
      return { result: mapRecurring(saved)};
    },
  );
});

const deleteRecurringExpense = defineHandler(async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, recurringExpenses, { id: args.id, expectedVersion, what: "Recurring expense", entityType: "recurring_expense" });
    return { result: { success: true } };
  }));

// Post a recurring expense: create its expense (a purchase order of kind expense
// dated on the due date), then move the next due date on. Both commit together.
const generateRecurringExpenseBill = defineHandler(async ({ session, args, pool }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const rec = await requireRecord(tx, recurringExpenses, args.id, "Recurring expense", expectedVersion);
      const now = Date.now();
      const amount = Number(rec.amount ?? 0);
      const billDate = rec.nextDueDate;
      const supplier = rec.supplierId ? await findLive(tx, inventorySuppliers, rec.supplierId) : null;
      const billPublicId = args.billId ? normalizePublicId(String(args.billId)) : allocatePublicId(tx, "purchaseOrders");
      if (await findByPublicId(tx, purchaseOrders, billPublicId)) throw new HttpError(409, "Purchase order ID already exists");
      await tx.insert(purchaseOrders).values({
        publicId: billPublicId,
        // An expense with no supplier stores "" like a hand-entered one (the column is not null).
        supplierId: supplier?.publicId ?? "",
        kind: "expense",
        locationId: await resolveLocation(tx, undefined),
        status: "draft",
        orderDate: billDate,
        paymentStatus: "unpaid",
        paidAmount: 0,
        shippingCost: 0,
        discountAmount: 0,
        subtotal: amount,
        taxAmount: 0,
        totalAmount: amount,
        currency: (await readSettings(tx)).currency,
        notes: `${rec.name}${rec.notes ? ` — ${rec.notes}` : ""}`,
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
      const advanced = await updateVersioned(tx, recurringExpenses, rec, expectedVersion, { nextDueDate: advanceDate(rec.nextDueDate, rec.cadence as Cadence) });
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "purchase_order", before: null, after: (await findByPublicId(tx, purchaseOrders, billPublicId))! });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "recurring_expense", before: rec, after: advanced });
      return { result: { billId: billPublicId, generatedForDate: billDate } };
    },
  );
});

export const recurringExpenseHandlers = {
  "recurringExpenses.listRecurringExpenses": listRecurringExpenses,
  "recurringExpenses.upsertRecurringExpense": upsertRecurringExpense,
  "recurringExpenses.deleteRecurringExpense": deleteRecurringExpense,
  "recurringExpenses.generateRecurringExpenseBill": generateRecurringExpenseBill,
} satisfies RpcTable<RpcHandler>;
