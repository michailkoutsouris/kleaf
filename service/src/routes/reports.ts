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
import { and, desc, inArray, isNull, sql, type SQL } from "drizzle-orm";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { addDays, startOfDayInTimeZone } from "../../../src/shared/business-dates";
import { LIST_MAX } from "../../../src/shared/field-limits";
import type { LocalDb as Db } from "../local/database";
import { runMutation } from "../local/mutations";
import { customers, inventorySuppliers, personnel, productsServices, savedReports, type SavedReport, createStamp } from "../local/schema";
import { roundMoney, roundTo } from "../../../src/shared/rounding";
import { HttpError, RpcError } from "../lib/rpc-error";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import {
  INVOICE_SOURCE_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PURCHASE_ORDER_KINDS,
  PURCHASE_ORDER_STATUSES,
  RENTAL_PAYMENT_STATUSES,
  RENTAL_STATUSES,
  REPAIR_ORDER_STATUSES,
  REPORT_CHART_TYPES,
  STOCK_MOVEMENT_TYPES,
  STOCK_REFERENCE_TYPES,
  VOID_PURCHASE_ORDER_STATUS,
  type ReportAggregation as Agg,
} from "../../../src/shared/vocabularies";
import type { EnumDefinition, EnumEntry } from "../../../src/shared/vocabulary";
import { INVOICE_DOCUMENT_KINDS, NEGATIVE_DOCUMENT_KINDS, OFF_BOOKS_DOCUMENT_KINDS } from "../../../src/shared/business-documents";
import { findByPublicId, findForUpsert, softDelete, updateVersioned } from "../local/entity-store";

/** "text": a 'YYYY-MM-DD' date or a local date and time; "epoch-ms": a moment, bucketed in the business time zone. */
type DateFormat = "text" | "epoch-ms";
/** "enum": a stored code, labelled with its vocabulary's English label, which the window words. */
type DimKind = "text" | "enum" | "time" | "fk-supplier" | "fk-customer" | "fk-personnel" | "fk-catalog-item";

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
  /** An "enum" dimension's codes and their labels. */
  entries?: Readonly<Record<string, EnumEntry>>;
}
interface SourceDef {
  label: string;
  /** Its table, or a query of the rows it reads. */
  table: string;
  /** The column its records are counted by, where a row of it is not always one; every row otherwise. */
  counts?: string;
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
const personnelDim = (label: string, column: string): DimDef => ({ label, kind: "fk-personnel", column });
const textDim = (label: string, column: string): DimDef => ({ label, kind: "text", column });
const enumDim = (label: string, column: string, codes: EnumDefinition<string>): DimDef => ({ label, kind: "enum", column, entries: codes.entries });

// The count metric is universal and field-independent (COUNT(*)).
const COUNT_METRIC = "__count";

// SQL forms of the shared rules: every live purchase order of either kind, as
// the Expenses tab lists it (isLiveExpense), and the books rule for business
// documents (inBooks, booksSign) the accountant export applies.
const sqlList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");
const LIVE_EXPENSE_WHERE = `coalesce(status, '') <> '${VOID_PURCHASE_ORDER_STATUS}'`;
const IN_BOOKS_WHERE = `cancelled_at IS NULL AND document_number IS NOT NULL AND document_kind NOT IN (${sqlList(OFF_BOOKS_DOCUMENT_KINDS)})`;
// What came back of a sale is a row of its own beside it, on its own day: a figure of what was sold
// is empty on it, and one of what came back is empty on a sale, so no sum or average mixes the two.
const SALES_AND_RETURNS = `(
  SELECT deleted_at, public_id AS sale_id, sale_date AS day, currency, customer_id, payment_method, payment_status, amount, paid_amount, NULL AS returned, amount AS kept
  FROM customer_sales
  UNION ALL
  SELECT r.deleted_at, NULL, r.return_date, s.currency, s.customer_id, s.payment_method, s.payment_status, NULL, NULL, r.amount, -r.amount
  FROM sale_returns r JOIN customer_sales s ON s.public_id = r.customer_sale_id)`;
const ITEMS_AND_RETURNS = `(
  SELECT i.deleted_at, i.public_id AS line_id, s.sale_date AS day, s.currency, s.customer_id, i.product_service_id, i.quantity, i.line_total, i.net_amount,
    NULL AS returned_quantity, i.quantity AS kept_quantity, i.net_amount AS kept_net
  FROM customer_sale_items i JOIN customer_sales s ON s.public_id = i.customer_sale_id
  UNION ALL
  SELECT b.deleted_at, NULL, r.return_date, s.currency, s.customer_id, i.product_service_id, NULL, NULL, NULL, b.quantity, -b.quantity, -b.net_amount
  FROM sale_return_items b JOIN sale_returns r ON r.public_id = b.sale_return_id
    JOIN customer_sale_items i ON i.public_id = b.customer_sale_item_id JOIN customer_sales s ON s.public_id = r.customer_sale_id)`;
const booked = (expr: string) => `(${expr}) * (CASE WHEN document_kind IN (${sqlList(NEGATIVE_DOCUMENT_KINDS)}) THEN -1 ELSE 1 END)`;

const SOURCE_REGISTRY: Record<string, SourceDef> = {
  expenses: {
    label: "Expenses",
    table: "purchase_orders",
    dateColumn: "order_date",
    dateFormat: "text",
    currencyColumn: "currency",
    baseWhere: LIVE_EXPENSE_WHERE,
    metrics: {
      total_amount: money("Amount"),
      paid_amount: money("Amount paid"),
      subtotal: money("Subtotal"),
      tax_amount: money("Tax"),
    },
    dims: {
      supplier: supplierDim(),
      kind: enumDim("Type", "kind", PURCHASE_ORDER_KINDS),
      status: enumDim("Status", "status", PURCHASE_ORDER_STATUSES),
      payment_status: enumDim("Payment status", "payment_status", PAYMENT_STATUSES),
      payment_method: enumDim("Payment method", "payment_method", PAYMENT_METHODS),
      currency: textDim("Currency", "currency"),
    },
  },
  customer_sales: {
    label: "Sales",
    table: SALES_AND_RETURNS,
    counts: "sale_id",
    dateColumn: "day",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      amount: money("Sale total"),
      returned: money("Returned"),
      kept: money("Sales less returns", "", ["sum"]),
      paid_amount: money("Amount paid"),
    },
    dims: {
      customer: customerDim(),
      payment_method: enumDim("Payment method", "payment_method", PAYMENT_METHODS),
      payment_status: enumDim("Payment status", "payment_status", PAYMENT_STATUSES),
    },
  },
  // What the sales sold, a row a line; a line's customer and currency are its sale's.
  sold_items: {
    label: "Items sold",
    table: ITEMS_AND_RETURNS,
    counts: "line_id",
    dateColumn: "day",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      quantity: qty("Quantity", "", ["sum", "avg"]),
      line_total: money("Line total"),
      net_amount: money("Net total"),
      returned_quantity: qty("Returned quantity", "", ["sum"]),
      kept_quantity: qty("Quantity less returns", "", ["sum"]),
      kept_net: money("Net total less returns", "", ["sum"]),
    },
    dims: {
      item: { label: "Item", kind: "fk-catalog-item", column: "product_service_id" },
      customer: customerDim(),
    },
  },
  invoices: {
    label: "Invoices",
    table: "invoices",
    dateColumn: "issue_date",
    dateFormat: "text",
    currencyColumn: "currency",
    baseWhere: IN_BOOKS_WHERE,
    metrics: {
      gross: money("Gross total", booked("json_extract(totals, '$.grossAmount')")),
      net: money("Net total", booked("json_extract(totals, '$.netAmount')")),
      vat: money("VAT total", booked("json_extract(totals, '$.vatAmount')")),
    },
    dims: {
      document_kind: enumDim("Document type", "document_kind", INVOICE_DOCUMENT_KINDS),
      source_type: enumDim("Source", "source_type", INVOICE_SOURCE_TYPES),
      payment_method: enumDim("Payment method", "payment_method", PAYMENT_METHODS),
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
      status: enumDim("Status", "status", REPAIR_ORDER_STATUSES),
      customer: customerDim(),
      technician: personnelDim("Technician", "technician_id"),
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
      agreement_status: enumDim("Agreement status", "agreement_status", RENTAL_STATUSES),
      payment_status: enumDim("Payment status", "payment_status", RENTAL_PAYMENT_STATUSES),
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
      unit_cost: money("Unit cost", "nullif(unit_cost, 0)", ["avg", "min", "max"]),
    },
    dims: {
      movement_type: enumDim("Movement type", "movement_type", STOCK_MOVEMENT_TYPES),
      reference_type: enumDim("Reference type", "reference_type", STOCK_REFERENCE_TYPES),
    },
  },
  register_closures: {
    label: "Register closures",
    table: "register_closures",
    dateColumn: "date",
    dateFormat: "text",
    currencyColumn: "currency",
    metrics: {
      total_sales: money("Total takings"),
      cash_sales: money("Cash takings"),
      card_sales: money("Card takings"),
    },
    dims: {},
  },
};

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
/** The groups a report shows unless asked for another number: the largest ones, or every bucket of time. */
const TOP_GROUPS = 100;

/** A registry entry by its key: never an inherited property such as "constructor". */
const own = <T>(record: Record<string, T>, key: unknown): T | undefined =>
  typeof key === "string" && Object.hasOwn(record, key) ? record[key] : undefined;

/** Refuses a selection the registry does not have, with the ones it has. */
const unknownSelection = (field: string, message: string, allowed: readonly string[]) =>
  new RpcError({ status: 400, code: "VALIDATION_ERROR", message, details: { fields: [{ field, problem: "is not one this report source has", allowed }] } });

function resolveSource(key: unknown): SourceDef {
  const src = own(SOURCE_REGISTRY, key);
  if (!src) throw unknownSelection("source", "Unknown report source", Object.keys(SOURCE_REGISTRY));
  return src;
}

function resolveFilter(src: SourceDef, field: unknown, path: string): DimDef {
  const dim = own(src.dims, field);
  if (!dim) throw unknownSelection(path, "Unknown filter field", Object.keys(src.dims));
  return dim;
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

/** Resolve a groupBy selector to its SQL expr, and its kind and codes for the labels. */
function resolveGroupBy(src: SourceDef, groupBy: unknown, timeZone: string): { expr: SQL } & LabelledBy {
  const key = String(groupBy ?? "");
  if (TIME_FIELDS.has(key)) return { expr: timeBucketExpr(src, key, timeZone), kind: "time" };
  const dim = own(src.dims, key);
  if (!dim) throw unknownSelection("groupBy", "Unknown group-by dimension", [...TIME_FIELDS, ...Object.keys(src.dims)]);
  return { expr: sql.raw(dim.column), kind: dim.kind, entries: dim.entries };
}

function resolveMetric(src: SourceDef, field: unknown, agg: unknown): { expr: string; agg: Agg; money: boolean } {
  const aggName = String(agg ?? "") as Agg;
  if (field === COUNT_METRIC || aggName === "count") {
    return { expr: "*", agg: "count", money: false };
  }
  const def = own(src.metrics, field);
  if (!def) throw unknownSelection("metric.field", "Unknown metric", [...Object.keys(src.metrics), COUNT_METRIC]);
  if (!def.aggs.includes(aggName)) throw unknownSelection("metric.agg", "Unsupported aggregation for this metric", def.aggs);
  return { expr: def.expr, agg: aggName, money: def.money };
}

const NOT_DELETED_SQL = "deleted_at IS NULL";
// A date range runs from the business day's midnight to the last moment before the next one.
const dayStartMs = (d: string, timeZone: string) => startOfDayInTimeZone(d, timeZone);
const dayEndMs = (d: string, timeZone: string) => startOfDayInTimeZone(addDays(d, 1), timeZone) - 1;

type LabelledBy = { kind: DimKind; entries?: DimDef["entries"] };

/** What each stored value of a dimension is called: a record's name, or a code's label. A value with neither (a date, a currency) is missing. */
async function resolveLabels(db: Db, { kind, entries }: LabelledBy, values: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(values.filter(Boolean))];
  if (unique.length === 0) return out;
  for (const code of entries ? unique : []) {
    const label = own(entries!, code)?.label;
    if (label) out.set(code, label);
  }
  if (kind === "fk-supplier") {
    const rows = await db
      .select({ publicId: inventorySuppliers.publicId, name: inventorySuppliers.name, legalName: inventorySuppliers.legalName })
      .from(inventorySuppliers)
      .where(and(inArray(inventorySuppliers.publicId, unique)));
    for (const r of rows) out.set(r.publicId, r.name || r.legalName || r.publicId);
  } else if (kind === "fk-customer") {
    const rows = await db
      .select({ publicId: customers.publicId, customerType: customers.customerType, fullName: customers.fullName, companyName: customers.companyName })
      .from(customers)
      .where(and(inArray(customers.publicId, unique)));
    for (const r of rows) out.set(r.publicId, customerDisplayName(r) || r.publicId);
  } else if (kind === "fk-personnel") {
    const rows = await db
      .select({ publicId: personnel.publicId, fullName: personnel.fullName })
      .from(personnel)
      .where(inArray(personnel.publicId, unique));
    for (const r of rows) out.set(r.publicId, r.fullName || r.publicId);
  } else if (kind === "fk-catalog-item") {
    const rows = await db
      .select({ publicId: productsServices.publicId, customName: productsServices.customName })
      .from(productsServices)
      .where(inArray(productsServices.publicId, unique));
    for (const r of rows) out.set(r.publicId, r.customName);
  }
  return out;
}

/** Sanitized catalog for the builder UI (labels + kinds only, no SQL); its labels are English keys the window words. */
export function reportCatalog() {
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
  return { sources, chartTypes: REPORT_CHART_TYPES.values, countMetric: COUNT_METRIC };
}

const getReportSchema = defineHandler("reports.getReportSchema", async () => reportCatalog());

/** Distinct values for a filterable dimension, with resolved FK labels. */
const getFilterOptions = defineHandler("reports.getFilterOptions", async ({ db, args }) => {
  const src = resolveSource(args.source);
  const dim = resolveFilter(src, args.field, "field");
  const column = sql.raw(dim.column);
  const rows = db.all<{ value: string | number | null }>(sql`
    SELECT DISTINCT ${column} AS value FROM ${sql.raw(src.table)}
    WHERE ${sql.raw(NOT_DELETED_SQL)} AND ${column} IS NOT NULL
      ${src.baseWhere ? sql.raw(`AND ${src.baseWhere}`) : sql``}
    ORDER BY value LIMIT 500`);
  const values = rows.map((r) => (r.value == null ? "" : String(r.value))).filter(Boolean);
  const labels = await resolveLabels(db, dim, values);
  return {
    options: values.map((value) => ({ value, label: labels.get(value) ?? value })),
  };
});

/** Run a whitelisted aggregation and return chart-ready rows, with one total per currency. */
const getReportData = defineHandler("reports.getReportData", async ({ db, session, args }) => {
  const timeZone = session.timeZone;
  // Every selection is checked against the registry before any SQL runs.
  const src = resolveSource(args.source);
  const metricArg = (args.metric ?? {}) as { field?: unknown; agg?: unknown };
  const metric = resolveMetric(src, metricArg.field, metricArg.agg);
  const group = resolveGroupBy(src, args.groupBy, timeZone);

  const where: SQL[] = [sql.raw(NOT_DELETED_SQL)];
  if (src.baseWhere) where.push(sql.raw(`(${src.baseWhere})`));

  // Date range on the primary date column.
  const from = args.dateRange?.from || null;
  const to = args.dateRange?.to || null;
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
  const filterLabels: Array<{ field: string; label: string }> = [];
  for (const [index, f] of (filters as Array<{ field?: unknown; value?: unknown }>).entries()) {
    const dim = resolveFilter(src, f?.field, `filters[${index}].field`);
    if (f.value == null || f.value === "") continue;
    const value = String(f.value);
    if (dim.entries && !own(dim.entries, value)) throw unknownSelection(`filters[${index}].value`, "Unknown filter value", Object.keys(dim.entries));
    where.push(sql`${sql.raw(dim.column)} = ${value}`);
    filterLabels.push({ field: String(f.field), label: (await resolveLabels(db, dim, [value])).get(value) ?? value });
  }

  // Money is grouped by currency as well, so amounts in two currencies are never added together.
  const businessCurrency = metric.money ? (await readSettings(db)).currency : null;
  const currency = !metric.money
    ? sql`NULL`
    : src.currencyColumn
      ? sql`coalesce(${sql.raw(src.currencyColumn)}, ${businessCurrency})`
      : sql`${businessCurrency}`;
  // Where a source's rows are of two kinds, a report reads those its metric is about: no empty group for the others.
  if (src.counts) where.push(sql.raw(`${metric.agg === "count" ? src.counts : metric.expr} IS NOT NULL`));
  const value = metric.agg === "count" ? sql`COUNT(*)` : sql.raw(`${metric.agg.toUpperCase()}(${metric.expr})`);
  const sort = args.sort ?? (group.kind === "time" ? "label_asc" : "value_desc");
  const orderBy = sql.raw(
    sort === "label_asc" ? "report_dim ASC NULLS LAST" :
    sort === "label_desc" ? "report_dim DESC NULLS LAST" :
    sort === "value_asc" ? "report_value ASC NULLS LAST" : "report_value DESC NULLS LAST",
  );
  const limit = args.limit ?? (group.kind === "time" ? LIST_MAX.reportRows : TOP_GROUPS);

  // Aliases no source has as a column: SQLite resolves a GROUP BY name to a table column first.
  type Amount = { report_currency: string | null; report_value: number | null; report_count: number };
  type Row = Amount & { report_dim: string | number | null };
  const measured = sql`${currency} AS report_currency, ${value} AS report_value, COUNT(*) AS report_count`;
  const matching = sql`FROM ${sql.raw(src.table)} WHERE ${sql.join(where, sql` AND `)}`;
  // A group where no record has the metric (rentals with no deposit) has no average, lowest or highest: it is left out, never a zero.
  const measurable = ["avg", "min", "max"].includes(metric.agg) ? sql`HAVING report_value IS NOT NULL` : sql``;
  const grouped = sql`SELECT ${group.expr} AS report_dim, ${measured} ${matching} GROUP BY report_dim, report_currency ${measurable}`;
  const raw = db.all<Row>(sql`${grouped} ORDER BY ${orderBy}, report_currency LIMIT ${limit}`);
  // What the tiles say is over every record, however many groups the rows stop at.
  const totalRows = db.all<Amount>(sql`SELECT ${measured} ${matching} GROUP BY report_currency ${measurable} ORDER BY report_currency`);
  const groups = db.all<Amount & { report_groups: number }>(sql`
    SELECT report_currency, AVG(coalesce(report_value, 0)) AS report_value, COUNT(*) AS report_groups, SUM(report_count) AS report_count
    FROM (${grouped}) GROUP BY report_currency`);

  const labels = await resolveLabels(db, group, raw.map((r) => String(r.report_dim ?? "")));

  // Stored money is REAL, so aggregates are rounded after SQL in each row's currency: 0.10 + 0.20 is 0.30.
  const roundMetric = ({ report_value: exact, report_currency: code }: Amount) =>
    metric.agg === "count" ? roundTo(exact ?? 0, 0) : metric.money ? roundMoney(exact ?? 0, code) : roundTo(exact ?? 0, 3);
  const rows = raw.map((r) => {
    const key = r.report_dim == null ? "" : String(r.report_dim);
    return {
      key,
      label: key === "" ? "—" : labels.get(key) ?? key,
      value: roundMetric(r),
      count: r.report_count,
      currency: r.report_currency,
    };
  });
  const totals = totalRows.map((r) => {
    const perGroup = groups.find((g) => g.report_currency === r.report_currency);
    return { currency: r.report_currency, total: roundMetric(r), average: perGroup ? roundMetric(perGroup) : 0 };
  });
  return {
    rows,
    meta: {
      source: args.source,
      metricMoney: metric.money,
      groupKind: group.kind,
      filterLabels,
      totals,
      /** Every group and record of the report, more than `rows` when the limit cut it. */
      count: groups.reduce((sum, g) => sum + g.report_groups, 0),
      records: groups.reduce((sum, g) => sum + g.report_count, 0),
    },
  };
});

function savedReportResponse(row: SavedReport) {
  return {
    publicId: row.publicId,
    name: row.name,
    config: row.config,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

const listReports = defineHandler("reports.listReports", async ({ db }) => {
  const rows = await db
    .select()
    .from(savedReports)
    .where(and(isNull(savedReports.deletedAt)))
    .orderBy(desc(savedReports.updatedAt), desc(savedReports.createdAt));
  return rows.map(savedReportResponse);
});

const getReport = defineHandler("reports.getReport", async ({ db, args }) => {
  const id = safeNormalizePublicId(args.id);
  if (!id) return null;
  const row = await findByPublicId(db, savedReports, id);
  if (!row || row.deletedAt != null) return null;
  return savedReportResponse(row);
});

const saveReport = defineHandler("reports.saveReport", async ({ pool, session, args }) => {
  const name: string = args.name;
  const config = args.config;
  // A report is saved only when it can be run: every selection is one its source has.
  const src = resolveSource(config.source);
  resolveMetric(src, config.metric.field, config.metric.agg);
  resolveGroupBy(src, config.groupBy, session.timeZone);
  config.filters?.forEach(({ field }, index) => resolveFilter(src, field, `config.filters[${index}].field`));
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const now = Date.now();
      let publicId: string;
      const existing = args.id ? await findForUpsert(tx, savedReports, args.id, expectedVersion) : null;
      if (existing) {
        publicId = existing.publicId;
        await updateVersioned(tx, savedReports, existing, expectedVersion, { name, config });
      } else {
        publicId = args.id
          ? normalizePublicId(args.id)
          : allocatePublicId(tx, "savedReports");
        await tx.insert(savedReports).values({
          publicId,
          name,
          config,
          ...createStamp(now),
        });
      }
      const saved = (await findByPublicId(tx, savedReports, publicId))!;
      return {
        result: savedReportResponse(saved),
      };
    },
  );
});

const deleteReport = defineHandler("reports.deleteReport", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    // Saved reports are disposable configuration, outside History.
    await softDelete({ db: tx, session, args }, savedReports, { id: args.id, expectedVersion, entityType: null, kind: "saved_report" });
    return { result: { success: true } };
  }));

export const reportHandlers = {
  "reports.getReportSchema": getReportSchema,
  "reports.getFilterOptions": getFilterOptions,
  "reports.getReportData": getReportData,
  "reports.listReports": listReports,
  "reports.getReport": getReport,
  "reports.saveReport": saveReport,
  "reports.deleteReport": deleteReport,
} satisfies RpcTable<RpcHandler>;
