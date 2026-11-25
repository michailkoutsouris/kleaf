// Report builder backend. Two concerns live here:
//
//  1. A whitelisted AGGREGATION engine (`reports.getReportData`). The client
//     never sends SQL — it composes a query from a server-defined catalog of
//     sources × metrics × dimensions × filters (SOURCE_REGISTRY below). Every
//     identifier that reaches SQL comes from that registry (never from user
//     input); only *values* (org id, filter values, date bounds, limit) are
//     bound as parameters. That split is the security boundary: arbitrary
//     grouping/filtering, zero injection surface, always org-scoped and
//     soft-delete-aware.
//
//  2. CRUD for SAVED reports (`reports.list/get/save/deleteReport`) — a user's
//     stored report definition. These are disposable config (not reversible
//     business records), so they carry idempotency receipts + soft-delete but
//     no activity-log/History wiring.
import { and, desc, eq, isNull } from "drizzle-orm";
import { createPool, getSql } from "../db/client";
import { savedReports, type SavedReport } from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";
import { addDays, sessionTimeZone, startOfDayInTimeZone } from "../lib/zonedDateTime";

// ── registry types (server-only; hold SQL fragments) ─────────────────────────
type DateFormat = "date-text" | "datetime-text" | "epoch-ms";
type Agg = "sum" | "avg" | "min" | "max" | "count";
type DimKind = "text" | "time" | "fk-supplier" | "fk-customer";

interface MetricDef {
  label: string;
  /** SQL scalar expression on the row (e.g. "total_amount" or
   *  "(totals->>'grossAmount')"). Ignored for the count metric. */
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
  /** Static extra predicate always ANDed in (e.g. exclude cancelled invoices). */
  baseWhere?: string;
  metrics: Record<string, MetricDef>;
  dims: Record<string, DimDef>;
}

// `expr` defaults to the metric's own key (its snake_case column) — normalized
// after the registry literal below; jsonb/derived metrics pass expr explicitly.
const money = (label: string, expr = "", aggs: Agg[] = ["sum", "avg", "min", "max"]): MetricDef => ({ label, expr, aggs, money: true });
const qty = (label: string, expr = "", aggs: Agg[] = ["sum", "avg", "min", "max"]): MetricDef => ({ label, expr, aggs, money: false });

const supplierDim = (column = "supplier_id"): DimDef => ({ label: "Supplier", kind: "fk-supplier", column });
const customerDim = (column = "customer_id"): DimDef => ({ label: "Customer", kind: "fk-customer", column });
const textDim = (label: string, column: string): DimDef => ({ label, kind: "text", column });

// The count metric is universal and field-independent (COUNT(*)).
const COUNT_METRIC = "__count";

const SOURCE_REGISTRY: Record<string, SourceDef> = {
  purchase_orders: {
    label: "Purchase orders",
    table: "purchase_orders",
    dateColumn: "order_date",
    dateFormat: "date-text",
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
    dateFormat: "date-text",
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
  bills: {
    label: "Expenses (bills)",
    table: "bills",
    dateColumn: "date",
    dateFormat: "date-text",
    metrics: {
      amount: money("Bill total"),
      paid_amount: money("Amount paid"),
    },
    dims: {
      supplier: supplierDim(),
      status: textDim("Status", "status"),
    },
  },
  invoices: {
    label: "Invoices",
    table: "invoices",
    dateColumn: "issue_date",
    dateFormat: "date-text",
    // Cancelled (ακύρωση) documents are legally void — exclude from revenue.
    baseWhere: "cancelled_at IS NULL",
    metrics: {
      gross: money("Gross total", "(totals->>'grossAmount')"),
      net: money("Net total", "(totals->>'netAmount')"),
      vat: money("VAT total", "(totals->>'vatAmount')"),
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
    dateFormat: "date-text",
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
    dateFormat: "datetime-text",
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
    dateFormat: "date-text",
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
function resolveSource(key: unknown): SourceDef {
  const src = typeof key === "string" ? SOURCE_REGISTRY[key] : undefined;
  if (!src) throw new HttpError(400, "Unknown report source");
  return src;
}

/** SQL expression that buckets the source's date column at `gran`. */
function timeBucketExpr(fmt: DateFormat, col: string, gran: string, zone: () => string): string {
  if (fmt === "epoch-ms") {
    // Days, months and years of the business time zone, which is a bound parameter.
    const ts = `(to_timestamp(${col} / 1000.0) AT TIME ZONE ${zone()}::text)`;
    switch (gran) {
      case "day": return `to_char(${ts}, 'YYYY-MM-DD')`;
      case "month": return `to_char(${ts}, 'YYYY-MM')`;
      case "year": return `to_char(${ts}, 'YYYY')`;
      case "quarter": return `(to_char(${ts}, 'YYYY') || '-Q' || extract(quarter from ${ts})::int)`;
      default: throw new HttpError(400, "Unknown time granularity");
    }
  }
  // text 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM:SS' — substring slicing is exact.
  switch (gran) {
    case "day": return `substr(${col}, 1, 10)`;
    case "month": return `substr(${col}, 1, 7)`;
    case "year": return `substr(${col}, 1, 4)`;
    case "quarter": return `(substr(${col}, 1, 4) || '-Q' || ceil(substr(${col}, 6, 2)::numeric / 3.0)::int)`;
    default: throw new HttpError(400, "Unknown time granularity");
  }
}

/** Resolve a groupBy selector to its SQL expr + kind (for label resolution). */
function resolveGroupBy(src: SourceDef, groupBy: unknown, zone: () => string): { expr: string; kind: DimKind } {
  const key = String(groupBy ?? "");
  if (TIME_FIELDS.has(key)) {
    return { expr: timeBucketExpr(src.dateFormat, src.dateColumn, key, zone), kind: "time" };
  }
  const dim = src.dims[key];
  if (!dim) throw new HttpError(400, "Unknown group-by dimension");
  return { expr: dim.column, kind: dim.kind };
}

function resolveMetric(src: SourceDef, field: unknown, agg: unknown): { expr: string; agg: Agg; money: boolean } {
  const aggName = String(agg ?? "") as Agg;
  if (field === COUNT_METRIC || aggName === "count") {
    return { expr: "*", agg: "count", money: false };
  }
  const def = src.metrics[String(field ?? "")];
  if (!def) throw new HttpError(400, "Unknown metric");
  if (!def.aggs.includes(aggName)) throw new HttpError(400, "Unsupported aggregation for this metric");
  return { expr: def.expr, agg: aggName, money: def.money };
}

const NOT_DELETED_SQL = "deleted_at IS NULL";
// A date range runs from the business day's midnight to the last moment before the next one.
const dayStartMs = (d: string, timeZone: string) => startOfDayInTimeZone(d, timeZone);
const dayEndMs = (d: string, timeZone: string) => startOfDayInTimeZone(addDays(d, 1), timeZone) - 1;

// ── FK label resolution ──────────────────────────────────────────────────────
type SqlFn = ReturnType<typeof getSql>;

async function resolveFkLabels(
  sqlFn: SqlFn,
  orgId: string,
  kind: DimKind,
  ids: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return out;
  if (kind === "fk-supplier") {
    const rows = (await sqlFn(
      `SELECT public_id, company_name, trade_name FROM inventory_suppliers
       WHERE organization_id = $1 AND public_id = ANY($2)`,
      [orgId, unique],
    )) as Array<{ public_id: string; company_name: string | null; trade_name: string | null }>;
    for (const r of rows) out.set(r.public_id, r.company_name || r.trade_name || r.public_id);
  } else if (kind === "fk-customer") {
    const rows = (await sqlFn(
      `SELECT public_id, full_name, company_name FROM customers
       WHERE organization_id = $1 AND public_id = ANY($2)`,
      [orgId, unique],
    )) as Array<{ public_id: string; full_name: string | null; company_name: string | null }>;
    for (const r of rows) out.set(r.public_id, r.full_name || r.company_name || r.public_id);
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
const getFilterOptions: RpcHandler = async ({ env, session, args }) => {
  const src = resolveSource(args.source);
  const dim = src.dims[String(args.field ?? "")];
  if (!dim) throw new HttpError(400, "Unknown filter field");
  const sqlFn = getSql(env);
  const where = [`organization_id = $1`, NOT_DELETED_SQL, `${dim.column} IS NOT NULL`];
  if (src.baseWhere) where.push(src.baseWhere);
  const rows = (await sqlFn(
    `SELECT DISTINCT ${dim.column} AS value FROM ${src.table}
     WHERE ${where.join(" AND ")}
     ORDER BY value LIMIT 500`,
    [session.organizationId],
  )) as Array<{ value: string | null }>;
  const values = rows.map((r) => (r.value == null ? "" : String(r.value))).filter(Boolean);
  const labels = await resolveFkLabels(sqlFn, session.organizationId, dim.kind, values);
  return {
    options: values.map((value) => ({ value, label: labels.get(value) ?? value })),
  };
};

/** Run a whitelisted aggregation and return chart-ready rows. Core is split
 *  from the RPC handler so the schedules cron (routes/schedules.ts) can run a
 *  saved report's config without a session — same whitelist boundary. */
export async function runReportQuery(
  env: Parameters<RpcHandler>[0]["env"],
  organizationId: string,
  args: Record<string, any>,
  timeZone: string,
) {
  const src = resolveSource(args.source);
  const metricArg = (args.metric ?? {}) as { field?: unknown; agg?: unknown };
  const metric = resolveMetric(src, metricArg.field, metricArg.agg);

  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  const where = [`organization_id = ${add(organizationId)}`, NOT_DELETED_SQL];
  const group = resolveGroupBy(src, args.groupBy, () => add(timeZone));
  if (src.baseWhere) where.push(src.baseWhere);

  // Date range on the primary date column.
  const range = (args.dateRange ?? {}) as { from?: unknown; to?: unknown };
  const from = typeof range.from === "string" && range.from ? range.from.slice(0, 10) : null;
  const to = typeof range.to === "string" && range.to ? range.to.slice(0, 10) : null;
  if (from || to) {
    if (src.dateFormat === "epoch-ms") {
      if (from) where.push(`${src.dateColumn} >= ${add(dayStartMs(from, timeZone))}`);
      if (to) where.push(`${src.dateColumn} <= ${add(dayEndMs(to, timeZone))}`);
    } else {
      const day = `substr(${src.dateColumn}, 1, 10)`;
      if (from) where.push(`${day} >= ${add(from)}`);
      if (to) where.push(`${day} <= ${add(to)}`);
    }
  }

  // Categorical equality filters (each field must be a known dimension).
  const filters = Array.isArray(args.filters) ? args.filters : [];
  for (const f of filters as Array<{ field?: unknown; value?: unknown }>) {
    const dim = src.dims[String(f?.field ?? "")];
    if (!dim) throw new HttpError(400, "Unknown filter field");
    if (f.value == null || f.value === "") continue;
    where.push(`${dim.column} = ${add(String(f.value))}`);
  }

  const valueExpr = metric.agg === "count" ? "COUNT(*)::numeric" : `${metric.agg.toUpperCase()}((${metric.expr})::numeric)`;
  const sort = SORTS.has(String(args.sort)) ? String(args.sort) : group.kind === "time" ? "label_asc" : "value_desc";
  const orderBy =
    sort === "label_asc" ? "dim ASC NULLS LAST" :
    sort === "label_desc" ? "dim DESC NULLS LAST" :
    sort === "value_asc" ? "value ASC NULLS LAST" : "value DESC NULLS LAST";
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number(args.limit) || DEFAULT_LIMIT));

  const text = `SELECT ${group.expr} AS dim, ${valueExpr} AS value, COUNT(*)::int AS n
    FROM ${src.table}
    WHERE ${where.join(" AND ")}
    GROUP BY dim
    ORDER BY ${orderBy}
    LIMIT ${add(limit)}`;

  const sqlFn = getSql(env);
  const raw = (await sqlFn(text, params)) as Array<{ dim: string | null; value: string | number | null; n: number }>;

  // Resolve FK dimension keys to display names in one batch.
  const labels =
    group.kind === "fk-supplier" || group.kind === "fk-customer"
      ? await resolveFkLabels(sqlFn, organizationId, group.kind, raw.map((r) => String(r.dim ?? "")))
      : new Map<string, string>();

  const rows = raw.map((r) => {
    const key = r.dim == null ? "" : String(r.dim);
    const label = key === "" ? "—" : labels.get(key) ?? key;
    return { key, label, value: Number(r.value ?? 0), count: Number(r.n ?? 0) };
  });

  const total = rows.reduce((s, r) => s + r.value, 0);
  return {
    rows,
    meta: {
      source: String(args.source),
      metricMoney: metric.money,
      groupKind: group.kind,
      total,
      count: rows.length,
    },
  };
}

const getReportData: RpcHandler = async ({ env, session, args }) => {
  return runReportQuery(env, session.organizationId, args, sessionTimeZone(session));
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

export async function findReport(db: Parameters<RpcHandler>[0]["db"], organizationId: string, publicId: string) {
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

const saveReport: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Report name is required");
  const config = args.config ?? {};
  // Validate the stored definition names a real source (fail fast on garbage).
  resolveSource((config as { source?: unknown }).source);
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "reports.saveReport",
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
          { table: "saved_reports", publicId: lockId },
        ]);
        const now = Date.now();
        let publicId: string;
        if (args.id) {
          publicId = normalizePublicId(String(args.id));
          const existing = await findReport(tx, organizationId, publicId);
          if (existing) {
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
                expectedVersion == null
                  ? and(
                      eq(savedReports.id, existing.id),
                      eq(savedReports.organizationId, organizationId),
                      isNull(savedReports.deletedAt),
                    )
                  : and(
                      eq(savedReports.id, existing.id),
                      eq(savedReports.organizationId, organizationId),
                      eq(savedReports.version, expectedVersion),
                      isNull(savedReports.deletedAt),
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
            await tx.insert(savedReports).values({
              organizationId,
              publicId,
              name,
              config,
              createdByUserId: userId,
              createdAt: now,
              ...buildCreateSyncFields({
                now,
                userId,
                syncId: args.syncId ?? args.id,
              }),
            });
          }
        } else {
          publicId = await allocatePublicId(
            "savedReports",
            async (candidate) =>
              (await findReport(tx, organizationId, candidate)) !== null,
          );
          await tx.insert(savedReports).values({
            organizationId,
            publicId,
            name,
            config,
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
          });
        }
        const saved = (await findReport(tx, organizationId, publicId))!;
        return {
          result: savedReportResponse(saved),
          entityKinds: ["saved_reports"],
          touchedSyncIds: [
            String(saved.syncId ?? args.syncId ?? saved.publicId),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteReport: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A report is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "reports.deleteReport",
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
          { table: "saved_reports", publicId: id },
        ]);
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
              expectedVersion == null
                ? and(
                    eq(savedReports.id, existing.id),
                    eq(savedReports.organizationId, organizationId),
                    isNull(savedReports.deletedAt),
                  )
                : and(
                    eq(savedReports.id, existing.id),
                    eq(savedReports.organizationId, organizationId),
                    eq(savedReports.version, expectedVersion),
                    isNull(savedReports.deletedAt),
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
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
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
