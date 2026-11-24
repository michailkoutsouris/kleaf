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

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import {
  PremiumFeatureLockedState,
  usePremiumFeatureAccess,
} from "@/components/billing/PremiumFeatureBadge";
import { ExportReportsDialog } from "@/components/reports/ExportReportsDialog";
import { SaveReportDialog } from "@/components/reports/SaveReportDialog";
import { SchedulesSection } from "@/components/reports/SchedulesSection";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AnimatedHatchedPattern, GlowFilter, HatchedBarShape } from "@/components/dashboard/EvilCharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DateRangePicker, type DateRangeValue } from "@/components/ui/date-range-picker";
import { Input } from "@/components/ui/input";
import { MetricTile } from "@/components/ui/metric-tile";
import {
  Calculator,
  ChartBar,
  ChartLine,
  ChartLineUp,
  ChartPie,
  ChevronDown,
  ChevronUp,
  Coins,
  Export,
  FloppyDisk,
  FunnelSimple,
  Hash,
  Plus,
  RefreshCw,
  type LucideIcon,
  TableChart,
  Trash2,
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useToast } from "@/hooks/use-toast";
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
  saveReport,
} from "@/lib/reports-storage";

const CHART_TYPES: ReportChartType[] = ["bar", "line", "area", "pie", "table"];
const CHART_ICONS: Record<ReportChartType, LucideIcon> = {
  bar: ChartBar,
  line: ChartLine,
  area: ChartLineUp,
  pie: ChartPie,
  table: TableChart,
};
const PIE_COLORS = [
  "#14b8a6", "#0ea5e9", "#f97316", "#a855f7", "#22c55e",
  "#ef4444", "#eab308", "#ec4899", "#6366f1", "#06b6d4",
];
const ACCENT = "#14b8a6";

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
        <SelectTrigger className="w-1/2" aria-label={t("Filters")}>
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
      <DataTableIconActionButton type="button" tone="danger" className="shrink-0" onClick={onRemove} aria-label={t("Remove")}>
        <X className="h-4 w-4" />
      </DataTableIconActionButton>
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
  fmt: (v: number) => string;
}) {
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
            <TableRow key={r.key}>
              <TableCell className="font-medium">{r.label}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt(r.value)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{r.count}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  if (chartType === "pie") {
    return (
      <ChartContainer config={config} className="aspect-auto h-[360px] w-full">
        <PieChart>
          <defs>
            <GlowFilter id="evil-glow-report-pie" />
          </defs>
          <ChartTooltip content={<ChartTooltipContent />} />
          <Pie data={data} dataKey="value" nameKey="label" outerRadius={130} cornerRadius={4} paddingAngle={2} label={(e) => e.label}>
            {data.map((_, i) => (
              <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
    );
  }

  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 3" />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
      <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={compact} />
      <ChartTooltip content={<ChartTooltipContent />} />
    </>
  );

  return (
    <ChartContainer config={config} className="aspect-auto h-[360px] w-full">
      {chartType === "line" ? (
        <LineChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          <defs>
            <GlowFilter id="evil-glow-report-line" />
          </defs>
          {axes}
          <Line dataKey="value" stroke="var(--color-value)" strokeWidth={2.5} dot={false} filter="url(#evil-glow-report-line)" />
        </LineChart>
      ) : chartType === "area" ? (
        <AreaChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          <defs>
            <AnimatedHatchedPattern config={config} />
          </defs>
          {axes}
          <Area dataKey="value" stroke="var(--color-value)" strokeWidth={2} fill="url(#evil-hatched-area-value)" fillOpacity={1} />
        </AreaChart>
      ) : (
        <BarChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          {axes}
          <Bar dataKey="value" fill="var(--color-value)" shape={<HatchedBarShape />} radius={4} />
        </BarChart>
      )}
    </ChartContainer>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────
export default function ReportBuilderService() {
  const { hasOrganization, user } = useAuth();
  const { canEdit } = useOrgRole();
  const { toast } = useToast();
  const { formatAmount } = useOrganizationCurrency();
  const {
    hasFeature,
    isPending: entitlementsPending,
    isResolved: entitlementsResolved,
  } = usePremiumFeatureAccess();
  const canUseReportBuilder = !entitlementsResolved || hasFeature("reportBuilder");

  const { data: catalog, isPending: catalogLoading } = useRpcQuery<ReportCatalog>(
    api.reports.getReportSchema,
    {},
    { enabled: hasOrganization && canUseReportBuilder },
  );
  const { data: savedData } = useRpcQuery<SavedReportRecord[]>(
    api.reports.listReports,
    {},
    { enabled: hasOrganization && canUseReportBuilder },
  );
  const saved = useMemo(() => savedData ?? [], [savedData]);

  const [state, setState] = useState<BuilderState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reportName, setReportName] = useState("");
  const [saving, setSaving] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [saveOpen, setSaveOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Combined Export action in the navbar (top-right).
  useSetPageActions(
    canUseReportBuilder ? (
      <Button type="button" size="sm" variant="outline" onClick={() => setExportOpen(true)}>
        <Export className="mr-1 h-4 w-4" />
        {t("Export")}
      </Button>
    ) : null,
  );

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

  const { data: result, isFetching } = useRpcQuery<ReportResult>(
    api.reports.getReportData,
    (query ?? {}) as unknown as Record<string, unknown>,
    { enabled: hasOrganization && canUseReportBuilder && !!query },
  );

  const isMoney = metricDef?.money ?? false;
  const fmt = useCallback(
    (v: number) => (isMoney ? formatAmount(v) : v.toLocaleString()),
    [isMoney, formatAmount],
  );
  const valueLabel = useMemo(() => {
    if (!metricDef) return t("Value");
    if (metricDef.field === "__count") return t("Number of records");
    return `${t(AGG_LABELS[state?.agg ?? "sum"])} · ${t(metricDef.label)}`;
  }, [metricDef, state?.agg]);
  const groupLabel = groupDim ? t(groupDim.label) : t("Group");

  const summary = useMemo(() => {
    const rows = result?.rows ?? [];
    const total = result?.meta.total ?? 0;
    const groups = result?.meta.count ?? 0;
    const records = rows.reduce((s, r) => s + r.count, 0);
    return { total, groups, records, average: groups > 0 ? total / groups : 0 };
  }, [result]);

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
      toast({ title: t("Report saved"), description: t("Your report is available in the saved list.") });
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

  if (hasOrganization === false) {
    return <OrganizationRequiredState />;
  }

  if (entitlementsResolved && !canUseReportBuilder) {
    return (
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.reports}
        kicker={t("Operations")}
        title={t("Reports")}
        description={t("Build charts and export from your business data")}
      >
        <PremiumFeatureLockedState feature="reportBuilder" />
      </ServicePageShell>
    );
  }

  const aggOptions = metricDef?.aggs ?? ["sum"];
  const hasRows = (result?.rows.length ?? 0) > 0;
  const activePreset = DATE_PRESETS.find((p) => { const r = p.range(); return r.from === state?.from && r.to === state?.to; })?.key;

  const controlLabel = (text: string) => <span className="korvin-eyebrow mb-1 block">{text}</span>;

  return (
    <ServicePageShell
      backgroundClassName={OPERATION_PAGE_ACCENTS.reports}
      kicker={t("Operations")}
      title={t("Reports")}
      description={t("Build charts and export from your business data")}
      showInitialSkeleton={(catalogLoading && !catalog) || entitlementsPending}
      initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
      metrics={
        <div className="korvin-metric-grid">
          <MetricTile title={t("Total")} value={result ? (isMoney ? formatAmount(summary.total) : summary.total.toLocaleString()) : "—"} icon={Coins} />
          <MetricTile title={t("Average")} value={result ? (isMoney ? formatAmount(summary.average) : Math.round(summary.average).toLocaleString()) : "—"} icon={Calculator} />
          <MetricTile title={t("Groups")} value={result ? summary.groups.toLocaleString() : "—"} icon={ChartBar} />
          <MetricTile title={t("Records")} value={result ? summary.records.toLocaleString() : "—"} icon={Hash} />
        </div>
      }
    >
      <div className="space-y-4">
        {/* ── collapsible filters / configuration ──────────────────────── */}
        <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen}>
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FunnelSimple className="h-5 w-5 text-[rgb(var(--korvin-page-accent-rgb))]" />
                  {t("Report")}
                </CardTitle>
                <CardDescription className="font-body">{t("Filters & options")}</CardDescription>
              </div>
              <div className="flex items-center gap-2 sm:shrink-0">
                <Button type="button" variant="outline" onClick={resetBuilder}>
                  <RefreshCw className="mr-1.5 h-4 w-4" />
                  {t("Reset")}
                </Button>
                {canEdit ? (
                  <Button type="button" onClick={() => setSaveOpen(true)} disabled={!query}>
                    <FloppyDisk className="mr-1.5 h-4 w-4" />
                    {editingId ? t("Update report") : t("Save report")}
                  </Button>
                ) : null}
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    className="w-full justify-center px-0 sm:w-[var(--control-h)] sm:min-w-[var(--control-h)] sm:shrink-0"
                    aria-label={filtersOpen ? t("Collapse") : t("Expand")}
                  >
                    {filtersOpen ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                  </Button>
                </CollapsibleTrigger>
              </div>
            </CardHeader>
            <CollapsibleContent>
              <CardContent className="space-y-4 pt-0">
                <div className="korvin-report-grid">
                  <div>
                    {controlLabel(t("Data source"))}
                    <Select value={state?.source ?? ""} onValueChange={onSourceChange}>
                      <SelectTrigger aria-label={t("Data source")}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {catalog?.sources.map((s) => <SelectItem key={s.key} value={s.key}>{t(s.label)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    {controlLabel(t("Measure"))}
                    <Select value={state?.metricField ?? ""} onValueChange={onMetricChange}>
                      <SelectTrigger aria-label={t("Measure")}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {source?.metrics.map((m) => <SelectItem key={m.field} value={m.field}>{t(m.label)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    {controlLabel(t("Aggregation"))}
                    <Select value={state?.agg ?? "sum"} onValueChange={(v) => patch({ agg: v as ReportAgg })} disabled={aggOptions.length <= 1}>
                      <SelectTrigger aria-label={t("Aggregation")}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {aggOptions.map((a) => <SelectItem key={a} value={a}>{t(AGG_LABELS[a])}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    {controlLabel(t("Group by"))}
                    <Select value={state?.groupBy ?? ""} onValueChange={(v) => patch({ groupBy: v })}>
                      <SelectTrigger aria-label={t("Group by")}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {source?.dimensions.map((d) => <SelectItem key={d.field} value={d.field}>{t(d.label)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* date range + presets on one row — picker is 1/4 (one grid
                    column); presets fill the remaining 3/4, each growing evenly */}
                <div>
                  {controlLabel(t("Date range"))}
                  <div className="korvin-report-grid">
                    <DateRangePicker
                      className="w-full"
                      value={{ from: state?.from || undefined, to: state?.to || undefined }}
                      onChange={(v) => patch({ from: v.from ?? "", to: v.to ?? "" })}
                    />
                    <div className="korvin-report-datecol flex flex-wrap items-center gap-2">
                      {DATE_PRESETS.map((p) => (
                        <Button
                          key={p.key}
                          type="button"
                          className="flex-1"
                          variant={activePreset === p.key ? "secondary" : "outline"}
                          onClick={() => { const r = p.range(); patch({ from: r.from ?? "", to: r.to ?? "" }); }}
                        >
                          {t(p.label)}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* custom filters — one per row, full width */}
                {source && source.filters.length > 0 ? (
                  <div>
                    {controlLabel(t("Filters"))}
                    <div className="space-y-2">
                      {state?.filters.map((f, i) => (
                        <FilterRow
                          key={i}
                          source={state.source}
                          filter={f}
                          dims={source.filters}
                          enabled={hasOrganization}
                          onChange={(next) => patch({ filters: state.filters.map((x, xi) => (xi === i ? next : x)) })}
                          onRemove={() => patch({ filters: state.filters.filter((_, xi) => xi !== i) })}
                        />
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={() => patch({ filters: [...(state?.filters ?? []), { field: source.filters[0].field, value: "" }] })}
                      >
                        <Plus className="mr-1 h-4 w-4" />
                        {t("Add filter")}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* saved reports at the bottom */}
                <div className="border-t pt-3">
                  {controlLabel(t("Saved reports"))}
                  {saved.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("No saved reports yet")}</p>
                  ) : (
                    <ul className="space-y-1">
                      {saved.map((r) => (
                        <li key={r.publicId} className={`flex items-center justify-between rounded-md px-2 py-1.5 ${editingId === r.publicId ? "bg-muted" : "hover:bg-muted/60"}`}>
                          <button type="button" className="flex-1 truncate text-left text-base font-medium" onClick={() => loadSaved(r)}>{r.name}</button>
                          {canEdit ? (
                            <DataTableIconActionButton type="button" tone="danger" className="shrink-0" onClick={() => onDelete(r)} aria-label={t("Delete report")}>
                              <Trash2 className="h-4 w-4" />
                            </DataTableIconActionButton>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* ── result — no container; sits directly on the page ─────────── */}
        <div className="space-y-3">
          <SectionHeader
            title={reportName.trim() || t("Reports")}
            description={source ? `${valueLabel} · ${groupLabel}` : undefined}
          />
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
          </Tabs>
          {/* dotted EvilCharts backdrop behind the graph only — no card box */}
          <div className="relative isolate overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-[0.5] [background-image:radial-gradient(circle_at_center,hsl(var(--border))_1px,transparent_1.2px)] [background-size:16px_16px]"
            />
            <div className={`relative z-10 ${isFetching ? "opacity-60 transition-opacity" : "transition-opacity"}`}>
              {hasRows && result ? (
                <ReportChart chartType={state?.chartType ?? "bar"} result={result} valueLabel={valueLabel} groupLabel={groupLabel} fmt={fmt} />
              ) : (
                <EmptyState
                  icon={<StaticModuleIcon module="reports" />}
                  title={t("No data for this report")}
                  description={t("Adjust the filters or date range and try again.")}
                />
              )}
            </div>
          </div>
        </div>

        {/* scheduled emails & threshold alerts (cron-delivered) */}
        <SchedulesSection saved={saved} canEdit={canEdit} defaultRecipient={user?.email} />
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
      <ExportReportsDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        saved={saved}
        catalog={catalog}
        formatAmount={formatAmount}
      />
    </ServicePageShell>
  );
}
