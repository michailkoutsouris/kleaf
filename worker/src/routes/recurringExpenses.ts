// Recurring expense templates (rent, utilities, subscriptions). No cron on
// Workers, so nothing auto-posts: `generateDue` creates the actual bill (a
// header-only purchase order — same model as a Core/Expenses bill) and
// advances nextDueDate by the cadence. Due items also surface via
// reminders.listReminders.
import { and, asc, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { businessCurrency } from "../lib/businessCurrency";
import {
  purchaseOrders,
  recurringExpenses,
  inventorySuppliers,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";
import { dateInTimeZone } from "../lib/zonedDateTime";

type Recurring = typeof recurringExpenses.$inferSelect;

const CADENCES = ["weekly", "monthly", "quarterly", "yearly"] as const;
type Cadence = (typeof CADENCES)[number];

const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Math.round(f * 100) / 100;
};

/** Advance an ISO date (YYYY-MM-DD) by one cadence period. */
function advanceDate(iso: string, cadence: Cadence): string {
  const [y, m, d] = iso.split("-").map(Number);
  const base = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  if (cadence === "weekly") base.setUTCDate(base.getUTCDate() + 7);
  else if (cadence === "monthly") base.setUTCMonth(base.getUTCMonth() + 1);
  else if (cadence === "quarterly") base.setUTCMonth(base.getUTCMonth() + 3);
  else base.setUTCFullYear(base.getUTCFullYear() + 1);
  return dateInTimeZone("UTC", base); // calendar arithmetic on a UTC midnight
}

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
  const row = rows[0];
  return row ?? null;
}

const listRecurringExpenses: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(recurringExpenses)
    .where(eq(recurringExpenses.organizationId, session.organizationId))
    .orderBy(asc(recurringExpenses.nextDueDate));
  return rows.filter((r) => r.deletedAt == null).map(mapRecurring);
};

const upsertRecurringExpense: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Name is required");
  const cadence = CADENCES.includes(String(args.cadence) as Cadence)
    ? (String(args.cadence) as Cadence)
    : "monthly";
  const nextDueDate = String(args.nextDueDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) throw new HttpError(400, "Valid next due date is required");

  const payload = {
    name,
    supplierId: toOptionalString(args.supplierId) ?? null,
    amount: money(args.amount, 0),
    cadence,
    nextDueDate,
    isActive: args.isActive === undefined ? true : Boolean(args.isActive),
    notes: toOptionalString(args.notes) ?? null,
  };
  const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "recurringExpenses.upsertRecurringExpense", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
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
      const result = mapRecurring(saved);
      return { result, entityKinds: ["recurringExpenses"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
    },
  );
};

const deleteRecurringExpense: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "recurringExpenses.deleteRecurringExpense", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" } },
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

// Generate the actual bill (header-only PO) for a recurring expense, then
// advance nextDueDate. Bill creation + template advance commit together.
const generateRecurringExpenseBill: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "recurringExpenses.generateRecurringExpenseBill", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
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
    const billPublicId = args.billId ? normalizePublicId(String(args.billId)) : await allocatePublicId("purchaseOrders", async (c) => (await tx.select({ id: purchaseOrders.id }).from(purchaseOrders).where(and(eq(purchaseOrders.organizationId, orgId), eq(purchaseOrders.publicId, c))).limit(1)).length > 0);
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
      currency: await businessCurrency(tx, orgId),
      notes: `${rec.name}${rec.notes ? ` — ${rec.notes}` : ""}`,
      createdAt: now,
      ...buildCreateSyncFields({ now, userId, syncId: billPublicId }),
    });
    const rows = await tx.update(recurringExpenses).set({ nextDueDate: advanceDate(rec.nextDueDate, rec.cadence as Cadence), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(recurringExpenses.version) }).where(and(eq(recurringExpenses.organizationId, orgId), eq(recurringExpenses.publicId, rec.publicId), eq(recurringExpenses.version, expectedVersion ?? rec.version), isNull(recurringExpenses.deletedAt))).returning();
    await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? rec.version, loadCurrent: () => findByPublicId(tx, orgId, rec.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, nextDueDate: record.nextDueDate, deletedAt: record.deletedAt }) });
    const out = { billId: billPublicId, generatedForDate: billDate };
    await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "purchase_order", before: null, after: { publicId: billPublicId, notes: rec.name } });
    return { result: out, entityKinds: ["purchaseOrders", "recurringExpenses"], touchedSyncIds: [String(rec.syncId ?? rec.publicId), billPublicId] };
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
