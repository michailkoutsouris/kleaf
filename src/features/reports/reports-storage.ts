// Client data layer for the report builder. Reads (catalog, aggregation,
// filter options, saved list) go through useRpcQuery in the page; writes (save/
// delete a saved report) are the awaited RPC mutations below, with a fresh
// clientMutationId per submit; the one refresh rule (query-client.ts) refreshes the reads.
import { formatMoney, formatNumber } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";

export type ReportAgg = "sum" | "avg" | "min" | "max" | "count";
export type ReportChartType = "bar" | "line" | "area" | "pie" | "table";
export type ReportDimensionKind = "text" | "time" | "fk-supplier" | "fk-customer" | "fk-personnel";

export interface ReportMetricDef {
  field: string;
  label: string;
  aggs: ReportAgg[];
  money: boolean;
}
export interface ReportDimensionDef {
  field: string;
  label: string;
  kind: ReportDimensionKind;
}
export interface ReportSourceDef {
  key: string;
  label: string;
  metrics: ReportMetricDef[];
  dimensions: ReportDimensionDef[];
  filters: ReportDimensionDef[];
  hasDate: boolean;
}
export interface ReportCatalog {
  sources: ReportSourceDef[];
  chartTypes: ReportChartType[];
  /** The field of the count metric every source lists (COUNT(*)): the server's sentinel. */
  countMetric: string;
}

export interface ReportFilter {
  field: string;
  value: string;
}
export interface ReportDateRange {
  from?: string;
  to?: string;
}
/** The full report definition — stored verbatim as a saved report's config. */
export interface ReportQuery {
  source: string;
  metric: { field: string; agg: ReportAgg };
  groupBy: string;
  filters: ReportFilter[];
  dateRange: ReportDateRange;
  chartType: ReportChartType;
  sort?: string;
}

export interface ReportRow {
  key: string;
  label: string;
  value: number;
  count: number;
  /** The amount's currency for a money metric (one row per group and currency), else null. */
  currency: string | null;
}
export interface ReportResult {
  rows: ReportRow[];
  meta: {
    source: string;
    metricMoney: boolean;
    groupKind: ReportDimensionKind;
    /** One total per currency: amounts in different currencies are never added together. */
    totals: Array<{ currency: string | null; total: number }>;
    count: number;
  };
}
export interface FilterOption {
  value: string;
  label: string;
}
export interface SavedReportRecord {
  publicId: string;
  name: string;
  config: ReportQuery;
  createdAt: number;
  updatedAt: number | null;
  version: number;
}

// Label maps (English keys — pass through t() in components).
export const AGG_LABELS: Record<ReportAgg, string> = {
  sum: "Sum",
  avg: "Average",
  min: "Minimum",
  max: "Maximum",
  count: "Count",
};
export const CHART_LABELS: Record<ReportChartType, string> = {
  bar: "Bar",
  line: "Line",
  area: "Area",
  pie: "Pie",
  table: "Table",
};

/**
 * The one view of a report config, translated, from the server's catalog: what
 * the builder shows, the save dialog summarises and an export heads its file
 * with. A count's measure is the count metric's own label.
 */
export function resolveReportLabels(
  catalog: ReportCatalog | undefined,
  config: Pick<ReportQuery, "source" | "metric" | "groupBy" | "filters" | "dateRange">,
): {
  sourceLabel: string;
  valueLabel: string;
  groupLabel: string;
  money: boolean;
  isCount: boolean;
  /** Data source, measure, group, filters and date range, as label and value lines. */
  meta: Array<{ label: string; value: string }>;
} {
  const source = catalog?.sources.find((s) => s.key === config.source);
  const metric = source?.metrics.find((m) => m.field === config.metric.field);
  const dim = source?.dimensions.find((d) => d.field === config.groupBy);
  const isCount = config.metric.agg === "count" || config.metric.field === catalog?.countMetric;
  const countLabel = source?.metrics.find((m) => m.field === catalog?.countMetric)?.label;
  const valueLabel = isCount
    ? t(countLabel ?? config.metric.field)
    : `${t(AGG_LABELS[config.metric.agg])} · ${t(metric?.label ?? config.metric.field)}`;
  const sourceLabel = t(source?.label ?? config.source);
  const groupLabel = t(dim?.label ?? config.groupBy);
  const meta = [
    { label: t("Data source"), value: sourceLabel },
    { label: t("Measure"), value: valueLabel },
    { label: t("Group by"), value: groupLabel },
  ];
  const active = (config.filters ?? []).filter((f) => f.field && f.value);
  if (active.length) {
    const fieldLabel = (field: string) => t(source?.filters.find((f) => f.field === field)?.label ?? field);
    meta.push({ label: t("Filters"), value: active.map((f) => labelValue(fieldLabel(f.field), f.value)).join(", ") });
  }
  const range = config.dateRange;
  if (range?.from || range?.to) meta.push({ label: t("Date range"), value: `${range?.from || "…"} → ${range?.to || "…"}` });
  return { sourceLabel, valueLabel, groupLabel, money: !isCount && (metric?.money ?? false), isCount, meta };
}

/** A report value: an amount in its currency, or a plain number. */
export const formatReportValue = (value: number, currency: string | null, money: boolean) =>
  money ? formatMoney(value, currency) : formatNumber(value);

/**
 * A report's total and its average per group, each once per currency and
 * joined ("£100.00 · US$360.10"); with no rows, zero in `emptyCurrency`.
 */
export function reportSummary(result: ReportResult, money: boolean, emptyCurrency: string | null) {
  const totals = result.meta.totals.length ? result.meta.totals : [{ currency: emptyCurrency, total: 0 }];
  const join = (value: (t: { currency: string | null; total: number }) => number) =>
    totals.map((t) => formatReportValue(value(t), money ? t.currency : null, money)).join(" · ");
  const groups = (currency: string | null) => result.rows.filter((r) => r.currency === currency).length;
  return {
    total: join((t) => t.total),
    average: join((t) => {
      const average = groups(t.currency) ? t.total / groups(t.currency) : 0;
      return money ? average : Math.round(average);
    }),
  };
}


export async function saveReport(input: {
  id?: string;
  /** The version an edit was made on (a new report has none). */
  expectedVersion?: number;
  name: string;
  config: ReportQuery;
}): Promise<SavedReportRecord> {
  const saved = await rpcMutation<SavedReportRecord>(api.reports.saveReport, {
    id: input.id,
    expectedVersion: input.expectedVersion,
    name: input.name,
    config: input.config,
  });
  return saved;
}

export async function deleteReport(publicId: string): Promise<void> {
  await rpcMutation(api.reports.deleteReport, {
    id: publicId,
  });
}
