// Scheduled emails (Tier 1): a saved report on a daily/weekly/monthly cadence,
// or a threshold-alert digest (low stock / receivables), delivered via the
// shared Resend transport. Two entry points:
//
//  1. RPC CRUD (`schedules.*`) — org-scoped config, same disposable-config
//     treatment as saved_reports (receipts + soft-delete, no History wiring).
//     `schedules.runNow` executes one schedule immediately (alpha self-testing
//     and a natural "send me this now" button).
//
//  2. The Worker's hourly cron trigger (wrangler.jsonc `triggers.crons` →
//     `runDueSchedules` from the `scheduled` handler in index.ts). Schedules
//     store their send hour in the business time zone (the computer's here,
//     as the web-era Worker has no business file); the cron computes that wall
//     clock (DST-safe via Intl) and fires anything due. `lastRunAt` is claimed
//     BEFORE sending, so a schedule fires at most once per business day even
//     if cron deliveries overlap or retry.
//
// Report execution reuses the whitelisted aggregation core (runReportQuery) —
// the cron never widens what reaches SQL.
import { and, eq, isNull } from "drizzle-orm";
import type { Pool } from "@neondatabase/serverless";
import { createPool, getDb, type Db } from "../db/client";
import {
  customers,
  customerSales,
  inventoryItems,
  inventoryStockCountItems,
  inventoryStockCounts,
  leads,
  reportSchedules,
  type ReportSchedule,
} from "../db/schema";
import { emailConfigured } from "../lib/email";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { HttpError } from "../session";
import type { Env } from "../types";
import { canonicalRequestHash } from "../lib/request-hash";
import { sendMailWithIntent } from "../lib/resend-effect";
import { enqueueExternalIntent } from "../lib/external-intents";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { agingOf } from "./receivables";
import { listExpiringLots } from "./trackingPostgres";
import { countDueItems } from "./inventory";
import { findReport, runReportQuery } from "./reports";
import type { RpcHandler } from "./types";
import { computerTimeZone } from "../lib/zonedDateTime";

export type ScheduleKind = "report" | "low_stock" | "receivables" | "expiring_lots" | "count_due" | "followups_due";
export type ScheduleCadence = "daily" | "weekly" | "monthly";

const KINDS: ReadonlySet<string> = new Set(["report", "low_stock", "receivables", "expiring_lots", "count_due", "followups_due"]);
const CADENCES: ReadonlySet<string> = new Set(["daily", "weekly", "monthly"]);
const MAX_RECIPIENTS = 10;

// ── business clock (DST-safe) ────────────────────────────────────────────────

export interface BusinessClock {
  hour: number; // 0–23
  isoWeekday: number; // 1=Mon … 7=Sun
  dayOfMonth: number; // 1–31
  dateKey: string; // "YYYY-MM-DD" in the business time zone — the periodization unit
}

const clockFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    weekday: "short",
  });

const ISO_WEEKDAYS: Record<string, number> = {
  Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
};

export function businessClock(at: Date = new Date(), timeZone = computerTimeZone()): BusinessClock {
  const parts = Object.fromEntries(
    clockFormat(timeZone).formatToParts(at).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  // Intl can render midnight as "24" with hour12:false — normalize to 0.
  const hour = Number(parts.hour) % 24;
  return {
    hour,
    isoWeekday: ISO_WEEKDAYS[parts.weekday] ?? 1,
    dayOfMonth: Number(parts.day),
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Pure due-check: cadence + business hour match, and not already run today
 *  (compared by business date so a 23:00 UTC run doesn't block the next day). */
export function isDue(
  s: Pick<ReportSchedule, "enabled" | "cadence" | "dayOfWeek" | "dayOfMonth" | "hourLocal" | "lastRunAt">,
  clock: BusinessClock,
): boolean {
  if (!s.enabled) return false;
  if (s.hourLocal !== clock.hour) return false;
  if (s.cadence === "weekly" && (s.dayOfWeek ?? 1) !== clock.isoWeekday) return false;
  if (s.cadence === "monthly" && (s.dayOfMonth ?? 1) !== clock.dayOfMonth) return false;
  if (s.lastRunAt != null && businessClock(new Date(s.lastRunAt)).dateKey === clock.dateKey) {
    return false; // already ran this business day
  }
  return true;
}

// ── email content ────────────────────────────────────────────────────────────

const esc = (v: unknown) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

const money = (v: number) => Number(v ?? 0).toFixed(2);

function htmlTable(headers: string[], rows: Array<Array<unknown>>): string {
  const th = headers.map((h) => `<th align="left" style="padding:6px 12px;border-bottom:2px solid #ddd">${esc(h)}</th>`).join("");
  const trs = rows
    .map((r) => `<tr>${r.map((c) => `<td style="padding:6px 12px;border-bottom:1px solid #eee">${esc(c)}</td>`).join("")}</tr>`)
    .join("");
  return `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-family:sans-serif;font-size:14px">${`<tr>${th}</tr>`}${trs}</table>`;
}

function wrapHtml(title: string, bodyHtml: string): string {
  return `<div style="font-family:sans-serif;max-width:640px">
  <h2 style="font-size:18px;margin:0 0 4px">${esc(title)}</h2>
  <p style="color:#666;font-size:12px;margin:0 0 16px">LM Korvin — automated schedule</p>
  ${bodyHtml}
</div>`;
}

export interface ScheduleEmail {
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{ filename: string; content: string }>;
  /** No data to report — alert digests skip sending entirely. */
  empty: boolean;
}

type ReportResult = Awaited<ReturnType<typeof runReportQuery>>;

export function buildReportEmail(name: string, dateKey: string, result: ReportResult): ScheduleEmail {
  const fmt = (v: number) => (result.meta.metricMoney ? money(v) : String(v));
  const rows = result.rows.map((r) => [r.label, fmt(r.value)]);
  const csv = toCsv(["Label", "Value", "Count"], result.rows.map((r) => [r.label, r.value, r.count]));
  const totalLine = `<p style="font-size:14px"><strong>Total:</strong> ${esc(fmt(result.meta.total))} · ${result.meta.count} rows</p>`;
  return {
    subject: `${name} — ${dateKey}`,
    html: wrapHtml(name, htmlTable(["", "Value"], rows.slice(0, 50)) + totalLine),
    text: `${name} (${dateKey})\n` + result.rows.map((r) => `${r.label}: ${fmt(r.value)}`).join("\n"),
    attachments: [
      {
        filename: `${name.replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 60) || "report"}-${dateKey}.csv`,
        content: btoa(String.fromCharCode(...new TextEncoder().encode(csv))),
      },
    ],
    empty: false, // scheduled reports send even when 0 rows (silence = broken)
  };
}

export function buildLowStockEmail(
  dateKey: string,
  items: Array<{ name: string | null; sku: string; currentStock: number; minimumStock: number; unit: string | null }>,
): ScheduleEmail {
  const rows = items.map((i) => [i.name || i.sku, i.sku, `${i.currentStock}${i.unit ? ` ${i.unit}` : ""}`, i.minimumStock]);
  return {
    subject: `Low stock alert — ${items.length} item${items.length === 1 ? "" : "s"} (${dateKey})`,
    html: wrapHtml("Low stock alert", htmlTable(["Item", "SKU", "Stock", "Minimum"], rows)),
    text: items.map((i) => `${i.name || i.sku} (${i.sku}): ${i.currentStock} ≤ min ${i.minimumStock}`).join("\n"),
    empty: items.length === 0,
  };
}

export function buildReceivablesEmail(
  dateKey: string,
  aging: ReturnType<typeof agingOf>,
): ScheduleEmail {
  const rows = aging.rows.map((r) => [
    r.customerName,
    money(r.outstanding),
    money(r.current),
    money(r.d30 + r.d60 + r.d90),
    money(r.d90plus),
    `${r.oldestDays}d`,
  ]);
  const totals = `<p style="font-size:14px"><strong>Outstanding:</strong> ${esc(money(aging.totals.outstanding))} · overdue 90+: ${esc(money(aging.totals.d90plus))}</p>`;
  return {
    subject: `Receivables — ${money(aging.totals.outstanding)} outstanding (${dateKey})`,
    html: wrapHtml("Receivables aging", htmlTable(["Customer", "Outstanding", "Current", "31–120", "120+", "Oldest"], rows) + totals),
    text: aging.rows.map((r) => `${r.customerName}: ${money(r.outstanding)} (oldest ${r.oldestDays}d)`).join("\n"),
    empty: aging.rows.length === 0,
  };
}

export function buildCountDueEmail(
  dateKey: string,
  items: ReturnType<typeof countDueItems>,
): ScheduleEmail {
  const rows = items.map((i) => [
    i.name || i.sku,
    i.sku,
    i.currentStock,
    i.daysSinceCount == null ? "never" : `${i.daysSinceCount}d`,
  ]);
  return {
    subject: `Cycle count due — ${items.length} item${items.length === 1 ? "" : "s"} (${dateKey})`,
    html: wrapHtml("Cycle count due", htmlTable(["Item", "SKU", "Stock", "Last counted"], rows)),
    text: items.map((i) => `${i.name || i.sku} (${i.sku}): ${i.daysSinceCount == null ? "never counted" : `${i.daysSinceCount}d ago`}`).join("\n"),
    empty: items.length === 0,
  };
}

// shortcut: the leads moved to the business file (routes/crm.ts), so this digest
// reads the web-era Postgres table; it goes with the email digests in "Dashboard
// and Needs attention on SQLite; email digests removed".
async function listDueFollowUps(db: Db, orgId: string, onOrBefore: string) {
  const rows = await db.select().from(leads).where(and(eq(leads.organizationId, orgId), isNull(leads.deletedAt)));
  return rows
    .filter((l) => !["won", "lost"].includes(l.stage) && l.nextFollowUpAt != null && l.nextFollowUpAt <= onOrBefore)
    .sort((a, b) => (a.nextFollowUpAt ?? "").localeCompare(b.nextFollowUpAt ?? ""));
}

export function buildFollowUpsEmail(
  dateKey: string,
  dueLeads: Awaited<ReturnType<typeof listDueFollowUps>>,
): ScheduleEmail {
  const rows = dueLeads.map((l) => [
    l.title,
    l.contactName ?? l.companyName ?? "",
    l.stage,
    l.nextFollowUpAt ?? "",
    l.valueEstimate == null ? "" : money(l.valueEstimate),
  ]);
  return {
    subject: `Follow-ups due — ${dueLeads.length} lead${dueLeads.length === 1 ? "" : "s"} (${dateKey})`,
    html: wrapHtml("Follow-ups due", htmlTable(["Lead", "Contact", "Stage", "Due", "Value"], rows)),
    text: dueLeads.map((l) => `${l.title} (${l.stage}) — due ${l.nextFollowUpAt}`).join("\n"),
    empty: dueLeads.length === 0,
  };
}

export function buildExpiringLotsEmail(
  dateKey: string,
  lots: Awaited<ReturnType<typeof listExpiringLots>>,
): ScheduleEmail {
  const rows = lots.map((l) => [l.itemName, l.sku, l.lotNumber, l.expiryDate, l.quantityRemaining, `${l.daysLeft}d`]);
  return {
    subject: `Expiring lots — ${lots.length} lot${lots.length === 1 ? "" : "s"} within 30 days (${dateKey})`,
    html: wrapHtml("Expiring lots", htmlTable(["Item", "SKU", "Lot", "Expires", "Remaining", "In"], rows)),
    text: lots.map((l) => `${l.itemName} lot ${l.lotNumber}: ${l.quantityRemaining} expires ${l.expiryDate}`).join("\n"),
    empty: lots.length === 0,
  };
}

// ── execution ────────────────────────────────────────────────────────────────

async function buildEmailFor(env: Env, db: Db, s: ReportSchedule, dateKey: string): Promise<ScheduleEmail> {
  if (s.kind === "report") {
    if (!s.savedReportPublicId) throw new HttpError(400, "Schedule has no saved report");
    const report = await findReport(db, s.organizationId, s.savedReportPublicId);
    if (!report || report.deletedAt != null) throw new HttpError(404, "Saved report no longer exists");
    const result = await runReportQuery(env, s.organizationId, (report.config ?? {}) as Record<string, any>, computerTimeZone());
    return buildReportEmail(report.name, dateKey, result);
  }
  if (s.kind === "low_stock") {
    const items = await db
      .select()
      .from(inventoryItems)
      .where(and(eq(inventoryItems.organizationId, s.organizationId), isNull(inventoryItems.deletedAt)));
    const low = items
      .filter((i) => i.isActive !== false && i.trackStock !== false)
      .filter((i) => Number(i.currentStock ?? 0) <= Number(i.minimumStock ?? 0))
      .map((i) => ({
        name: i.itemName,
        sku: i.sku,
        currentStock: Number(i.currentStock ?? 0),
        minimumStock: Number(i.minimumStock ?? 0),
        unit: i.unitOfMeasure,
      }))
      .sort((a, b) => a.currentStock - b.currentStock);
    return buildLowStockEmail(dateKey, low);
  }
  if (s.kind === "receivables") {
    const [sales, customerRows] = await Promise.all([
      db.select().from(customerSales).where(eq(customerSales.organizationId, s.organizationId)),
      db.select().from(customers).where(eq(customers.organizationId, s.organizationId)),
    ]);
    return buildReceivablesEmail(dateKey, agingOf(sales, customerRows, dateKey));
  }
  if (s.kind === "expiring_lots") {
    return buildExpiringLotsEmail(dateKey, await listExpiringLots(db, s.organizationId, 30, dateKey));
  }
  if (s.kind === "count_due") {
    const orgId = s.organizationId;
    const [items, counts, countItems] = await Promise.all([
      db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
      db.select().from(inventoryStockCounts).where(eq(inventoryStockCounts.organizationId, orgId)),
      db.select().from(inventoryStockCountItems).where(eq(inventoryStockCountItems.organizationId, orgId)),
    ]);
    return buildCountDueEmail(dateKey, countDueItems(items, counts, countItems, 90));
  }
  if (s.kind === "followups_due") {
    return buildFollowUpsEmail(dateKey, await listDueFollowUps(db, s.organizationId, dateKey));
  }
  throw new HttpError(400, `Unknown schedule kind: ${s.kind}`);
}

export type RunOutcome = "sent" | "skipped" | "empty" | "error";

export async function scheduleDeliveryIdentity(args: {
  schedulePublicId: string;
  runIdentity: string;
  recipient: string;
}) {
  const deliveryHash = await canonicalRequestHash(args);
  const deliveryIdentity = `schedule:${deliveryHash}`;
  const request = {
    schedulePublicId: args.schedulePublicId,
    runIdentity: args.runIdentity,
    deliveryIdentity,
  };
  return {
    deliveryIdentity,
    providerIdempotencyKey: `resend-${deliveryIdentity}`,
    request,
    requestHash: await canonicalRequestHash(request),
  };
}

/** Execute one schedule now: build the email and deliver to every recipient.
 *  Records lastStatus/lastError; the caller decides whether to claim lastRunAt
 *  first (the cron does, runNow doesn't — manual runs never block the cron). */
export async function executeSchedule(
  env: Env,
  db: Db,
  s: ReportSchedule,
  options: { pool?: Pool; runIdentity?: string } = {},
): Promise<{ status: RunOutcome; error?: string; subject?: string }> {
  const clock = businessClock();
  let outcome: { status: RunOutcome; error?: string; subject?: string };
  try {
    const email = await buildEmailFor(env, db, s, clock.dateKey);
    if (email.empty) {
      outcome = { status: "empty", subject: email.subject };
    } else if (!emailConfigured(env)) {
      outcome = { status: "skipped", subject: email.subject };
    } else {
      const recipients = (Array.isArray(s.recipients) ? s.recipients : []) as string[];
      const ownedPool = options.pool ? null : createPool(env);
      const activePool = options.pool ?? ownedPool!;
      const runIdentity = options.runIdentity ?? `scheduled:${clock.dateKey}`;
      try {
        for (const to of recipients) {
          const delivery = await scheduleDeliveryIdentity({
            schedulePublicId: s.publicId,
            runIdentity,
            recipient: to,
          });
          await sendMailWithIntent({
            env,
            pool: activePool,
            scopeType: "organization",
            scopeId: s.organizationId,
            operation: "schedules.deliverRecipient",
            clientMutationId: delivery.deliveryIdentity,
            providerIdempotencyKey: delivery.providerIdempotencyKey,
            request: delivery.request,
            mail: {
              to,
              subject: email.subject,
              html: email.html,
              text: email.text,
              attachments: email.attachments,
            },
          });
        }
      } finally {
        await ownedPool?.end();
      }
      outcome = { status: "sent", subject: email.subject };
    }
  } catch (err) {
    outcome = { status: "error", error: err instanceof Error ? err.message : String(err) };
  }
  await db
    .update(reportSchedules)
    .set({ lastStatus: outcome.status, lastError: outcome.error ?? null, updatedAt: Date.now() })
    .where(eq(reportSchedules.id, s.id));
  return outcome;
}

/** Cron entry point (index.ts `scheduled`): fire everything due this hour. */
export async function runDueSchedules(env: Env, at: Date = new Date()): Promise<{ ran: number; due: number }> {
  const db = getDb(env);
  const clock = businessClock(at);
  const candidates = await db
    .select()
    .from(reportSchedules)
    .where(and(eq(reportSchedules.enabled, true), isNull(reportSchedules.deletedAt)));
  const due = candidates.filter((s) => isDue(s, clock));
  let ran = 0;
  const deliveryPool = due.length > 0 && emailConfigured(env)
    ? createPool(env)
    : null;
  try {
    for (const s of due) {
      // Claim before sending: at most one attempt per business day per schedule,
      // even across overlapping cron invocations.
      const claimed = await db
        .update(reportSchedules)
        .set({ lastRunAt: at.getTime() })
        .where(
          and(
            eq(reportSchedules.id, s.id),
            s.lastRunAt == null
              ? isNull(reportSchedules.lastRunAt)
              : eq(reportSchedules.lastRunAt, s.lastRunAt),
          ),
        )
        .returning({ id: reportSchedules.id });
      if (claimed.length === 0) continue; // another invocation got it
      await executeSchedule(env, db, s, {
        pool: deliveryPool ?? undefined,
        runIdentity: `scheduled:${clock.dateKey}`,
      });
      ran += 1;
    }
  } finally {
    await deliveryPool?.end();
  }
  return { ran, due: due.length };
}

// ── RPC CRUD ─────────────────────────────────────────────────────────────────

function scheduleResponse(row: ReportSchedule) {
  return {
    id: row.publicId,
    kind: row.kind as ScheduleKind,
    savedReportId: row.savedReportPublicId,
    name: row.name,
    cadence: row.cadence as ScheduleCadence,
    dayOfWeek: row.dayOfWeek,
    dayOfMonth: row.dayOfMonth,
    hourLocal: row.hourLocal,
    recipients: (Array.isArray(row.recipients) ? row.recipients : []) as string[],
    enabled: row.enabled,
    lastRunAt: row.lastRunAt,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function findSchedule(db: Db, organizationId: string, publicId: string) {
  const rows = await db
    .select()
    .from(reportSchedules)
    .where(and(eq(reportSchedules.organizationId, organizationId), eq(reportSchedules.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanRecipients(raw: unknown): string[] {
  const list = (Array.isArray(raw) ? raw : [])
    .map((r) => String(r ?? "").trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(list)];
  if (unique.length === 0) throw new HttpError(400, "At least one recipient is required");
  if (unique.length > MAX_RECIPIENTS) throw new HttpError(400, `At most ${MAX_RECIPIENTS} recipients`);
  for (const r of unique) {
    if (!EMAIL_RE.test(r)) throw new HttpError(400, `Invalid recipient: ${r}`);
  }
  return unique;
}

const listSchedules: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(reportSchedules)
    .where(and(eq(reportSchedules.organizationId, session.organizationId), isNull(reportSchedules.deletedAt)));
  return rows
    .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt))
    .map(scheduleResponse);
};

const saveSchedule: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;

  const kind = String(args.kind ?? "");
  if (!KINDS.has(kind)) throw new HttpError(400, "Unknown schedule kind");
  const cadence = String(args.cadence ?? "");
  if (!CADENCES.has(cadence)) throw new HttpError(400, "Unknown cadence");
  const hourLocal = Number(args.hourLocal);
  if (!Number.isInteger(hourLocal) || hourLocal < 0 || hourLocal > 23) {
    throw new HttpError(400, "Send hour must be 0–23");
  }
  const recipients = cleanRecipients(args.recipients);

  const requestedReportId = safeNormalizePublicId(args.savedReportId);
  const requestedName = String(args.name ?? "").trim();
  if (kind === "report") {
    if (!requestedReportId) {
      throw new HttpError(400, "A saved report is required");
    }
  }
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "schedules.saveSchedule",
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
        const lockId = args.id
          ? normalizePublicId(String(args.id))
          : String(args.syncId ?? args.clientMutationId);
        await lockMutationResources(tx, [
          { table: "report_schedules", publicId: lockId },
          ...(requestedReportId
            ? [{ table: "saved_reports", publicId: requestedReportId }]
            : []),
        ]);
        let savedReportPublicId: string | null = null;
        let name = requestedName;
        if (kind === "report") {
          const report = await findReport(tx, organizationId, requestedReportId!);
          if (!report || report.deletedAt != null) {
            throw new HttpError(404, "Saved report not found");
          }
          savedReportPublicId = report.publicId;
          if (!name) name = report.name;
        } else if (!name) {
          name =
            kind === "low_stock"
              ? "Low stock alert"
              : kind === "receivables"
                ? "Receivables alert"
                : kind === "expiring_lots"
                  ? "Expiring lots alert"
                  : kind === "count_due"
                    ? "Cycle count reminder"
                    : "Follow-ups reminder";
        }
        const fields = {
          kind,
          savedReportPublicId,
          name,
          cadence,
          dayOfWeek:
            cadence === "weekly"
              ? Math.min(7, Math.max(1, Number(args.dayOfWeek) || 1))
              : null,
          dayOfMonth:
            cadence === "monthly"
              ? Math.min(28, Math.max(1, Number(args.dayOfMonth) || 1))
              : null,
          hourLocal,
          recipients,
          enabled: args.enabled !== false,
        };
        const now = Date.now();
        let publicId: string;
        if (args.id) {
          publicId = normalizePublicId(String(args.id));
          const existing = await findSchedule(tx, organizationId, publicId);
          if (!existing || existing.deletedAt != null) {
            throw new HttpError(404, "Schedule not found");
          }
          const updated = await tx
            .update(reportSchedules)
            .set({
              ...fields,
              version: atomicVersionIncrement(reportSchedules.version),
              updatedAt: now,
              updatedByUserId: userId,
            })
            .where(
              expectedVersion == null
                ? and(
                    eq(reportSchedules.id, existing.id),
                    eq(reportSchedules.organizationId, organizationId),
                    isNull(reportSchedules.deletedAt),
                  )
                : and(
                    eq(reportSchedules.id, existing.id),
                    eq(reportSchedules.organizationId, organizationId),
                    eq(reportSchedules.version, expectedVersion),
                    isNull(reportSchedules.deletedAt),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findSchedule(tx, organizationId, publicId),
              safeCurrent: (row) => ({
                ...scheduleResponse(row),
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
          }
        } else {
          publicId = await allocatePublicId(
            "reportSchedules",
            async (candidate) =>
              (await findSchedule(tx, organizationId, candidate)) !== null,
          );
          await tx.insert(reportSchedules).values({
            organizationId,
            publicId,
            ...fields,
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
          });
        }
        const saved = (await findSchedule(tx, organizationId, publicId))!;
        return {
          result: scheduleResponse(saved),
          entityKinds: ["report_schedules"],
          touchedSyncIds: [String(saved.syncId ?? saved.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteSchedule: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A schedule is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "schedules.deleteSchedule",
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
        await lockMutationResources(tx, [
          { table: "report_schedules", publicId: id },
        ]);
        const existing = await findSchedule(tx, organizationId, id);
        if (existing && existing.deletedAt == null) {
          const now = Date.now();
          const updated = await tx
            .update(reportSchedules)
            .set({
              deletedAt: now,
              deletedByUserId: userId,
              version: atomicVersionIncrement(reportSchedules.version),
              updatedAt: now,
              updatedByUserId: userId,
            })
            .where(
              expectedVersion == null
                ? and(
                    eq(reportSchedules.id, existing.id),
                    eq(reportSchedules.organizationId, organizationId),
                    isNull(reportSchedules.deletedAt),
                  )
                : and(
                    eq(reportSchedules.id, existing.id),
                    eq(reportSchedules.organizationId, organizationId),
                    eq(reportSchedules.version, expectedVersion),
                    isNull(reportSchedules.deletedAt),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findSchedule(tx, organizationId, id),
              safeCurrent: (row) => ({
                ...scheduleResponse(row),
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
          }
        } else if (existing && expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: async () => existing,
            safeCurrent: (row) => ({
              ...scheduleResponse(row),
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        return {
          result: { success: true },
          entityKinds: ["report_schedules"],
          touchedSyncIds: [String(existing?.syncId ?? id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Execute a schedule immediately (editor+). Doesn't claim lastRunAt — a
 *  manual test run never suppresses that day's scheduled delivery. */
const runNow: RpcHandler = async ({ db, env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  const existing = id ? await findSchedule(db, organizationId, id) : null;
  if (!existing || existing.deletedAt != null) throw new HttpError(404, "Schedule not found");
  const runIdentity = `manual:${String(args.clientMutationId)}`;
  const configured = emailConfigured(env);
  let email: ScheduleEmail | null = null;
  let buildError: string | null = null;
  try {
    email = await buildEmailFor(env, db, existing, businessClock().dateKey);
  } catch (error) {
    buildError = error instanceof Error ? error.message : String(error);
  }
  const recipients = (Array.isArray(existing.recipients)
    ? existing.recipients
    : []) as string[];
  const deliveries = await Promise.all(
    recipients.map(async (recipient) => ({
      recipient,
      ...(await scheduleDeliveryIdentity({
        schedulePublicId: existing.publicId,
        runIdentity,
        recipient,
      })),
    })),
  );
  const shouldDeliver = !buildError && Boolean(email) && !email!.empty && configured;
  const activePool = pool ?? createPool(env);
  try {
    const prepared = await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "schedules.runNow.prepare",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: [{
            kind: "scheduled_email",
            delivery: "transactional-outbox",
          }],
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "report_schedules", publicId: existing.publicId },
        ]);
        const current = await findSchedule(tx, organizationId, existing.publicId);
        if (!current || current.deletedAt != null) {
          throw new HttpError(404, "Schedule not found");
        }
        const expected = expectedVersion ?? existing.version;
        const preparedRows = await tx
          .update(reportSchedules)
          .set({
            lastStatus: "pending",
            lastError: null,
            version: atomicVersionIncrement(reportSchedules.version),
            updatedAt: Date.now(),
            updatedByUserId: userId,
          })
          .where(and(
            eq(reportSchedules.organizationId, organizationId),
            eq(reportSchedules.publicId, current.publicId),
            eq(reportSchedules.version, expected),
            isNull(reportSchedules.deletedAt),
          ))
          .returning();
        const saved = await resolveConditionalWrite({
          updated: preparedRows,
          expectedVersion: expected,
          loadCurrent: () => findSchedule(tx, organizationId, current.publicId),
          safeCurrent: (row) => ({
            ...scheduleResponse(row),
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
        if (shouldDeliver) {
          for (const delivery of deliveries) {
            await enqueueExternalIntent(tx, {
              scopeType: "organization",
              scopeId: organizationId,
              operation: "schedules.deliverRecipient",
              provider: "resend",
              idempotencyKey: delivery.deliveryIdentity,
              requestHash: delivery.requestHash,
              providerIdempotencyKey: delivery.providerIdempotencyKey,
              actorUserId: userId,
            });
          }
        }
        return {
          result: {
            schedulePublicId: saved.publicId,
            runIdentity,
            shouldDeliver,
            recipients,
            deliveries: deliveries.map((delivery) => ({
              recipient: delivery.recipient,
              deliveryIdentity: delivery.deliveryIdentity,
              providerIdempotencyKey: delivery.providerIdempotencyKey,
              request: delivery.request,
            })),
          },
          entityKinds: ["report_schedules", "external_intents"],
          touchedSyncIds: [String(saved.syncId ?? saved.publicId)],
        };
      },
    );

    let outcome: { status: RunOutcome; error?: string; subject?: string };
    if (buildError) {
      outcome = { status: "error", error: buildError };
    } else if (!email || email.empty) {
      outcome = { status: "empty", subject: email?.subject };
    } else if (!configured) {
      outcome = { status: "skipped", subject: email.subject };
    } else if (!prepared.shouldDeliver) {
      outcome = {
        status: "error",
        error: "Scheduled delivery was not prepared",
        subject: email.subject,
      };
    } else {
      try {
        for (const delivery of prepared.deliveries) {
          await sendMailWithIntent({
            env,
            pool: activePool,
            scopeType: "organization",
            scopeId: organizationId,
            operation: "schedules.deliverRecipient",
            clientMutationId: delivery.deliveryIdentity,
            providerIdempotencyKey: delivery.providerIdempotencyKey,
            request: delivery.request,
            actorUserId: userId,
            mail: {
              to: delivery.recipient,
              subject: email.subject,
              html: email.html,
              text: email.text,
              attachments: email.attachments,
            },
          });
        }
        outcome = { status: "sent", subject: email.subject };
      } catch (error) {
        outcome = {
          status: "error",
          error: error instanceof Error ? error.message : String(error),
          subject: email.subject,
        };
      }
    }

    const result = {
      status: outcome.status,
      subject: outcome.subject ?? null,
      error: outcome.error ?? null,
      recipients: prepared.recipients,
      emailConfigured: configured,
    };
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "schedules.runNow.finalize",
        clientMutationId: `${String(args.clientMutationId ?? "")}:finalize`,
        request: { schedulePublicId: prepared.schedulePublicId, runIdentity },
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "read-committed",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          { table: "report_schedules", publicId: prepared.schedulePublicId },
        ]);
        const current = await findSchedule(tx, organizationId, prepared.schedulePublicId);
        if (current && current.deletedAt == null) {
          const finalized = await tx
            .update(reportSchedules)
            .set({
              lastStatus: outcome.status,
              lastError: outcome.error ?? null,
              version: atomicVersionIncrement(reportSchedules.version),
              updatedAt: Date.now(),
              updatedByUserId: userId,
            })
            .where(and(
              eq(reportSchedules.organizationId, organizationId),
              eq(reportSchedules.publicId, current.publicId),
              eq(reportSchedules.version, current.version),
              isNull(reportSchedules.deletedAt),
            ))
            .returning();
          await resolveConditionalWrite({
            updated: finalized,
            expectedVersion: current.version,
            loadCurrent: () => findSchedule(tx, organizationId, current.publicId),
            safeCurrent: (row) => ({
              ...scheduleResponse(row),
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        return {
          result,
          entityKinds: ["report_schedules", "external_intents"],
          touchedSyncIds: [String(current?.syncId ?? prepared.schedulePublicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const scheduleHandlers: Record<string, RpcHandler> = {
  "schedules.listSchedules": listSchedules,
  "schedules.saveSchedule": saveSchedule,
  "schedules.deleteSchedule": deleteSchedule,
  "schedules.runNow": runNow,
};

export const scheduleMutations = [
  "schedules.saveSchedule",
  "schedules.deleteSchedule",
  "schedules.runNow",
];
