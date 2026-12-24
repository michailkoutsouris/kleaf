import { formatMoney, formatNumber } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { rpcMutation } from "@/lib/rpc-client";
import { api, type RpcResult } from "@/lib/rpc-api";
import { CURRENCY_TOTAL_SEPARATOR } from "@/shared/document-format";
import { REPORT_AGGREGATIONS } from "@/shared/vocabularies";

/** The server's report catalog: sources with their metrics, dimensions and filters, and the chart types. */
export type ReportCatalog = RpcResult<"reports.getReportSchema">;
export type ReportSourceDef = ReportCatalog["sources"][number];
export type ReportDimensionDef = ReportSourceDef["dimensions"][number];
export type ReportResult = RpcResult<"reports.getReportData">;
export type SavedReportRecord = RpcResult<"reports.listReports">[number];

/** The full report definition — stored verbatim as a saved report's config. */
export type ReportQuery = SavedReportRecord["config"];
export type ReportAgg = ReportQuery["metric"]["agg"];
export type ReportChartType = ReportQuery["chartType"];
export type ReportFilter = { field: string; value: string };


/**
 * The one view of a report config, translated, from the server's catalog: what
 * the builder shows, the save dialog summarises and an export heads its file
 * with. A count's measure is the count metric's own label.
 */
export function resolveReportLabels(
  catalog: ReportCatalog | undefined,
  config: Pick<ReportQuery, "source" | "metric" | "groupBy" | "filters" | "dateRange">,
  /** The report's own result, once read: it names what each filter picked. */
  result?: ReportResult,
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
    : `${t(REPORT_AGGREGATIONS.entries[config.metric.agg].label)} · ${t(metric?.label ?? config.metric.field)}`;
  const sourceLabel = t(source?.label ?? config.source);
  const groupLabel = t(dim?.label ?? config.groupBy);
  const meta = [
    { label: t("Data source"), value: sourceLabel },
    { label: t("Measure"), value: valueLabel },
    { label: t("Group by"), value: groupLabel },
  ];
  const active = (config.filters ?? []).filter((f) => f.field && f.value);
  if (active.length) {
    const worded = active.map(({ field, value }) => {
      const dimension = source?.filters.find((f) => f.field === field);
      const picked = result?.meta.filterLabels.find((f) => f.field === field)?.label ?? String(value ?? "");
      return labelValue(t(dimension?.label ?? field), dimensionValueLabel(dimension?.kind, picked));
    });
    meta.push({ label: t("Filters"), value: worded.join(", ") });
  }
  const range = config.dateRange;
  if (range?.from || range?.to) meta.push({ label: t("Date range"), value: `${range?.from || "…"} → ${range?.to || "…"}` });
  return { sourceLabel, valueLabel, groupLabel, money: !isCount && (metric?.money ?? false), isCount, meta };
}

/** What a dimension's value is called: a code's label in the window's language, or a name, date or currency as it is. */
export const dimensionValueLabel = (kind: ReportDimensionDef["kind"] | undefined, label: string) => (kind === "enum" ? t(label) : label);

/** A report's rows as the table, the charts and an export show them: each group worded, with its currency when the report has several. */
export function reportRows(result: ReportResult): ReportResult["rows"] {
  const mixed = result.meta.totals.length > 1;
  return result.rows.map((row) => {
    const group = dimensionValueLabel(result.meta.groupKind, row.label);
    return { ...row, label: mixed && row.currency ? `${group} · ${row.currency}` : group };
  });
}

/** A report value: an amount in its currency, or a plain number. */
export const formatReportValue = (value: number, currency: string | null, money: boolean) =>
  money ? formatMoney(value, currency) : formatNumber(value);

/**
 * A report's total and its average per group, each once per currency and
 * joined ("£100.00 · US$360.10"); with no rows, zero in `emptyCurrency`.
 */
export function reportSummary(result: ReportResult, money: boolean, emptyCurrency: string | null) {
  const totals = result.meta.totals.length ? result.meta.totals : [{ currency: emptyCurrency, total: 0, average: 0 }];
  const join = (value: (of: (typeof totals)[number]) => number) =>
    totals.map((of) => formatReportValue(value(of), money ? of.currency : null, money)).join(CURRENCY_TOTAL_SEPARATOR);
  return { total: join((of) => of.total), average: join((of) => of.average) };
}

export async function saveReport(input: {
  id?: string;
  /** The version an edit was made on (a new report has none). */
  expectedVersion?: number;
  name: string;
  config: ReportQuery;
}) {
  const saved = await rpcMutation(api.reports.saveReport, {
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
