// Client data layer for the report builder. Reads (catalog, aggregation,
// filter options, saved list) go through useRpcQuery in the page; writes (save/
// delete a saved report) are the awaited RPC mutations below, following the
// server-authoritative pattern (fresh clientMutationId per submit + invalidate).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export type ReportAgg = "sum" | "avg" | "min" | "max" | "count";
export type ReportChartType = "bar" | "line" | "area" | "pie" | "table";
export type ReportDimensionKind = "text" | "time" | "fk-supplier" | "fk-customer";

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
}
export interface ReportResult {
  rows: ReportRow[];
  meta: {
    source: string;
    metricMoney: boolean;
    groupKind: ReportDimensionKind;
    total: number;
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
  createdByUserId: string | null;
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

/** Resolve a report config to its raw (English) labels + money-ness, from the
 *  catalog. Components apply t() to the returned pieces. */
export function resolveReportLabels(
  catalog: ReportCatalog | undefined,
  config: ReportQuery,
): {
  sourceLabel: string;
  metricLabel: string;
  aggKey: ReportAgg;
  groupLabel: string;
  money: boolean;
  isCount: boolean;
} {
  const source = catalog?.sources.find((s) => s.key === config.source);
  const metric = source?.metrics.find((m) => m.field === config.metric.field);
  const dim = source?.dimensions.find((d) => d.field === config.groupBy);
  return {
    sourceLabel: source?.label ?? config.source,
    metricLabel: metric?.label ?? config.metric.field,
    aggKey: config.metric.agg,
    groupLabel: dim?.label ?? config.groupBy,
    money: metric?.money ?? false,
    isCount: config.metric.field === "__count" || config.metric.agg === "count",
  };
}

/** Query name(s) whose cache a saved-report write invalidates. */
const SAVED_REPORT_QUERIES = [rpcApi.reports.listReports];

export async function saveReport(input: {
  id?: string;
  name: string;
  config: ReportQuery;
}): Promise<SavedReportRecord> {
  const saved = await rpcMutation<SavedReportRecord>(rpcApi.reports.saveReport, {
    id: input.id,
    name: input.name,
    config: input.config,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SAVED_REPORT_QUERIES);
  return saved;
}

export async function deleteReport(publicId: string): Promise<void> {
  await rpcMutation(rpcApi.reports.deleteReport, {
    id: publicId,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SAVED_REPORT_QUERIES);
}
