// What was received for a sale, or paid for an order or expense: its payments (PAY-), and the sums
// the record keeps of them (`paid_amount`, `payment_status` and the last payment's method), which
// every report, list and balance reads. Payments are written only here, and the sums always come
// from them (`paidSums`). A payment changes no line, tax or stock.
//
// A payment made while its sale or order is saved belongs to that save: the record's History
// snapshot lists it under `payments`. One recorded by itself (`recordPayment`) has its own entry.
import { and, eq, isNull } from "drizzle-orm";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { HttpError } from "../lib/rpc-error";
import { paymentStatusFor } from "../../../src/shared/balances";
import { moneyDecimals, roundMoney } from "../../../src/shared/rounding";
import { saleTotal } from "../../../src/shared/sale-returns";
import type { PaymentMethod, PaymentStatus } from "../../../src/shared/vocabularies";
import { logEntityActivity } from "./activity";
import type { LocalDb } from "./database";
import { asEntered, recordNotFound, type HistoryCtx } from "./entity-store";
import { NEXT_VERSION } from "./mutations";
import { createStamp, customerSales, payments, purchaseOrders, type CustomerSale, type Payment } from "./schema";

/** The records money is received or paid for. */
export type PaidKind = "customer_sale" | "purchase_order";

/** A record as its payments are counted against it: what it comes to, and in which currency. */
export interface PaidRecord {
  kind: PaidKind;
  publicId: string;
  /** What it comes to by now: a sale's without what came back of it. */
  total: number;
  currency: string | null;
  /** What was paid back for goods that came back (./sale-returns.ts): the payments, less this, are what is paid. */
  refunded?: number;
}

/** A sale as its payments are counted against it. */
export const paidSale = (sale: Pick<CustomerSale, "publicId" | "amount" | "returnedAmount" | "refundedAmount" | "currency">): PaidRecord => ({
  kind: "customer_sale", publicId: sale.publicId, total: saleTotal(sale, sale.currency), currency: sale.currency, refunded: sale.refundedAmount,
});

/** What a record keeps of its payments. */
export interface PaidSums {
  paidAmount: number;
  paymentStatus: PaymentStatus;
}

const parentColumn = { customer_sale: payments.customerSaleId, purchase_order: payments.purchaseOrderId } as const;
const parentOf = ({ kind, publicId }: Pick<PaidRecord, "kind" | "publicId">) =>
  kind === "customer_sale" ? { customerSaleId: publicId } : { purchaseOrderId: publicId };

/** A record's live payments, by date and then as they were entered: the last one is the latest. */
const livePayments = (db: LocalDb, { kind, publicId }: Pick<PaidRecord, "kind" | "publicId">): Payment[] =>
  db
    .select()
    .from(payments)
    .where(and(eq(parentColumn[kind], publicId), isNull(payments.deletedAt)))
    .orderBy(payments.paidOn, asEntered)
    .all();

const sumOf = (rows: readonly Pick<Payment, "amount">[], currency: string | null) => roundMoney(rows.reduce((sum, row) => sum + row.amount, 0), currency);

/** What is paid of a record by now: its payments, less what was paid back. */
const paidNow = (rows: readonly Pick<Payment, "amount">[], { currency, refunded }: Pick<PaidRecord, "currency" | "refunded">) => roundMoney(sumOf(rows, currency) - (refunded ?? 0), currency);

/** An amount as a refusal names it: the figure, then the currency's code. */
const amountText = (amount: number, currency: string | null) => [amount.toFixed(moneyDecimals(currency)), currency].filter(Boolean).join(" ");

/**
 * What the record's payments add up to, for the save that writes it on the record. Refuses a total
 * below what is paid: money that came in does not go away with an edit, and payments below what was
 * paid back out of them. A record that comes to nothing keeps the `status` it was given.
 */
export function paidSums(db: LocalDb, record: PaidRecord, status: PaymentStatus): PaidSums {
  const paidAmount = paidNow(livePayments(db, record), record);
  const total = roundMoney(record.total, record.currency);
  if (paidAmount < 0) {
    throw new HttpError(409, "{{refunded}} of this sale was paid back, so its payments cannot come to less. Delete the return first", { refunded: amountText(record.refunded ?? 0, record.currency) });
  }
  if (paidAmount > Math.max(0, total)) {
    throw new HttpError(409, "{{paid}} is already paid, which is more than the total of {{total}}. Lower or remove a payment first", {
      paid: amountText(paidAmount, record.currency),
      total: amountText(total, record.currency),
    });
  }
  return { paidAmount, paymentStatus: total > 0 ? paymentStatusFor(paidAmount, total) : status };
}

/**
 * What a save says is paid by now: all of the total or nothing by its `paymentStatus`, else its
 * `paidAmount` (never more than the total). Undefined when it says neither, or only sends back the
 * sums that are `stored`: the payments then stay as they are, whatever the total became.
 */
export function paidTarget(
  { paidAmount, paymentStatus }: { paidAmount?: number | null; paymentStatus?: string | null },
  total: number,
  currency: string | null,
  stored?: { paidAmount: number | null; paymentStatus: PaymentStatus },
): number | undefined {
  if (stored && paymentStatus === stored.paymentStatus && paidAmount === (stored.paidAmount ?? 0)) return undefined;
  if (paymentStatus === "paid") return roundMoney(Math.max(0, total), currency);
  if (paymentStatus === "unpaid") return 0;
  return paidAmount == null ? undefined : roundMoney(Math.min(Math.max(0, paidAmount), Math.max(0, total)), currency);
}

/** How a payment that a save itself makes is entered. */
interface PaymentEntry {
  paidOn: string;
  paymentMethod: PaymentMethod | null;
  reference?: string | null;
}

/**
 * Brings what is paid of the record to `target`: one more payment for what is missing, or, when
 * less is paid than was entered, the latest payments lowered or removed (or the `first` entered).
 */
export function bringPaidTo(db: LocalDb, record: Pick<PaidRecord, "kind" | "publicId" | "currency" | "refunded">, target: number, entry: PaymentEntry, from: "latest" | "first" = "latest") {
  const rows = livePayments(db, record);
  const now = Date.now();
  let over = roundMoney(paidNow(rows, record) - target, record.currency);
  if (over < 0) {
    db.insert(payments).values({ publicId: allocatePublicId(db, "payments"), ...parentOf(record), ...entry, amount: -over, ...createStamp(now) }).run();
  }
  for (const row of from === "first" ? rows.sort((l, r) => l.createdAt - r.createdAt) : rows.reverse()) {
    if (over <= 0) break;
    const left = roundMoney(Math.max(0, row.amount - over), record.currency);
    over = roundMoney(over - (row.amount - left), record.currency);
    db.update(payments).set({ ...(left > 0 ? { amount: left } : { deletedAt: now }), version: NEXT_VERSION, updatedAt: now }).where(eq(payments.id, row.id)).run();
  }
}

/**
 * Lets the payments made with a record follow its correction: one dated on the record's own day
 * moves with that date, and a `method` that was changed (null to clear it) is the latest payment's.
 */
export function movePayments(db: LocalDb, record: Pick<PaidRecord, "kind" | "publicId">, change: { from: string | null; to: string | null; method?: PaymentMethod | null }) {
  const rows = livePayments(db, record);
  const latest = rows.at(-1);
  for (const row of rows) {
    const paidOn = change.to && row.paidOn === change.from ? change.to : row.paidOn;
    const paymentMethod = row === latest && change.method !== undefined ? change.method : row.paymentMethod;
    if (paidOn === row.paidOn && paymentMethod === row.paymentMethod) continue;
    db.update(payments).set({ paidOn, paymentMethod, version: NEXT_VERSION, updatedAt: Date.now() }).where(eq(payments.id, row.id)).run();
  }
}

/** A payment as every read gives it. */
export const paymentView = (row: Payment) => ({
  id: row.publicId,
  date: row.paidOn,
  amount: row.amount,
  paymentMethod: row.paymentMethod,
  reference: row.reference,
  notes: row.notes,
});

/** Each record's live payments as reads give them, by its id: one record's, or every one of the kind. */
export function paymentViews(db: LocalDb, kind: PaidKind, publicId?: string): Map<string, ReturnType<typeof paymentView>[]> {
  const column = parentColumn[kind];
  const rows = db.select().from(payments).where(and(publicId ? eq(column, publicId) : undefined, isNull(payments.deletedAt))).orderBy(payments.paidOn, asEntered).all();
  const byRecord = new Map<string, ReturnType<typeof paymentView>[]>();
  for (const row of rows) {
    const id = kind === "customer_sale" ? row.customerSaleId : row.purchaseOrderId;
    if (id) byRecord.set(id, [...(byRecord.get(id) ?? []), paymentView(row)]);
  }
  return byRecord;
}

/** What a payment's History snapshot inside its record's entry keeps, to put it back by. */
const snapshotPayment = ({ publicId, paidOn, amount, paymentMethod, reference, notes, createdAt }: Payment) => ({ publicId, paidOn, amount, paymentMethod, reference, notes, createdAt });
type PaymentSnapshot = ReturnType<typeof snapshotPayment>;

/** The record's payments as its own History entry lists them. */
export const snapshotPayments = (db: LocalDb, record: Pick<PaidRecord, "kind" | "publicId">) => livePayments(db, record).map(snapshotPayment);

/** The payment of `record` a call names. */
function paymentOf(db: LocalDb, record: PaidRecord, id: string): Payment {
  const publicId = normalizePublicId(id);
  const row = livePayments(db, record).find((one) => one.publicId === publicId);
  if (!row) throw recordNotFound("payment", id);
  return row;
}

/** Records a payment of `record`, or changes the one `paymentId` names, logs it as its own History entry and answers its id. */
export async function recordPayment(
  ctx: HistoryCtx,
  record: PaidRecord,
  args: { paymentId?: string | null; date: string; amount: number; paymentMethod?: PaymentMethod | null; reference?: string | null; notes?: string | null },
) {
  const { db } = ctx;
  const before = args.paymentId ? paymentOf(db, record, args.paymentId) : null;
  const amount = roundMoney(args.amount, record.currency);
  if (!(amount > 0)) throw new HttpError(400, "Amount must be greater than 0");
  const open = roundMoney(record.total - paidNow(livePayments(db, record), record) + (before?.amount ?? 0), record.currency);
  if (open <= 0) throw new HttpError(409, "Nothing is owed on this record any more");
  if (amount > open) throw new HttpError(409, "The payment is more than the {{open}} still owed", { open: amountText(open, record.currency) });
  const now = Date.now();
  const fields = {
    paidOn: args.date,
    amount,
    // Left out, an edit keeps them.
    paymentMethod: args.paymentMethod === undefined ? (before?.paymentMethod ?? null) : args.paymentMethod,
    reference: args.reference === undefined ? (before?.reference ?? null) : toOptionalString(args.reference),
    notes: args.notes === undefined ? (before?.notes ?? null) : toOptionalString(args.notes),
  };
  const after = before
    ? db.update(payments).set({ ...fields, version: NEXT_VERSION, updatedAt: now }).where(eq(payments.id, before.id)).returning().get()
    : db.insert(payments).values({ publicId: allocatePublicId(db, "payments"), ...parentOf(record), ...fields, ...createStamp(now) }).returning().get();
  await logEntityActivity(ctx, { action: before ? "update" : "create", entityType: "payment", before, after });
  return after.publicId;
}

/** Removes a payment of `record` and logs it as its own History entry. */
export async function removePayment(ctx: HistoryCtx, record: PaidRecord, paymentId: string) {
  const before = paymentOf(ctx.db, record, paymentId);
  const now = Date.now();
  ctx.db.update(payments).set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now }).where(eq(payments.id, before.id)).run();
  await logEntityActivity(ctx, { action: "delete", entityType: "payment", before, after: null });
}

/** The method a record shows: its latest payment's, else the one it was expected to be paid by. */
export const lastMethod = <M extends PaymentMethod | null>(db: LocalDb, record: Pick<PaidRecord, "kind" | "publicId">, expected: M): PaymentMethod | M =>
  livePayments(db, record).at(-1)?.paymentMethod ?? expected;

/** A live record and its sums, as an undo finds them; undefined once it is deleted. */
function storedRecord(db: LocalDb, kind: PaidKind, publicId: string) {
  if (kind === "customer_sale") {
    const row = db.select().from(customerSales).where(and(eq(customerSales.publicId, publicId), isNull(customerSales.deletedAt))).get();
    return row && { ...row, ...paidSale(row), kind, day: row.saleDate };
  }
  const row = db.select().from(purchaseOrders).where(and(eq(purchaseOrders.publicId, publicId), isNull(purchaseOrders.deletedAt))).get();
  return row && { ...row, kind, total: row.totalAmount ?? 0, refunded: 0, day: row.orderDate };
}

/** Writes the sums of a live record's payments on it, after an undo changed one or the other. */
function settle(db: LocalDb, record: NonNullable<ReturnType<typeof storedRecord>>) {
  // Nothing is owed on a sale that came back whole, whether or not it was ever paid.
  const cameBack = record.kind === "customer_sale" && record.returnedAmount > 0;
  const sums = paidSums(db, record, cameBack ? "paid" : record.paymentStatus);
  const paymentMethod = lastMethod(db, record, record.paymentMethod);
  if (sums.paidAmount === record.paidAmount && sums.paymentStatus === record.paymentStatus && paymentMethod === record.paymentMethod) return;
  const stamp = { version: NEXT_VERSION, updatedAt: Date.now() };
  if (record.kind === "customer_sale") {
    db.update(customerSales).set({ ...sums, paymentMethod: paymentMethod ?? undefined, ...stamp }).where(eq(customerSales.publicId, record.publicId)).run();
  } else {
    db.update(purchaseOrders).set({ ...sums, paymentMethod, ...stamp }).where(eq(purchaseOrders.publicId, record.publicId)).run();
  }
}

/** Writes a sale's sums on it after what came back of it changed. */
export function settleSale(db: LocalDb, publicId: string) {
  const sale = storedRecord(db, "customer_sale", publicId);
  if (sale) settle(db, sale);
}

/** Settles the record of a payment an undo changed, brought back or removed. */
export function settleAfterPaymentUndo(db: LocalDb, payment: Record<string, any>) {
  const kind: PaidKind = payment.customer_sale_id ? "customer_sale" : "purchase_order";
  const record = storedRecord(db, kind, payment.customer_sale_id ?? payment.purchase_order_id);
  if (record) settle(db, record);
  else if (payment.deleted_at == null) throw new HttpError(409, "The record this undo needs is missing");
}

/**
 * The payments part of undoing a sale's or order's own entry: what the entry did to them is taken
 * back, what was done to them since stays, and the sums follow. An entry of a version that kept only
 * a sum moves what is paid back by the difference it made, in the payment that sum became.
 */
export function undoRecordPayments(db: LocalDb, entry: { action: string; before: Record<string, any> | null; after: Record<string, any> | null }, kind: PaidKind, publicId: string) {
  const record = storedRecord(db, kind, publicId);
  if (!record) return;
  if (entry.action === "update" && entry.before && entry.after) {
    const { payments: was, paid_amount: paidWas } = entry.before;
    const { payments: became, paid_amount: paidBecame } = entry.after;
    if (Array.isArray(was) && Array.isArray(became)) takeBack(db, was, became);
    else if (Number(paidWas ?? 0) !== Number(paidBecame ?? 0)) {
      const paid = paidNow(livePayments(db, record), record) + Number(paidWas ?? 0) - Number(paidBecame ?? 0);
      bringPaidTo(db, record, Math.min(Math.max(0, paid), Math.max(0, record.total)), { paidOn: record.day!, paymentMethod: record.paymentMethod }, "first");
    }
  }
  settle(db, storedRecord(db, kind, publicId)!);
}

/** Takes back what an entry did to payments: `was` before it, `became` after it. */
function takeBack(db: LocalDb, was: PaymentSnapshot[], became: PaymentSnapshot[]) {
  const now = Date.now();
  const set = (publicId: string, fields: Partial<Payment>) =>
    db.update(payments).set({ ...fields, version: NEXT_VERSION, updatedAt: now }).where(eq(payments.publicId, publicId)).run();
  const stored = (publicId: string) => db.select().from(payments).where(eq(payments.publicId, publicId)).get();
  // One the entry made goes, if it is still there.
  for (const { publicId } of became) {
    if (!was.some((before) => before.publicId === publicId) && stored(publicId)?.deletedAt == null) set(publicId, { deletedAt: now });
  }
  for (const { publicId, createdAt: _createdAt, ...before } of was) {
    const after = became.find((one) => one.publicId === publicId);
    const row = stored(publicId);
    if (!row) continue;
    if (!after) {
      set(publicId, { ...before, deletedAt: null }); // the entry removed it
    } else if (row.deletedAt == null) {
      // Only what the entry changed, and only where nothing changed it since: a later correction or removal stands.
      const fields = Object.fromEntries(Object.entries(before).filter(([field, value]) => value !== after[field as keyof typeof before] && row[field as keyof typeof before] === after[field as keyof typeof before]));
      if (Object.keys(fields).length) set(publicId, fields);
    }
  }
}
