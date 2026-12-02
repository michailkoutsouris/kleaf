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

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { ExportReportsDialog } from "@/components/reports/ExportReportsDialog";
import { SaveReportDialog } from "@/components/reports/SaveReportDialog";
import { ServicePageInitialSkeleton, ServicePageShell } from "@/components/services/ServicePageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { DateRangePicker, type DateRangeValue } from "@/components/ui/date-range-picker";
import { Field, FieldLabel } from "@/components/ui/field";
import { MetricTile } from "@/components/ui/metric-tile";
import {
  Calculator,
  ChartBar,
  ChartLine,
  ChartLineUp,
  ChartPie,
  Coins,
  Export,
  FloppyDisk,
  Hash,
  Plus,
  RefreshCw,
  type LucideIcon,
  TableChart,
  X,
} from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  AGG_LABELS,
  CHART_LABELS,
  type FilterOption,
  type ReportAgg,
  type ReportCatalog,
  type ReportChartType,
  type ReportDimensionDef,
  type ReportFilter,
  type ReportQuery,
  type ReportResult,
  type ReportSourceDef,
  type SavedReportRecord,
  deleteReport,
  formatReportValue,
  reportSummary,
  saveReport,
} from "@/lib/reports-storage";
import { cn } from "@/lib/utils";

const CHART_TYPES: ReportChartType[] = ["bar", "line", "area", "pie", "table"];
const CHART_ICONS: Record<ReportChartType, LucideIcon> = {
  bar: ChartBar,
  line: ChartLine,
  area: ChartLineUp,
  pie: ChartPie,
  table: TableChart,
};
// One accent: every series is the accent, and a pie's slices are steps of it
// from full strength down, largest first, so no second hue is needed.
const ACCENT = "hsl(var(--primary))";
const sliceOpacity = (index: number, count: number) =>
  count <= 1 ? 1 : 1 - (0.75 * index) / (count - 1);

// ── date-range presets ───────────────────────────────────────────────────────
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const DATE_PRESETS: Array<{ key: string; label: string; range: () => DateRangeValue }> = [
  { key: "today", label: "Today", range: () => { const n = new Date(); return { from: iso(n), to: iso(n) }; } },
  {
    key: "week",
    label: "This week",
    range: () => {
      const n = new Date();
      const dow = (n.getDay() + 6) % 7; // Monday = 0
      const mon = new Date(n.getFullYear(), n.getMonth(), n.getDate() - dow);
      const sun = new Date(n.getFullYear(), n.getMonth(), n.getDate() - dow + 6);
      return { from: iso(mon), to: iso(sun) };
    },
  },
  { key: "month", label: "This month", range: () => { const n = new Date(); return { from: iso(new Date(n.getFullYear(), n.getMonth(), 1)), to: iso(new Date(n.getFullYear(), n.getMonth() + 1, 0)) }; } },
  { key: "lastMonth", label: "Last month", range: () => { const n = new Date(); return { from: iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), to: iso(new Date(n.getFullYear(), n.getMonth(), 0)) }; } },
  { key: "year", label: "This year", range: () => { const n = new Date(); return { from: iso(new Date(n.getFullYear(), 0, 1)), to: iso(new Date(n.getFullYear(), 11, 31)) }; } },
];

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
  const metric = src.metrics[0] ?? { field: "__count", aggs: ["count"] as ReportAgg[] };
  const groupBy =
    src.dimensions.find((d) => d.field === "month")?.field ??
    src.dimensions[0]?.field ??
    "month";
  return { metricField: metric.field, agg: metric.aggs[0] ?? "count", groupBy, filters: [] };
}

// ── filter row (each fetches its own option list; full width) ────────────────
function FilterRow({
  source,
  filter,
  dims,
  enabled,
  onChange,
  onRemove,
}: {
  source: string;
  filter: ReportFilter;
  dims: ReportDimensionDef[];
  enabled: boolean;
  onChange: (next: ReportFilter) => void;
  onRemove: () => void;
}) {
  const { data } = useRpcQuery<{ options: FilterOption[] }>(
    api.reports.getFilterOptions,
    { source, field: filter.field },
    { enabled: enabled && !!filter.field },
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
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" onClick={onRemove} aria-label={t("Remove filter")}>
        <X />
      </Button>
    </div>
  );
}

// ── chart ────────────────────────────────────────────────────────────────────
function ReportChart({
  chartType,
  result,
  valueLabel,
  groupLabel,
  fmt,
}: {
  chartType: ReportChartType;
  result: ReportResult;
  valueLabel: string;
  groupLabel: string;
  fmt: (v: number, currency: string | null) => string;
}) {
  // Charts draw at once for a person who asked for less motion.
  const animate = !useReducedMotion();
  const data = result.rows.map((r) => ({ label: r.label, value: r.value, count: r.count }));
  const config: ChartConfig = { value: { label: valueLabel, color: ACCENT } };
  const compact = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));

  if (chartType === "table") {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{groupLabel}</TableHead>
            <TableHead className="text-right">{valueLabel}</TableHead>
            <TableHead className="text-right">{t("Records")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.rows.map((r) => (
            <TableRow key={`${r.key}:${r.currency ?? ""}`}>
              <TableCell className="font-medium">{r.label}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{fmt(r.value, r.currency)}</TableCell>
              <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{r.count}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  if (chartType === "pie") {
    const slices = [...data].sort((a, b) => b.value - a.value);
    return (
      <ChartContainer config={config} className="aspect-auto h-[360px] w-full">
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent />} />
          <Pie
            data={slices}
            dataKey="value"
            nameKey="label"
            outerRadius={130}
            paddingAngle={1}
            stroke="hsl(var(--card))"
            label={(e) => e.label}
            isAnimationActive={animate}
          >
            {slices.map((_, i) => (
              <Cell key={i} fill={ACCENT} fillOpacity={sliceOpacity(i, slices.length)} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
    );
  }

  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
      <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={compact} />
      <ChartTooltip content={<ChartTooltipContent />} />
    </>
  );

  return (
    <ChartContainer config={config} className="aspect-auto h-[360px] w-full">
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
          <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={72} isAnimationActive={animate} />
        </BarChart>
      )}
    </ChartContainer>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────
export default function ReportBuilderService() {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();

  const {
    data: catalog,
    isPending: catalogLoading,
    error: catalogError,
    refetch: reloadCatalog,
  } = useRpcQuery<ReportCatalog>(
    api.reports.getReportSchema,
    {},
  );
  const { data: savedData } = useRpcQuery<SavedReportRecord[]>(
    api.reports.listReports,
    {},
  );
  const saved = useMemo(() => savedData ?? [], [savedData]);

  const [state, setState] = useState<BuilderState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reportName, setReportName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleting, setDeleting] = useState<SavedReportRecord | null>(null);

  useEffect(() => {
    if (state || !catalog?.sources.length) return;
    const first = catalog.sources[0];
    setState({ source: first.key, chartType: "bar", from: "", to: "", ...defaultsForSource(first) });
  }, [catalog, state]);

  const source = useMemo(
    () => catalog?.sources.find((s) => s.key === state?.source) ?? null,
    [catalog, state?.source],
  );
  const metricDef = useMemo(
    () =>
      source?.metrics.find((m) => m.field === state?.metricField) ??
      (state?.metricField === "__count"
        ? { field: "__count", label: "Number of records", aggs: ["count"] as ReportAgg[], money: false }
        : null),
    [source, state?.metricField],
  );
  const groupDim = useMemo(
    () => source?.dimensions.find((d) => d.field === state?.groupBy) ?? null,
    [source, state?.groupBy],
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
  } = useRpcQuery<ReportResult>(
    api.reports.getReportData,
    (query ?? {}) as unknown as Record<string, unknown>,
    { enabled: !!query },
  );

  const isMoney = metricDef?.money ?? false;
  const fmt = useCallback((v: number, currency: string | null) => formatReportValue(v, currency, isMoney), [isMoney]);
  const valueLabel = useMemo(() => {
    if (!metricDef) return t("Value");
    if (metricDef.field === "__count") return t("Number of records");
    return `${t(AGG_LABELS[state?.agg ?? "sum"])} · ${t(metricDef.label)}`;
  }, [metricDef, state?.agg]);
  const groupLabel = groupDim ? t(groupDim.label) : t("Group");

  const summary = useMemo(() => {
    if (!result) return null;
    return {
      ...reportSummary(result, isMoney, currencyCode),
      groups: result.meta.count,
      records: result.rows.reduce((s, r) => s + r.count, 0),
    };
  }, [result, isMoney, currencyCode]);

  // Config summary lines (save dialog + shared shape).
  const configSummary = useMemo(() => {
    if (!source || !state) return [] as Array<{ label: string; value: string }>;
    const lines = [
      { label: t("Data source"), value: t(source.label) },
      { label: t("Measure"), value: valueLabel },
      { label: t("Group by"), value: groupLabel },
      { label: t("Chart type"), value: t(CHART_LABELS[state.chartType]) },
    ];
    const active = state.filters.filter((f) => f.field && f.value);
    if (active.length) lines.push({ label: t("Filters"), value: active.map((f) => `${f.field}=${f.value}`).join(", ") });
    if (state.from || state.to) lines.push({ label: t("Date range"), value: `${state.from || "…"} → ${state.to || "…"}` });
    return lines;
  }, [source, state, valueLabel, groupLabel]);

  const patch = (next: Partial<BuilderState>) =>
    setState((prev) => (prev ? { ...prev, ...next } : prev));

  const onSourceChange = (key: string) => {
    const src = catalog?.sources.find((s) => s.key === key);
    if (!src) return;
    setState((prev) => (prev ? { ...prev, source: key, ...defaultsForSource(src) } : prev));
  };
  const onMetricChange = (field: string) => {
    const m =
      source?.metrics.find((x) => x.field === field) ??
      (field === "__count" ? { aggs: ["count"] as ReportAgg[] } : null);
    const aggs = m?.aggs ?? ["sum"];
    patch({ metricField: field, agg: aggs.includes(state?.agg ?? "sum") ? state!.agg : aggs[0] });
  };

  const resetBuilder = () => {
    if (!catalog?.sources.length) return;
    const first = catalog.sources[0];
    setState({ source: first.key, chartType: "bar", from: "", to: "", ...defaultsForSource(first) });
    setEditingId(null);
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
      filters: c.filters ?? [],
      from: c.dateRange?.from ?? "",
      to: c.dateRange?.to ?? "",
    });
    setEditingId(r.publicId);
    setReportName(r.name);
  };

  const onSaveConfirm = async (name: string) => {
    if (!query || !name) return;
    setSaving(true);
    try {
      const savedRec = await saveReport({ id: editingId ?? undefined, name, config: query });
      setEditingId(savedRec.publicId);
      setReportName(name);
      setSaveOpen(false);
      toast({ title: t("Report saved"), description: t("Your report is available in the saved list."), actions: [toastLinks.reports()] });
    } catch (err) {
      toast({ title: t("Couldn't save the report"), description: t(err instanceof Error ? err.message : "Please try again."), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (r: SavedReportRecord) => {
    try {
      await deleteReport(r.publicId);
      if (editingId === r.publicId) resetBuilder();
      toast({ title: t("Report deleted"), description: t("The saved report was removed.") });
    } catch (err) {
      toast({ title: t("Couldn't delete the report"), description: t(err instanceof Error ? err.message : "Please try again."), variant: "destructive" });
    }
  };

  const aggOptions = metricDef?.aggs ?? ["sum"];
  const hasRows = (result?.rows.length ?? 0) > 0;
  // The first answer for a selection is on its way: the figures and the chart hold their place.
  const resultLoading = !result && isFetching;
  const activePreset = DATE_PRESETS.find((p) => { const r = p.range(); return r.from === state?.from && r.to === state?.to; })?.key;

  // The page's actions, in the page head: exporting, then the one primary (saving what is shown).
  useSetPageActions(
    <>
      <Button type="button" variant="outline" onClick={() => setExportOpen(true)}>
        <Export />
        {t("Export")}
      </Button>
      <Button type="button" onClick={() => setSaveOpen(true)} disabled={!query}>
        <FloppyDisk />
        {editingId ? t("Update report") : t("Save report")}
      </Button>
    </>,
  );

  // The page reads in the order a report is made: pick up a saved one or
  // choose what to measure (the first source's defaults already draw a chart),
  // narrow it, then read the result.
  return (
    <ServicePageShell
      title={t("Reports")}
      showInitialSkeleton={catalogLoading && !catalog}
      initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
      showFatalError={Boolean(catalogError) && !catalog}
      onRetry={() => void reloadCatalog()}
    >
      <div className="space-y-4">
        {/* ── saved reports: one click opens one ───────────────────────── */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-[0.8125rem] font-semibold">{t("Saved reports")}</h2>
          {saved.length === 0 ? (
            <p className="text-[0.8125rem] text-muted-foreground">{t("No saved reports yet")}</p>
          ) : (
            <ul className="flex flex-wrap items-center gap-2">
              {saved.map((r) => (
                <li
                  key={r.publicId}
                  className={cn(
                    "flex items-center rounded-md border border-border",
                    editingId === r.publicId ? "bg-secondary" : "bg-card",
                  )}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="max-w-[16rem] rounded-r-none"
                    aria-pressed={editingId === r.publicId}
                    onClick={() => loadSaved(r)}
                  >
                    <span className="truncate">{r.name}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="korvin-dialog-danger-action rounded-l-none"
                    onClick={() => setDeleting(r)}
                    aria-label={t("Delete report")}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ── what the report measures ─────────────────────────────────── */}
        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="korvin-report-grid">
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
                    {aggOptions.map((a) => <SelectItem key={a} value={a}>{t(AGG_LABELS[a])}</SelectItem>)}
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
              <Field className="w-full sm:w-64">
                <FieldLabel>{t("Date range")}</FieldLabel>
                <DateRangePicker
                  className="w-full"
                  value={{ from: state?.from || undefined, to: state?.to || undefined }}
                  onChange={(v) => patch({ from: v.from ?? "", to: v.to ?? "" })}
                />
              </Field>
              <div role="group" aria-label={t("Date range")} className="flex flex-wrap items-center gap-1">
                {DATE_PRESETS.map((p) => (
                  <Button
                    key={p.key}
                    type="button"
                    size="sm"
                    variant={activePreset === p.key ? "secondary" : "ghost"}
                    aria-pressed={activePreset === p.key}
                    onClick={() => { const r = p.range(); patch({ from: r.from ?? "", to: r.to ?? "" }); }}
                  >
                    {t(p.label)}
                  </Button>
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
                    <Plus />
                    {t("Add filter")}
                  </Button>
                ) : null}
                <Button type="button" variant="ghost" size="sm" onClick={resetBuilder}>
                  <RefreshCw />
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
                    enabled
                    onChange={(next) => patch({ filters: state.filters.map((x, xi) => (xi === i ? next : x)) })}
                    onRemove={() => patch({ filters: state.filters.filter((_, xi) => xi !== i) })}
                  />
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* ── the result: its figures, then the chart or the rows ──────── */}
        <section className="space-y-3">
          <SectionHeader
            className="pt-1"
            title={reportName.trim() || (source ? t(source.label) : t("Report"))}
            description={source ? `${valueLabel} · ${groupLabel}` : undefined}
          />
          <div className="korvin-metric-grid">
            <MetricTile title={t("Total")} value={<span className="font-mono tabular-nums">{summary?.total ?? "—"}</span>} loading={resultLoading} icon={Coins} />
            <MetricTile title={t("Average")} value={<span className="font-mono tabular-nums">{summary?.average ?? "—"}</span>} loading={resultLoading} icon={Calculator} />
            <MetricTile variant="status" title={t("Groups")} value={<span className="font-mono tabular-nums">{summary ? formatNumber(summary.groups) : "—"}</span>} loading={resultLoading} icon={ChartBar} />
            <MetricTile variant="status" title={t("Records")} value={<span className="font-mono tabular-nums">{summary ? formatNumber(summary.records) : "—"}</span>} loading={resultLoading} icon={Hash} />
          </div>
          <Card className="korvin-bleed">
            <Tabs value={state?.chartType ?? "bar"} onValueChange={(v) => patch({ chartType: v as ReportChartType })}>
              <TabsList>
                {CHART_TYPES.map((c) => {
                  const Icon = CHART_ICONS[c];
                  return (
                    <TabsTrigger key={c} value={c} aria-label={t(CHART_LABELS[c])}>
                      <Icon />
                      <span className="hidden sm:inline">{t(CHART_LABELS[c])}</span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              {/* The chart is the selected tab's panel, so each tab names what it controls. */}
              <TabsContent value={state?.chartType ?? "bar"} className="mt-0">
                <CardContent className={cn("p-4 transition-opacity duration-fast", isFetching && result && "opacity-60")}>
                  {resultLoading ? (
                    <Skeleton role="status" aria-label={t("Loading")} className="h-[360px] w-full" />
                  ) : resultError && !result ? (
                    <DataTableErrorState onRetry={() => void reloadResult()} />
                  ) : hasRows && result ? (
                    <ReportChart chartType={state?.chartType ?? "bar"} result={result} valueLabel={valueLabel} groupLabel={groupLabel} fmt={fmt} />
                  ) : (
                    <EmptyState
                      icon={<StaticModuleIcon module="reports" />}
                      title={t("No data for this report")}
                      description={t("Adjust the filters or date range and try again.")}
                    />
                  )}
                </CardContent>
              </TabsContent>
            </Tabs>
          </Card>
        </section>
      </div>

      <SaveReportDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        defaultName={reportName}
        isEditing={!!editingId}
        saving={saving}
        summary={configSummary}
        onSave={onSaveConfirm}
      />
      <DeleteConfirmDialog
        open={deleting !== null}
        title={t("Delete report")}
        description={t("The saved report is removed. The records it reads are not touched.")}
        itemName={deleting?.name}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const report = deleting;
          setDeleting(null);
          if (report) void onDelete(report);
        }}
      />
      <ExportReportsDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        saved={saved}
        catalog={catalog}
        currencyCode={currencyCode}
      />
    </ServicePageShell>
  );
}
