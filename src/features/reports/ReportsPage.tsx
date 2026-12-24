import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";

import { useReducedMotion } from "motion/react";
import { REPORT_AGGREGATIONS, REPORT_CHART_TYPES } from "@/shared/vocabularies";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { ExportReportsDialog } from "./ExportReportsDialog";
import { SaveReportDialog } from "./SaveReportDialog";
import { ServicePageShell } from "@/components/ServicePageShell";
import { Button } from "@/components/ui/button";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { Card, CardContent } from "@/components/ui/card";
import {
  CHART_COLOR,
  CHART_BAR,
  CHART_HEIGHT,
  CHART_X_AXIS,
  CHART_Y_AXIS,
  ChartSkeleton,
  ChartContainer,
  compactTick,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Field, FieldLabel } from "@/components/ui/field";
import { MetricTile } from "@/components/ui/metric-tile";
import { CalculatorIcon, ChartBarIcon, ChartLineIcon, ChartLineUpIcon, ChartPieIcon, CoinsIcon, ExportIcon, FloppyDiskIcon, HashIcon, PlusIcon, ArrowClockwiseIcon, type PhosphorIcon, TableIcon, XIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, ErrorState, EmptyLine } from "@/components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Toggle } from "@/components/ui/toggle";
import { useSetPageActions } from "@/context/PageActionsContext";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { businessToday, formatNumber, hiddenAmount, useDiscreet, useDisplayMemo, weekStartsOn } from "@/lib/formats";
import { DATE_PERIODS } from "@/lib/date-periods";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  type ReportAgg,
  type ReportChartType,
  type ReportDimensionDef,
  type ReportFilter,
  type ReportQuery,
  type ReportResult,
  type ReportSourceDef,
  type SavedReportRecord,
  deleteReport,
  dimensionValueLabel,
  formatReportValue,
  reportRows,
  reportSummary,
  resolveReportLabels,
  saveReport,
} from "./reports-storage";
import { cn } from "@/lib/utils";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useSave } from "@/hooks/use-save";

const CHART_ICONS: Record<ReportChartType, PhosphorIcon> = {
  bar: ChartBarIcon,
  line: ChartLineIcon,
  area: ChartLineUpIcon,
  pie: ChartPieIcon,
  table: TableIcon,
};
// One accent: every series is the accent, and a pie's slices are steps of it
// from full strength down, largest first, so no second hue is needed.
const sliceOpacity = (index: number, count: number) =>
  count <= 1 ? 1 : 1 - (0.75 * index) / (count - 1);

// Counted from the business day, so "Today" is the business's today whatever the computer's zone.
const DATE_PRESETS = (["today", "week", "month", "lastMonth", "year"] as const).map((key) => ({ key, ...DATE_PERIODS[key] }));

interface BuilderState {
  source: string;
  metricField: string;
  agg: ReportAgg;
  groupBy: string;
  chartType: ReportChartType;
  filters: ReportFilter[];
  from: string;
  to: string;
}

function defaultsForSource(src: ReportSourceDef): Omit<BuilderState, "source" | "chartType" | "from" | "to"> {
  // Every source lists at least the count metric (reports.getReportSchema).
  const metric = src.metrics[0];
  const groupBy =
    src.dimensions.find((d) => d.field === "month")?.field ??
    src.dimensions[0]?.field ??
    "month";
  return { metricField: metric.field, agg: metric.aggs[0] ?? "count", groupBy, filters: [] };
}

/** A new report on `source`: a bar chart of its first metric, no dates. */
const startState = (source: ReportSourceDef): BuilderState => ({
  source: source.key,
  chartType: "bar",
  from: "",
  to: "",
  ...defaultsForSource(source),
});

function FilterRow({
  source,
  filter,
  dims,
  onChange,
  onRemove,
}: {
  source: string;
  filter: ReportFilter;
  dims: ReportDimensionDef[];
  onChange: (next: ReportFilter) => void;
  onRemove: () => void;
}) {
  const { data } = useRpcQuery(
    api.reports.getFilterOptions,
    { source, field: filter.field },
    { enabled: !!filter.field },
  );
  const options = data?.options ?? [];
  return (
    <div className="flex w-full items-center gap-2">
      <Select value={filter.field} onValueChange={(field) => onChange({ field, value: "" })}>
        <SelectTrigger className="w-1/2" aria-label={t("Filter by")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {dims.map((d) => (
            <SelectItem key={d.field} value={d.field}>
              {t(d.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filter.value} onValueChange={(value) => onChange({ ...filter, value })}>
        <SelectTrigger className="flex-1" aria-label={t("Value")}>
          <SelectValue placeholder={t("All")} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {dimensionValueLabel(dims.find((d) => d.field === filter.field)?.kind, o.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <IconActionButton tone="danger" className="shrink-0" onClick={onRemove} aria-label={t("Remove filter")}>
        <XIcon />
      </IconActionButton>
    </div>
  );
}

function ReportChart({
  chartType,
  result,
  valueLabel,
  groupLabel,
  fmt,
  money,
}: {
  chartType: ReportChartType;
  result: ReportResult;
  valueLabel: string;
  groupLabel: string;
  fmt: (v: number, currency: string | null) => string;
  /** The metric is an amount: its axis and tooltip take a currency and hide in discreet mode. */
  money: boolean;
}) {
  // Charts draw at once for a person who asked for less motion.
  const animate = !useReducedMotion();
  const discreet = useDiscreet();
  const rows = reportRows(result);
  const data = rows.map((r) => ({ label: r.label, value: r.value, count: r.count, currency: r.currency }));
  // Each point in its own currency, as the table shows it; discreet mode hides amounts (formatMoney).
  const tooltipValue = (value: number | string, item: { payload?: unknown }) =>
    fmt(Number(value), (item.payload as { currency?: string | null } | undefined)?.currency ?? null);
  // The axis names a currency only when every row has the same one.
  const currencies = new Set(result.rows.map((r) => r.currency));
  const axisCurrency = money && currencies.size === 1 ? [...currencies][0] : null;
  const tick = (value: number) => (money && !axisCurrency && discreet ? hiddenAmount() : compactTick(value, axisCurrency));
  const config: ChartConfig = { value: { label: valueLabel, color: CHART_COLOR.accent } };

  if (chartType === "table") {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{groupLabel}</TableHead>
            <TableHead align="right">{valueLabel}</TableHead>
            <TableHead align="right">{t("Records")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.key}:${r.currency ?? ""}`}>
              <TableCell className="font-medium">{r.label}</TableCell>
              <TableCell numeric>{fmt(r.value, r.currency)}</TableCell>
              <TableCell numeric className="text-muted-foreground">{formatNumber(r.count)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  if (chartType === "pie") {
    const slices = [...data].sort((a, b) => b.value - a.value);
    return (
      <ChartContainer config={config} className={cn("aspect-auto w-full", CHART_HEIGHT.large)}>
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent valueFormatter={tooltipValue} />} />
          <Pie
            data={slices}
            dataKey="value"
            nameKey="label"
            outerRadius={130}
            paddingAngle={1}
            stroke={CHART_COLOR.gap}
            label={(e) => e.label}
            isAnimationActive={animate}
          >
            {slices.map((_, i) => (
              <Cell key={i} fill={CHART_COLOR.accent} fillOpacity={sliceOpacity(i, slices.length)} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
    );
  }

  const axes = (
    <>
      <CartesianGrid vertical={false} stroke={CHART_COLOR.grid} />
      <XAxis dataKey="label" {...CHART_X_AXIS} />
      <YAxis {...CHART_Y_AXIS} tickFormatter={tick} />
      <ChartTooltip content={<ChartTooltipContent valueFormatter={tooltipValue} />} />
    </>
  );

  return (
    <ChartContainer config={config} className={cn("aspect-auto w-full", CHART_HEIGHT.large)}>
      {chartType === "line" ? (
        <LineChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          {axes}
          <Line dataKey="value" stroke="var(--color-value)" strokeWidth={2} dot={false} isAnimationActive={animate} />
        </LineChart>
      ) : chartType === "area" ? (
        <AreaChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          {axes}
          <Area
            dataKey="value"
            stroke="var(--color-value)"
            strokeWidth={2}
            fill="var(--color-value)"
            fillOpacity={0.12}
            isAnimationActive={animate}
          />
        </AreaChart>
      ) : (
        <BarChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          {axes}
          <Bar dataKey="value" fill="var(--color-value)" {...CHART_BAR} isAnimationActive={animate} />
        </BarChart>
      )}
    </ChartContainer>
  );
}

export default function ReportsPage() {
  const { currencyCode } = useBusinessCurrency();
  const { timeZone } = useBusiness();

  const catalogRead = useRpcQuery(api.reports.getReportSchema, {});
  const { data: catalog } = catalogRead;
  const { data: savedData, refetch: refetchSaved } = useRpcQuery(
    api.reports.listReports,
    {},
  );
  const saved = useMemo(() => savedData ?? [], [savedData]);

  const [state, setState] = useState<BuilderState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<number>();
  const [reportName, setReportName] = useState("");
  const { saving, save, conflictDialog } = useSave();
  const [saveOpen, setSaveOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    if (state || !catalog?.sources.length) return;
    setState(startState(catalog.sources[0]));
  }, [catalog, state]);

  const source = useMemo(
    () => catalog?.sources.find((s) => s.key === state?.source) ?? null,
    [catalog, state?.source],
  );
  // The catalog lists the count metric on every source, so every metric is found here.
  const metricDef = useMemo(
    () => source?.metrics.find((m) => m.field === state?.metricField) ?? null,
    [source, state?.metricField],
  );

  const query = useMemo<ReportQuery | null>(() => {
    if (!state || !source) return null;
    return {
      source: state.source,
      metric: { field: state.metricField, agg: state.agg },
      groupBy: state.groupBy,
      filters: state.filters.filter((f) => f.field && f.value),
      dateRange: { from: state.from || undefined, to: state.to || undefined },
      chartType: state.chartType,
    };
  }, [state, source]);

  const {
    data: result,
    isFetching,
    error: resultError,
    refetch: reloadResult,
  } = useRpcQuery(
    api.reports.getReportData,
    query ?? undefined,
    { enabled: !!query },
  );

  // The one view of the selection (labels, money-ness, summary lines), as an export heads its file.
  const labels = useDisplayMemo(
    () => (query ? resolveReportLabels(catalog, query, result) : null),
    [catalog, query, result],
  );
  const isMoney = labels?.money ?? false;
  const fmt = useCallback((v: number, currency: string | null) => formatReportValue(v, currency, isMoney), [isMoney]);
  const valueLabel = labels?.valueLabel ?? t("Value");
  const groupLabel = labels?.groupLabel ?? t("Group");

  const summary = useMemo(() => {
    if (!result) return null;
    return {
      ...reportSummary(result, isMoney, currencyCode),
      groups: result.meta.count,
      records: result.meta.records,
    };
  }, [result, isMoney, currencyCode]);

  const configSummary = useDisplayMemo(() => {
    if (!labels || !state) return [] as Array<{ label: string; value: string }>;
    const [sourceLine, measureLine, groupLine, ...rest] = labels.meta;
    return [sourceLine, measureLine, groupLine, { label: t("Chart type"), value: t(REPORT_CHART_TYPES.entries[state.chartType].label) }, ...rest];
  }, [labels, state]);

  const patch = (next: Partial<BuilderState>) =>
    setState((prev) => (prev ? { ...prev, ...next } : prev));

  const onSourceChange = (key: string) => {
    const src = catalog?.sources.find((s) => s.key === key);
    if (!src) return;
    setState((prev) => (prev ? { ...prev, source: key, ...defaultsForSource(src) } : prev));
  };
  const onMetricChange = (field: string) => {
    const m = source?.metrics.find((x) => x.field === field);
    const aggs = m?.aggs ?? ["sum"];
    patch({ metricField: field, agg: aggs.includes(state?.agg ?? "sum") ? state!.agg : aggs[0] });
  };

  const resetBuilder = () => {
    if (!catalog?.sources.length) return;
    setState(startState(catalog.sources[0]));
    setEditingId(null);
    setEditingVersion(undefined);
    setReportName("");
  };

  const loadSaved = (r: SavedReportRecord) => {
    const c = r.config;
    setState({
      source: c.source,
      metricField: c.metric.field,
      agg: c.metric.agg,
      groupBy: c.groupBy,
      chartType: c.chartType ?? "bar",
      // The builder edits text values; a stored filter is one it saved.
      filters: (c.filters ?? []).map((f) => ({ field: f.field, value: String(f.value ?? "") })),
      from: c.dateRange?.from ?? "",
      to: c.dateRange?.to ?? "",
    });
    setEditingId(r.publicId);
    setEditingVersion(r.version);
    setReportName(r.name);
  };

  const onSaveConfirm = async (name: string) => {
    if (!query || !name) return;
    await save(
      (atVersion) => saveReport({ id: editingId ?? undefined, expectedVersion: atVersion ?? editingVersion, name, config: query }),
      {
        title: t("Report saved"),
        description: t("Your report is available in the saved list."),
        actions: [toastLinks.reports()],
        errorTitle: t("Couldn't save the report"),
        onSaved: (savedRec) => {
          setEditingId(savedRec.publicId);
          setEditingVersion(savedRec.version);
          setReportName(name);
          setSaveOpen(false);
        },
        onReload: () => {
          setSaveOpen(false);
          if (!editingId) return;
          void refetchSaved().then(({ data }) => {
            const latest = data?.find((item) => item.publicId === editingId);
            if (latest) loadSaved(latest);
            else resetBuilder();
          });
        },
      },
    );
  };

  const reportDelete = useRowDelete<SavedReportRecord>(
    saved,
    async (report) => {
      await deleteReport(report.publicId);
      if (editingId === report.publicId) resetBuilder();
    },
    {
      name: (report) => report.name,
      onDeleted: () => toast({ title: t("Report deleted"), description: t("The saved report was removed.") }),
    },
  );

  const aggOptions = metricDef?.aggs ?? ["sum"];
  const hasRows = (result?.rows.length ?? 0) > 0;
  // The first answer for a selection is on its way: the figures and the chart hold their place.
  const resultLoading = !result && isFetching;
  const activePreset = DATE_PRESETS.find((p) => { const r = p.range(businessToday(timeZone), weekStartsOn()); return r.from === state?.from && r.to === state?.to; })?.key;

  // The page's actions, in the page head: exporting, then the one primary (saving what is shown).
  useSetPageActions(
    <>
      <Button type="button" variant="ghost" onClick={() => setExportOpen(true)}>
        <ExportIcon />
        {t("Export")}
      </Button>
      <Button type="button" onClick={() => setSaveOpen(true)} disabled={!query}>
        <FloppyDiskIcon />
        {editingId ? t("Update report") : t("Save report")}
      </Button>
    </>,
  );

  // The page reads in the order a report is made: pick up a saved one or
  // choose what to measure (the first source's defaults already draw a chart),
  // narrow it, then read the result.
  return (
    <ServicePageShell
      module="reports"
      reads={[catalogRead]}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-[var(--radius-lg)]">
          <h2 className="text-control font-medium">{t("Saved reports")}</h2>
          {saved.length === 0 ? (
            <EmptyLine>{t("No saved reports yet")}</EmptyLine>
          ) : (
            <ul className="flex flex-wrap items-center gap-2">
              {saved.map((r) => (
                <li key={r.publicId} className="flex items-center">
                  <Toggle variant="outline" size="sm" className="max-w-[16rem]" pressed={editingId === r.publicId} onClick={() => loadSaved(r)}>
                    <span className="truncate">{r.name}</span>
                  </Toggle>
                  <IconActionButton tone="danger" onClick={() => reportDelete.ask(r)} aria-label={t(RECORD_WORDING.report.delete)}>
                    <XIcon />
                  </IconActionButton>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="kleaf-report-grid">
              <Field>
                <FieldLabel>{t("Data source")}</FieldLabel>
                <Select value={state?.source ?? ""} onValueChange={onSourceChange}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {catalog?.sources.map((s) => <SelectItem key={s.key} value={s.key}>{t(s.label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>{t("Measure")}</FieldLabel>
                <Select value={state?.metricField ?? ""} onValueChange={onMetricChange}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {source?.metrics.map((m) => <SelectItem key={m.field} value={m.field}>{t(m.label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>{t("Aggregation")}</FieldLabel>
                <Select value={state?.agg ?? "sum"} onValueChange={(v) => patch({ agg: v as ReportAgg })} disabled={aggOptions.length <= 1}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {aggOptions.map((a) => <SelectItem key={a} value={a}>{t(REPORT_AGGREGATIONS.entries[a].label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>{t("Group by")}</FieldLabel>
                <Select value={state?.groupBy ?? ""} onValueChange={(v) => patch({ groupBy: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {source?.dimensions.map((d) => <SelectItem key={d.field} value={d.field}>{t(d.label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            {/* The period: a range, or one of the usual ones in a click. */}
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
              <DateRangePicker
                label={t("Date range")}
                className="w-64"
                value={{ from: state?.from || undefined, to: state?.to || undefined }}
                onChange={(v) => patch({ from: v.from ?? "", to: v.to ?? "" })}
              />
              <div role="group" aria-label={t("Date range")} className="flex flex-wrap items-center gap-1">
                {DATE_PRESETS.map((p) => (
                  <Toggle
                    key={p.key}
                    size="sm"
                    pressed={activePreset === p.key}
                    onClick={() => { const r = p.range(businessToday(timeZone), weekStartsOn()); patch({ from: r.from, to: r.to }); }}
                  >
                    {t(p.label)}
                  </Toggle>
                ))}
              </div>
              <div className="ml-auto flex items-center gap-1">
                {source && source.filters.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => patch({ filters: [...(state?.filters ?? []), { field: source.filters[0].field, value: "" }] })}
                  >
                    <PlusIcon />
                    {t("Add filter")}
                  </Button>
                ) : null}
                <Button type="button" variant="ghost" size="sm" onClick={resetBuilder}>
                  <ArrowClockwiseIcon />
                  {t("Reset")}
                </Button>
              </div>
            </div>

            {source && state && state.filters.length > 0 ? (
              <div className="space-y-2 border-t border-border pt-4">
                {state.filters.map((f, i) => (
                  <FilterRow
                    key={i}
                    source={state.source}
                    filter={f}
                    dims={source.filters}
                    onChange={(next) => patch({ filters: state.filters.map((x, xi) => (xi === i ? next : x)) })}
                    onRemove={() => patch({ filters: state.filters.filter((_, xi) => xi !== i) })}
                  />
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <section className="space-y-3">
          <SectionHeader
            className="pt-1"
            title={reportName.trim() || (source ? t(source.label) : t("Report"))}
            description={source ? `${valueLabel} · ${groupLabel}` : undefined}
          />
          <div className="kleaf-metric-grid">
            <MetricTile title={t("Total")} value={summary?.total ?? "—"} loading={resultLoading} icon={CoinsIcon} />
            <MetricTile title={t("Average")} value={summary?.average ?? "—"} loading={resultLoading} icon={CalculatorIcon} />
            <MetricTile variant="status" title={t("Groups")} value={summary ? formatNumber(summary.groups) : "—"} loading={resultLoading} icon={ChartBarIcon} />
            <MetricTile variant="status" title={t("Records")} value={summary ? formatNumber(summary.records) : "—"} loading={resultLoading} icon={HashIcon} />
          </div>
          <Card>
            <CardContent className="space-y-4 p-4">
              <SegmentedControl
                ariaLabel={t("Chart type")}
                value={state?.chartType ?? "bar"}
                onValueChange={(chartType) => patch({ chartType })}
                items={(catalog?.chartTypes ?? []).map((c) => {
                  const Icon = CHART_ICONS[c];
                  return { value: c, label: t(REPORT_CHART_TYPES.entries[c].label), content: <><Icon aria-hidden="true" /><span>{t(REPORT_CHART_TYPES.entries[c].label)}</span></> };
                })}
              />
              <div className={cn("transition-opacity duration-fast", isFetching && result && "opacity-60")}>
                {resultLoading ? (
                  <ChartSkeleton size="large" />
                ) : resultError && !result ? (
                  <ErrorState onRetry={() => void reloadResult()} />
                ) : hasRows && result ? (
                  <>
                    <ReportChart chartType={state?.chartType ?? "bar"} result={result} valueLabel={valueLabel} groupLabel={groupLabel} fmt={fmt} money={isMoney} />
                    {result.rows.length < result.meta.count ? (
                      <p className="mt-3 text-sm text-muted-foreground">
                        {t("Showing {{shown}} of {{total}}", { shown: formatNumber(result.rows.length), total: formatNumber(result.meta.count) })}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <EmptyState
                    icon={<StaticModuleIcon module="reports" />}
                    title={t("No data for this report")}
                    description={t("Adjust the filters or date range and try again.")}
                  />
                )}
              </div>
            </CardContent>
          </Card>
        </section>
      </div>

      <SaveReportDialog
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        defaultName={reportName}
        isEditing={!!editingId}
        saving={saving}
        summary={configSummary}
        onSave={onSaveConfirm}
      />
      <DeleteConfirmDialog
        {...reportDelete.dialogProps}
        entityId={undefined}
        title={t(RECORD_WORDING.report.delete)}
        description={t("The saved report is removed. The records it reads are not touched.")}
      />
      <ExportReportsDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        saved={saved}
        catalog={catalog}
        currencyCode={currencyCode}
      />
      {conflictDialog}
    </ServicePageShell>
  );
}
