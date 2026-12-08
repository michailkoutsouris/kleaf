// Report builder on the business file. Two concerns live here:
//
//  1. A whitelisted AGGREGATION engine (`reports.getReportData`). The client
//     never sends SQL: it composes a query from a server-defined catalog of
//     sources × metrics × dimensions × filters (SOURCE_REGISTRY below). Every
//     identifier that reaches SQL comes from that registry (never from user
//     input); only *values* (filter values, date bounds, the business time
//     zone and currency, the limit) are bound as parameters. That split is the
//     security boundary: arbitrary grouping and filtering, no injection
//     surface, always soft-delete-aware. Money is stored as rounded REAL, so
//     every value is rounded after the SQL aggregate, and amounts in different
//     currencies are never added together: a money report groups by currency
//     too, with one total per currency.
//
//  2. CRUD for SAVED reports (`reports.list/get/save/deleteReport`): stored
//     report definitions. They are disposable config (not reversible business
//     records), so they carry idempotency receipts and soft delete but write no
//     History entries.
import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { buildCreateSyncFields } from "../lib/sync";
import { addDays, sessionTimeZone, startOfDayInTimeZone } from "../../../src/shared/business-dates";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { customers, inventorySuppliers, roundTo, savedReports, type SavedReport } from "../local/schema";
import { HttpError } from "../session";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler as RpcHandler } from "./types";

// ── registry types (server-only; hold SQL fragments) ─────────────────────────
/** "text": a 'YYYY-MM-DD' date or a local date and time; "epoch-ms": a moment, bucketed in the business time zone. */
type DateFormat = "text" | "epoch-ms";
type Agg = "sum" | "avg" | "min" | "max" | "count";
type DimKind = "text" | "time" | "fk-supplier" | "fk-customer";

interface MetricDef {
  label: string;
  /** SQL scalar expression on the row (e.g. "total_amount" or a json_extract). Ignored for the count metric. */
  expr: string;
  aggs: Agg[];
  money: boolean;
}
interface DimDef {
  label: string;
  kind: Exclude<DimKind, "time">;
  column: string;
}
interface SourceDef {
  label: string;
  table: string;
  dateColumn: string;
  dateFormat: DateFormat;
  /** The record's own currency column; a source without one is in the business currency. */
  currencyColumn?: string;
  /** Static extra predicate always ANDed in (e.g. exclude cancelled invoices). */
  baseWhere?: string;
  metrics: Record<string, MetricDef>;
  dims: Record<string, DimDef>;
}

// `expr` defaults to the metric's own key (its snake_case column), filled in
// after the registry literal below; JSON or derived metrics pass expr explicitly.
const money = (label: string, expr = "", aggs: Agg[] = ["sum", "avg", "min", "max"]): MetricDef => ({ label, expr, aggs, money: true });
const qty = (label: string, expr = "", aggs: Agg[] = ["sum", "avg", "min", "max"]): MetricDef => ({ label, expr, aggs, money: false });

const supplierDim = (column = "supplier_id"): DimDef => ({ label: "Supplier", kind: "fk-supplier", column });
const customerDim = (column = "customer_id"): DimDef => ({ label: "Customer", kind: "fk-customer", column });
const textDim = (label: string, column: string): DimDef => ({ label, kind: "text", column });

// The count metric is universal and field-independent (COUNT(*)).
const COUNT_METRIC = "__count";

// An expense is a purchase order with no lines (GLOSSARY.md), as the Expenses tab lists it.
const EXPENSE_WHERE = `coalesce(status, '') <> 'cancelled' AND NOT EXISTS (
  SELECT 1 FROM purchase_order_items
  WHERE purchase_order_items.organization_id = purchase_orders.organization_id
    AND purchase_order_items.purchase_order_id = purchase_orders.public_id)`;

const SOURCE_REGISTRY: Record<string, SourceDef> = {
  purchase_orders: {
    label: "Purchase orders",
    table: "purchase_orders",
    dateColumn: "order_date",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      total_amount: money("Order total"),
      paid_amount: money("Amount paid"),
      subtotal: money("Subtotal"),
      tax_amount: money("Tax"),
    },
    dims: {
      supplier: supplierDim(),
      status: textDim("Status", "status"),
      payment_status: textDim("Payment status", "payment_status"),
      payment_method: textDim("Payment method", "payment_method"),
      currency: textDim("Currency", "currency"),
    },
  },
  customer_sales: {
    label: "Sales",
    table: "customer_sales",
    dateColumn: "sale_date",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      amount: money("Sale total"),
      paid_amount: money("Amount paid"),
    },
    dims: {
      customer: customerDim(),
      payment_method: textDim("Payment method", "payment_method"),
      payment_status: textDim("Payment status", "payment_status"),
    },
  },
  expenses: {
    label: "Expenses",
    table: "purchase_orders",
    dateColumn: "order_date",
    dateFormat: "text",
    currencyColumn: "currency",
    baseWhere: EXPENSE_WHERE,
    metrics: {
      total_amount: money("Amount"),
      paid_amount: money("Amount paid"),
    },
    dims: {
      supplier: supplierDim(),
      payment_status: textDim("Payment status", "payment_status"),
      currency: textDim("Currency", "currency"),
    },
  },
  invoices: {
    label: "Invoices",
    table: "invoices",
    dateColumn: "issue_date",
    dateFormat: "text",
    currencyColumn: "currency",
    // Cancelled documents are void: they are left out of revenue.
    baseWhere: "cancelled_at IS NULL",
    metrics: {
      gross: money("Gross total", "json_extract(totals, '$.grossAmount')"),
      net: money("Net total", "json_extract(totals, '$.netAmount')"),
      vat: money("VAT total", "json_extract(totals, '$.vatAmount')"),
    },
    dims: {
      document_kind: textDim("Document type", "document_kind"),
      source_type: textDim("Source", "source_type"),
      payment_method: textDim("Payment method", "payment_method"),
      currency: textDim("Currency", "currency"),
    },
  },
  repair_orders: {
    label: "Repair orders",
    table: "repair_orders",
    dateColumn: "opened_at",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      total_amount: money("Order total"),
      subtotal_amount: money("Subtotal"),
      vat_amount: money("VAT"),
    },
    dims: {
      status: textDim("Status", "status"),
      customer: customerDim(),
      technician: textDim("Technician", "technician_name"),
    },
  },
  rental_agreements: {
    label: "Rentals",
    table: "rental_agreements",
    dateColumn: "pickup_at",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      total_amount: money("Rental total"),
      daily_rate: money("Daily rate"),
      deposit_amount: money("Deposit"),
    },
    dims: {
      agreement_status: textDim("Agreement status", "agreement_status"),
      payment_status: textDim("Payment status", "payment_status"),
      customer: customerDim(),
    },
  },
  stock_movements: {
    label: "Stock movements",
    table: "inventory_stock_movements",
    dateColumn: "created_at",
    dateFormat: "epoch-ms",
    metrics: {
      quantity: qty("Quantity"),
      unit_cost: money("Unit cost", "unit_cost", ["avg", "min", "max"]),
    },
    dims: {
      movement_type: textDim("Movement type", "movement_type"),
      reference_type: textDim("Reference type", "reference_type"),
    },
  },
  register_closures: {
    label: "Register closures",
    table: "register_closures",
    dateColumn: "date",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      total_sales: money("Total sales"),
      cash_sales: money("Cash sales"),
      card_sales: money("Card sales"),
    },
    dims: {},
  },
};

// Default each metric's SQL expression to its key (the snake_case column) where
// it wasn't given one explicitly.
for (const src of Object.values(SOURCE_REGISTRY)) {
  for (const [key, m] of Object.entries(src.metrics)) {
    if (!m.expr) m.expr = key;
  }
}

// Time buckets every source exposes on its primary date column.
const TIME_GRANULARITIES: Array<{ field: string; label: string }> = [
  { field: "day", label: "Day" },
  { field: "month", label: "Month" },
  { field: "quarter", label: "Quarter" },
  { field: "year", label: "Year" },
];
const TIME_FIELDS = new Set(TIME_GRANULARITIES.map((g) => g.field));
const CHART_TYPES = ["bar", "line", "area", "pie", "table"] as const;
const SORTS = new Set(["value_desc", "value_asc", "label_asc", "label_desc"]);
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

// ── SQL fragment builders (registry-driven, never user strings) ──────────────
/** A registry entry by its key: never an inherited property such as "constructor". */
const own = <T>(record: Record<string, T>, key: unknown): T | undefined =>
  typeof key === "string" && Object.hasOwn(record, key) ? record[key] : undefined;

function resolveSource(key: unknown): SourceDef {
  const src = own(SOURCE_REGISTRY, key);
  if (!src) throw new HttpError(400, "Unknown report source");
  return src;
}

/** The record's business date ('YYYY-MM-DD'): an epoch-ms moment's in the business time zone, a text date's own. */
function businessDay(src: SourceDef, timeZone: string): SQL {
  const column = sql.raw(src.dateColumn);
  return src.dateFormat === "epoch-ms" ? sql`business_date(${column}, ${timeZone})` : sql`date(${column})`;
}

/** SQL expression that buckets the source's date column at `gran`, with SQLite's date functions. */
function timeBucketExpr(src: SourceDef, gran: string, timeZone: string): SQL {
  const day = businessDay(src, timeZone);
  switch (gran) {
    case "day": return day;
    case "month": return sql`strftime('%Y-%m', ${day})`;
    case "year": return sql`strftime('%Y', ${day})`;
    case "quarter": return sql`strftime('%Y', ${day}) || '-Q' || ((CAST(strftime('%m', ${day}) AS INTEGER) + 2) / 3)`;
    default: throw new HttpError(400, "Unknown time granularity");
  }
}

/** Resolve a groupBy selector to its SQL expr + kind (for label resolution). */
function resolveGroupBy(src: SourceDef, groupBy: unknown, timeZone: string): { expr: SQL; kind: DimKind } {
  const key = String(groupBy ?? "");
  if (TIME_FIELDS.has(key)) return { expr: timeBucketExpr(src, key, timeZone), kind: "time" };
  const dim = own(src.dims, key);
  if (!dim) throw new HttpError(400, "Unknown group-by dimension");
  return { expr: sql.raw(dim.column), kind: dim.kind };
}

function resolveMetric(src: SourceDef, field: unknown, agg: unknown): { expr: string; agg: Agg; money: boolean } {
  const aggName = String(agg ?? "") as Agg;
  if (field === COUNT_METRIC || aggName === "count") {
    return { expr: "*", agg: "count", money: false };
  }
  const def = own(src.metrics, field);
  if (!def) throw new HttpError(400, "Unknown metric");
  if (!def.aggs.includes(aggName)) throw new HttpError(400, "Unsupported aggregation for this metric");
  return { expr: def.expr, agg: aggName, money: def.money };
}

const NOT_DELETED_SQL = "deleted_at IS NULL";
// A date range runs from the business day's midnight to the last moment before the next one.
const dayStartMs = (d: string, timeZone: string) => startOfDayInTimeZone(d, timeZone);
const dayEndMs = (d: string, timeZone: string) => startOfDayInTimeZone(addDays(d, 1), timeZone) - 1;

// ── FK label resolution ──────────────────────────────────────────────────────
async function resolveFkLabels(db: Db, orgId: string, kind: DimKind, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return out;
  if (kind === "fk-supplier") {
    const rows = await db
      .select({ publicId: inventorySuppliers.publicId, companyName: inventorySuppliers.companyName, tradeName: inventorySuppliers.tradeName })
      .from(inventorySuppliers)
      .where(and(eq(inventorySuppliers.organizationId, orgId), inArray(inventorySuppliers.publicId, unique)));
    for (const r of rows) out.set(r.publicId, r.companyName || r.tradeName || r.publicId);
  } else if (kind === "fk-customer") {
    const rows = await db
      .select({ publicId: customers.publicId, customerType: customers.customerType, fullName: customers.fullName, companyName: customers.companyName })
      .from(customers)
      .where(and(eq(customers.organizationId, orgId), inArray(customers.publicId, unique)));
    for (const r of rows) out.set(r.publicId, customerDisplayName(r) || r.publicId);
  }
  return out;
}

// ── handlers ─────────────────────────────────────────────────────────────────

/** Sanitized catalog for the builder UI (labels + kinds only, no SQL). */
const getReportSchema: RpcHandler = async () => {
  const sources = Object.entries(SOURCE_REGISTRY).map(([key, src]) => ({
    key,
    label: src.label,
    metrics: [
      ...Object.entries(src.metrics).map(([field, m]) => ({
        field,
        label: m.label,
        aggs: m.aggs,
        money: m.money,
      })),
      { field: COUNT_METRIC, label: "Number of records", aggs: ["count"] as Agg[], money: false },
    ],
    dimensions: [
      ...TIME_GRANULARITIES.map((g) => ({ field: g.field, label: g.label, kind: "time" as DimKind })),
      ...Object.entries(src.dims).map(([field, d]) => ({ field, label: d.label, kind: d.kind })),
    ],
    // Filterable = the categorical (non-time) dimensions.
    filters: Object.entries(src.dims).map(([field, d]) => ({ field, label: d.label, kind: d.kind })),
    hasDate: true,
  }));
  return { sources, chartTypes: CHART_TYPES };
};

/** Distinct values for a filterable dimension, with resolved FK labels. */
const getFilterOptions: RpcHandler = async ({ db, session, args }) => {
  const src = resolveSource(args.source);
  const dim = own(src.dims, args.field);
  if (!dim) throw new HttpError(400, "Unknown filter field");
  const column = sql.raw(dim.column);
  const rows = db.all<{ value: string | number | null }>(sql`
    SELECT DISTINCT ${column} AS value FROM ${sql.raw(src.table)}
    WHERE organization_id = ${session.organizationId} AND ${sql.raw(NOT_DELETED_SQL)} AND ${column} IS NOT NULL
      ${src.baseWhere ? sql.raw(`AND ${src.baseWhere}`) : sql``}
    ORDER BY value LIMIT 500`);
  const values = rows.map((r) => (r.value == null ? "" : String(r.value))).filter(Boolean);
  const labels = await resolveFkLabels(db, session.organizationId, dim.kind, values);
  return {
    options: values.map((value) => ({ value, label: labels.get(value) ?? value })),
  };
};

/** Run a whitelisted aggregation and return chart-ready rows, with one total per currency. */
const getReportData: RpcHandler = async ({ db, session, args }) => {
  const timeZone = sessionTimeZone(session);
  // Every selection is checked against the registry before any SQL runs.
  const src = resolveSource(args.source);
  const metricArg = (args.metric ?? {}) as { field?: unknown; agg?: unknown };
  const metric = resolveMetric(src, metricArg.field, metricArg.agg);
  const group = resolveGroupBy(src, args.groupBy, timeZone);

  const where: SQL[] = [sql`organization_id = ${session.organizationId}`, sql.raw(NOT_DELETED_SQL)];
  if (src.baseWhere) where.push(sql.raw(`(${src.baseWhere})`));

  // Date range on the primary date column.
  const range = (args.dateRange ?? {}) as { from?: unknown; to?: unknown };
  const from = typeof range.from === "string" && range.from ? range.from.slice(0, 10) : null;
  const to = typeof range.to === "string" && range.to ? range.to.slice(0, 10) : null;
  const dateColumn = sql.raw(src.dateColumn);
  if (src.dateFormat === "epoch-ms") {
    if (from) where.push(sql`${dateColumn} >= ${dayStartMs(from, timeZone)}`);
    if (to) where.push(sql`${dateColumn} <= ${dayEndMs(to, timeZone)}`);
  } else {
    if (from) where.push(sql`date(${dateColumn}) >= ${from}`);
    if (to) where.push(sql`date(${dateColumn}) <= ${to}`);
  }

  // Categorical equality filters (each field must be a known dimension).
  const filters = Array.isArray(args.filters) ? args.filters : [];
  for (const f of filters as Array<{ field?: unknown; value?: unknown }>) {
    const dim = own(src.dims, f?.field);
    if (!dim) throw new HttpError(400, "Unknown filter field");
    if (f.value == null || f.value === "") continue;
    where.push(sql`${sql.raw(dim.column)} = ${String(f.value)}`);
  }

  // Money is grouped by currency as well, so amounts in two currencies are never added together.
  const businessCurrency = metric.money ? await readBusinessCurrency(db, session.organizationId) : null;
  const currency = !metric.money
    ? sql`NULL`
    : src.currencyColumn
      ? sql`coalesce(${sql.raw(src.currencyColumn)}, ${businessCurrency})`
      : sql`${businessCurrency}`;
  const value = metric.agg === "count" ? sql`COUNT(*)` : sql.raw(`${metric.agg.toUpperCase()}(${metric.expr})`);
  const sort = SORTS.has(String(args.sort)) ? String(args.sort) : group.kind === "time" ? "label_asc" : "value_desc";
  const orderBy = sql.raw(
    sort === "label_asc" ? "report_dim ASC NULLS LAST" :
    sort === "label_desc" ? "report_dim DESC NULLS LAST" :
    sort === "value_asc" ? "report_value ASC NULLS LAST" : "report_value DESC NULLS LAST",
  );
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number(args.limit) || DEFAULT_LIMIT));

  // Aliases no source has as a column: SQLite resolves a GROUP BY name to a table column first.
  type Row = { report_dim: string | number | null; report_currency: string | null; report_value: number | null; report_count: number };
  const raw = db.all<Row>(sql`
    SELECT ${group.expr} AS report_dim, ${currency} AS report_currency, ${value} AS report_value, COUNT(*) AS report_count
    FROM ${sql.raw(src.table)}
    WHERE ${sql.join(where, sql` AND `)}
    GROUP BY report_dim, report_currency
    ORDER BY ${orderBy}, report_currency
    LIMIT ${limit}`);

  // Resolve FK dimension keys to display names in one batch.
  const labels =
    group.kind === "fk-supplier" || group.kind === "fk-customer"
      ? await resolveFkLabels(db, session.organizationId, group.kind, raw.map((r) => String(r.report_dim ?? "")))
      : new Map<string, string>();

  // Stored money is REAL rounded to the cent, so aggregates are rounded after SQL: 0.10 + 0.20 is 0.30.
  const decimals = metric.agg === "count" ? 0 : metric.money ? 2 : 3;
  const mixed = new Set(raw.map((r) => r.report_currency)).size > 1;
  const rows = raw.map((r) => {
    const key = r.report_dim == null ? "" : String(r.report_dim);
    const label = key === "" ? "—" : labels.get(key) ?? key;
    return {
      key,
      label: mixed && r.report_currency ? `${label} · ${r.report_currency}` : label,
      value: roundTo(Number(r.report_value ?? 0), decimals),
      count: Number(r.report_count ?? 0),
      currency: r.report_currency,
    };
  });

  const byCurrency = new Map<string | null, number>();
  for (const r of rows) byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + r.value);
  const totals = [...byCurrency]
    .map(([code, total]) => ({ currency: code, total: roundTo(total, decimals) }))
    .sort((a, b) => String(a.currency ?? "").localeCompare(String(b.currency ?? "")));
  return {
    rows,
    meta: {
      source: String(args.source),
      metricMoney: metric.money,
      groupKind: group.kind,
      totals,
      count: rows.length,
    },
  };
};

// ── saved-report CRUD ────────────────────────────────────────────────────────
function savedReportResponse(row: SavedReport) {
  return {
    publicId: row.publicId,
    name: row.name,
    config: row.config,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdByUserId: row.createdByUserId,
    version: row.version,
  };
}

async function findReport(db: Db, organizationId: string, publicId: string) {
  const rows = await db
    .select()
    .from(savedReports)
    .where(and(eq(savedReports.organizationId, organizationId), eq(savedReports.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

const listReports: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(savedReports)
    .where(and(eq(savedReports.organizationId, session.organizationId), isNull(savedReports.deletedAt)))
    .orderBy(desc(savedReports.updatedAt), desc(savedReports.createdAt));
  return rows.map(savedReportResponse);
};

const getReport: RpcHandler = async ({ db, session, args }) => {
  const id = safeNormalizePublicId(args.id);
  if (!id) return null;
  const row = await findReport(db, session.organizationId, id);
  if (!row || row.deletedAt != null) return null;
  return savedReportResponse(row);
};

const saveReport: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Report name is required");
  const config = args.config ?? {};
  // Validate the stored definition names a real source (fail fast on garbage).
  resolveSource((config as { source?: unknown }).source);
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "reports.saveReport",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const lockId = args.id ? normalizePublicId(String(args.id)) : String(args.syncId ?? args.clientMutationId);
      await lockMutationResources(tx, [{ table: "saved_reports", publicId: lockId }]);
      const now = Date.now();
      let publicId: string;
      const existing = args.id ? await findReport(tx, organizationId, normalizePublicId(String(args.id))) : null;
      if (existing) {
        publicId = existing.publicId;
        const updated = await tx
          .update(savedReports)
          .set({
            name,
            config,
            ...(args.syncId ? { syncId: String(args.syncId) } : {}),
            version: atomicVersionIncrement(savedReports.version),
            updatedAt: now,
            updatedByUserId: userId,
          })
          .where(
            and(
              eq(savedReports.id, existing.id),
              isNull(savedReports.deletedAt),
              ...(expectedVersion == null ? [] : [eq(savedReports.version, expectedVersion)]),
            ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findReport(tx, organizationId, publicId),
            safeCurrent: savedReportResponse,
          });
        }
      } else {
        publicId = args.id
          ? normalizePublicId(String(args.id))
          : await allocatePublicId("savedReports", async (candidate) => (await findReport(tx, organizationId, candidate)) !== null);
        await tx.insert(savedReports).values({
          organizationId,
          publicId,
          name,
          config,
          createdByUserId: userId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? args.id }),
        });
      }
      const saved = (await findReport(tx, organizationId, publicId))!;
      return {
        result: savedReportResponse(saved),
        entityKinds: ["saved_reports"],
        touchedSyncIds: [String(saved.syncId ?? args.syncId ?? saved.publicId)],
      };
    },
  );
};

const deleteReport: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A report is required");
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "reports.deleteReport",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "saved_reports", publicId: id }]);
      const existing = await findReport(tx, organizationId, id);
      if (existing && existing.deletedAt == null) {
        const now = Date.now();
        const updated = await tx
          .update(savedReports)
          .set({
            deletedAt: now,
            deletedByUserId: userId,
            version: atomicVersionIncrement(savedReports.version),
            updatedAt: now,
            updatedByUserId: userId,
          })
          .where(
            and(
              eq(savedReports.id, existing.id),
              isNull(savedReports.deletedAt),
              ...(expectedVersion == null ? [] : [eq(savedReports.version, expectedVersion)]),
            ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findReport(tx, organizationId, id),
            safeCurrent: savedReportResponse,
          });
        }
      } else if (existing && expectedVersion != null) {
        await resolveConditionalWrite({
          updated: [],
          expectedVersion,
          loadCurrent: async () => existing,
          safeCurrent: savedReportResponse,
        });
      }
      return {
        result: { success: true },
        entityKinds: ["saved_reports"],
        touchedSyncIds: [String(existing?.syncId ?? args.syncId ?? id)],
      };
    },
  );
};

export const reportHandlers: Record<string, RpcHandler> = {
  "reports.getReportSchema": getReportSchema,
  "reports.getFilterOptions": getFilterOptions,
  "reports.getReportData": getReportData,
  "reports.listReports": listReports,
  "reports.getReport": getReport,
  "reports.saveReport": saveReport,
  "reports.deleteReport": deleteReport,
};

export const reportMutations = ["reports.saveReport", "reports.deleteReport"];
