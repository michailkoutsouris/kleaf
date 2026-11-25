// Receivables domain (Tier 1): AR aging over unpaid/partial customer sales,
// grouped by customer and bucketed by age, plus a per-customer payment-reminder
// email that reuses the document-email transport (Resend).
import { and, eq } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { businessCurrency } from "../lib/businessCurrency";
import { customerSales, customers } from "../db/schema";
import {
  emailConfigured,
  ResendRejectedError,
  sendMail,
} from "../lib/email";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
  failExternalEffect,
  markExternalEffectUnknown,
} from "../lib/external-effect";
import { getMutationReceipt, writeMutationReceipt } from "../lib/sync";
import { HttpError } from "../session";
import type { Env } from "../types";
import type { RpcHandler } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/** Age in days from a YYYY-MM-DD sale date to now (0 if in the future/blank). */
function ageDays(saleDate: string | null | undefined): number {
  if (!saleDate) return 0;
  const t = new Date(saleDate).getTime();
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / DAY));
}

function bucketOf(age: number): "current" | "d30" | "d60" | "d90" | "d90plus" {
  if (age <= 30) return "current";
  if (age <= 60) return "d30";
  if (age <= 90) return "d60";
  if (age <= 120) return "d90";
  return "d90plus";
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Aging core, split from the RPC handler so the schedules cron
 *  (routes/schedules.ts) can build a receivables digest without a session. */
export async function computeAging(db: Db, orgId: string) {
  const [sales, custRows] = await Promise.all([
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    db.select().from(customers).where(eq(customers.organizationId, orgId)),
  ]);
  const custById = new Map(
    custRows.filter((c) => c.deletedAt == null).map((c) => [c.publicId, c] as const),
  );

  type Row = {
    customerPublicId: string | null;
    customerName: string;
    customerEmail: string | null;
    outstanding: number;
    current: number;
    d30: number;
    d60: number;
    d90: number;
    d90plus: number;
    oldestDays: number;
    openCount: number;
  };
  const byCustomer = new Map<string, Row>();
  const totals = { outstanding: 0, current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 };

  for (const sale of sales) {
    if (sale.deletedAt != null) continue;
    const status = sale.paymentStatus ?? "paid";
    if (status === "paid") continue;
    const amount = Number(sale.amount ?? 0);
    const paid = status === "partial" ? Number(sale.paidAmount ?? 0) : 0;
    const outstanding = round(Math.max(0, amount - paid));
    if (outstanding <= 0) continue;

    const age = ageDays(sale.saleDate);
    const bucket = bucketOf(age);
    const key = sale.customerPublicId ?? "__walkin__";
    const cust = sale.customerPublicId ? custById.get(sale.customerPublicId) : null;
    const row =
      byCustomer.get(key) ??
      ({
        customerPublicId: sale.customerPublicId ?? null,
        customerName: cust
          ? cust.companyName || cust.fullName || "—"
          : "Walk-in customer",
        customerEmail: cust?.email ?? null,
        outstanding: 0,
        current: 0,
        d30: 0,
        d60: 0,
        d90: 0,
        d90plus: 0,
        oldestDays: 0,
        openCount: 0,
      } satisfies Row);
    row.outstanding = round(row.outstanding + outstanding);
    row[bucket] = round(row[bucket] + outstanding);
    row.oldestDays = Math.max(row.oldestDays, age);
    row.openCount += 1;
    byCustomer.set(key, row);

    totals.outstanding = round(totals.outstanding + outstanding);
    totals[bucket] = round(totals[bucket] + outstanding);
  }

  const rows = [...byCustomer.values()].sort((a, b) => b.outstanding - a.outstanding);
  return { rows, totals };
}

const getAging: RpcHandler = async ({ db, session }) =>
  computeAging(db, session.organizationId);

/** Send a payment reminder email to one customer (editor+). */
const sendReminder: RpcHandler = async ({ db, env, session, args, pool }) => {
  const orgId = session.organizationId;
  const clientMutationId = String(args.clientMutationId ?? "").trim();
  if (!clientMutationId) throw new HttpError(400, "clientMutationId is required");
  const receipt = await getMutationReceipt(db, orgId, args.clientMutationId);
  if (receipt) return receipt.result;

  const customerPublicId = String(args.customerId ?? "");
  if (!customerPublicId) throw new HttpError(400, "Customer is required");
  const custRows = await db
    .select()
    .from(customers)
    .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, customerPublicId)))
    .limit(1);
  const customer = custRows[0];
  if (!customer || customer.deletedAt != null) throw new HttpError(404, "Customer not found");
  const to = (typeof args.to === "string" && args.to.trim()) || customer.email || "";
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    throw new HttpError(400, "A valid recipient email is required");
  }

  // Recompute this customer's outstanding at send time (no stale amounts).
  const sales = await db
    .select()
    .from(customerSales)
    .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.customerPublicId, customerPublicId)));
  let outstanding = 0;
  for (const sale of sales) {
    if (sale.deletedAt != null) continue;
    const status = sale.paymentStatus ?? "paid";
    if (status === "paid") continue;
    const amount = Number(sale.amount ?? 0);
    const paid = status === "partial" ? Number(sale.paidAmount ?? 0) : 0;
    outstanding += Math.max(0, amount - paid);
  }
  outstanding = round(outstanding);
  if (outstanding <= 0) throw new HttpError(409, "This customer has no outstanding balance");

  const language = String(args.language ?? "el") === "en" ? "en" : "el";
  const name = customer.companyName || customer.fullName || (language === "en" ? "customer" : "πελάτη");
  const amountStr = `${outstanding.toFixed(2)} ${(await businessCurrency(db, orgId)) ?? ""}`.trim();
  const subject =
    (typeof args.subject === "string" && args.subject.trim()) ||
    (language === "en" ? `Payment reminder — ${amountStr} outstanding` : `Υπενθύμιση πληρωμής — υπόλοιπο ${amountStr}`);
  const bodyText =
    (typeof args.message === "string" && args.message.trim()) ||
    (language === "en"
      ? `Dear ${name},\n\nOur records show an outstanding balance of ${amountStr}. We would appreciate settlement at your earliest convenience.\n\nThank you.`
      : `Αγαπητέ/ή ${name},\n\nΑπό τα στοιχεία μας προκύπτει ανεξόφλητο υπόλοιπο ${amountStr}. Παρακαλούμε για την τακτοποίησή του.\n\nΕυχαριστούμε.`);

  const escapeHtml = (v: string) =>
    v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  let skipped = !emailConfigured(env as Env);
  if (skipped) {
    await sendMail(env as Env, {
      to,
      subject,
      text: bodyText,
      html: `<p>${escapeHtml(bodyText).replace(/\n/g, "<br>")}</p>`,
    });
  } else {
    const activePool = pool ?? createPool(env);
    const providerIdempotencyKey = `resend-receivable:${orgId}:${clientMutationId}`;
    const claim = await beginExternalEffect({
      pool: activePool,
      scopeType: "organization",
      scopeId: orgId,
      operation: "receivables.sendReminder",
      provider: "resend",
      clientMutationId,
      providerIdempotencyKey,
      request: { customerPublicId, to, subject, bodyText, outstanding },
      actorUserId: session.userId,
    });
    if (claim.kind === "execute") {
      let delivery: Awaited<ReturnType<typeof sendMail>>;
      try {
        delivery = await sendMail(env as Env, {
          to,
          subject,
          text: bodyText,
          html: `<p>${escapeHtml(bodyText).replace(/\n/g, "<br>")}</p>`,
          idempotencyKey: providerIdempotencyKey,
        });
      } catch (error) {
        if (error instanceof ResendRejectedError) {
          await failExternalEffect({
            pool: activePool,
            claim,
            errorCode: `RESEND_HTTP_${error.status}`,
          });
          throw new HttpError(502, "The email provider rejected the reminder");
        }
        await markExternalEffectUnknown({
          pool: activePool,
          claim,
          errorCode: externalErrorCode(error, "RESEND_REMINDER"),
        });
        throw externalOutcomeUnknown(claim, error);
      }
      await confirmExternalEffect({
        pool: activePool,
        claim,
        providerResultId: delivery.id,
      });
    }
    skipped = false;
  }

  const result = {
    sent: !skipped,
    skipped,
    to,
    outstanding,
    configured: emailConfigured(env as Env),
  };
  await writeMutationReceipt(db, {
    organizationId: orgId,
    clientMutationId: args.clientMutationId,
    deviceId: args.deviceId,
    result,
    entityKinds: ["customers"],
    touchedSyncIds: [customerPublicId],
  });
  return result;
};

export const receivablesHandlers: Record<string, RpcHandler> = {
  "receivables.getAging": getAging,
  "receivables.sendReminder": sendReminder,
};

export const receivablesMutations = ["receivables.sendReminder"];
