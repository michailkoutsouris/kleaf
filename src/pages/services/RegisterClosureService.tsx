import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { WarningIcon, MoneyIcon, CreditCardIcon, DownloadIcon, CoinsIcon, PlusIcon, type PhosphorIcon } from "@/components/ui/phosphor-icons";

import RegisterClosuresTable from "@/components/register-closure/RegisterClosuresTable";
import RegisterClosureDialog, {
  type RegisterClosureRecord,
  type RegisterClosureReconciliationData,
} from "@/components/register-closure/RegisterClosureDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Breakdown, DayChecks, Meter } from "@/components/ui/metric-charts";
import { MetricTile, type MetricVariant, type MetricView, ofTotal, seriesPeriods, shareOfTotal } from "@/components/ui/metric-tile";
import { dailySeries, lastDayKeys } from "@/lib/metric-series";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { downloadCsv } from "@/lib/csv-export";
import { t } from "@/lib/i18n";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { formatMoney } from "@/shared/currency";
import { businessToday, formatDate, formatLocale, useBusinessTimeZone } from "@/lib/formats";
import { api } from "@/lib/rpc-api";

interface RegisterClosureMetricProjection {
  key:
    | "totalCashSales"
    | "totalDeclaredSales"
    | "totalCardSales"
    | "totalCashMismatch";
  title: string;
  value: string;
  icon: PhosphorIcon;
  variant: MetricVariant;
  /** The all-time view; the tile also cycles through the last day, 7 and 30 days of `series`. */
  hint?: MetricView["hint"];
  unit?: MetricView["unit"];
  chart?: MetricView["chart"];
  items?: MetricView["items"];
  series: number[];
  dayChart?: "line" | "bars";
}

/** How far a closure's drawer was off (cash total mismatches), as an absolute amount. */
const cashMismatch = (closure: RegisterClosureRecord) =>
  closure.warnings.reduce(
    (sum, warning) => (warning.type === "cash_total_mismatch" ? sum + Math.abs(warning.variance) : sum),
    0,
  );

type RegisterClosurePageMetrics = {
  totalCashSales: number;
  totalDeclaredSales: number;
  totalCardSales: number;
  totalCashMismatch: number;
};

const RegisterClosureService = () => {
  // A tile opens the list below it unfiltered (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<ColumnFiltersState>();
  const [closureDialog, setClosureDialog] = useState<{
    open: boolean;
    closure?: RegisterClosureRecord;
  }>({ open: false });

  useEffect(() => {
    const appName = "kleaf";
    const pageTitle = t("Register Closure");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const {
    data: pageData,
    isPending: registerClosureInitialLoading,
    error: pageError,
    refetch: reloadPage,
  } = useRpcQuery<{
      closures?: RegisterClosureRecord[];
      suggestions?: Array<{
        date: string;
        cashSales: number;
        cardSales: number;
        totalSales: number;
      }>;
      baseRegisterAmount?: number;
      currency?: string;
    }>(
      api.pageData.getRegisterClosurePageData,
      {},
    );

  const closures = useMemo(
    () => pageData?.closures ?? [],
    [pageData?.closures],
  );

  // Location names for the line under each closure's date (one closure per
  // location per day, so the location is part of the row's identity).
  const { data: locations } = useRpcQuery<
    Array<{ publicId: string; name: string }>
  >(api.locations.listLocations, {});
  const locationNames = useMemo(() => {
    const map: Record<string, string> = {};
    const list = Array.isArray(locations) ? locations : [];
    for (const location of list) {
      map[location.publicId] = location.name;
    }
    return map;
  }, [locations]);
  const suggestions = useMemo(
    () => pageData?.suggestions ?? [],
    [pageData?.suggestions],
  );
  const baseRegisterAmount = pageData?.baseRegisterAmount;
  const currency = pageData?.currency;

  // Per-date reconciliation context for the dialog's live Expected/Variance
  // columns — derived from data this page already holds (closures carry the
  // server-computed expected* for their date; suggestions cover dates with
  // recorded sales but no closure yet). Keyed by date because the user can
  // change the date inside the dialog.
  const reconciliation = useMemo<RegisterClosureReconciliationData>(() => {
    const expectedByDate: RegisterClosureReconciliationData["expectedByDate"] =
      {};
    const closuresByDate: RegisterClosureReconciliationData["closuresByDate"] =
      {};
    for (const closure of closures) {
      expectedByDate[closure.date] = {
        totalSales: closure.expectedTotalSales,
        cashSales: closure.expectedCashSales,
        cardSales: closure.expectedCardSales,
      };
      (closuresByDate[closure.date] ??= []).push({
        id: closure.id,
        totalSales: closure.totalSales,
        cardSales: closure.cardSales,
      });
    }
    for (const suggestion of suggestions) {
      expectedByDate[suggestion.date] ??= {
        totalSales: suggestion.totalSales,
        cashSales: suggestion.cashSales,
        cardSales: suggestion.cardSales,
      };
    }
    return { expectedByDate, closuresByDate };
  }, [closures, suggestions]);
  const isLoading = registerClosureInitialLoading;
  const hasResolvedRegisterClosurePage =
    pageData !== undefined;
  const locale = formatLocale(); // memo key: formats changed

  const handleAddClosure = useCallback(() => {
    setClosureDialog({ open: true });
  }, []);

  const handleEditClosure = useCallback(
    (closure: RegisterClosureRecord) => {
      setClosureDialog({ open: true, closure });
    },
    [],
  );

  const handleCloseDialog = useCallback(() => {
    setClosureDialog({ open: false });
  }, []);

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `kleaf-register-closures-${businessToday()}.csv`,
      [
        t("Date"),
        t("Cash Sales"),
        t("Card Sales"),
        t("Total Sales"),
        t("Closing Cash"),
        t("Notes"),
      ],
      closures.map((closure) => [
        closure.date,
        Number(closure.cashSales).toFixed(2),
        Number(closure.cardSales).toFixed(2),
        Number(closure.totalSales).toFixed(2),
        Number(closure.closingCash).toFixed(2),
        closure.notes ?? "",
      ]),
    );
  }, [closures]);

  useSetPageActions(
    <>
      <Button variant="ghost" onClick={handleExportCsv} disabled={closures.length === 0}>
        <DownloadIcon />
        {t("Export CSV")}
      </Button>
      <Button onClick={handleAddClosure}>
        <AnimatedAddIcon />
        {t("Add Closure")}
      </Button>
    </>,
  );

  const metrics = useMemo<RegisterClosurePageMetrics>(() => {
    return {
      totalCashSales: closures.reduce(
        (sum, closure) => sum + closure.cashSales,
        0,
      ),
      totalDeclaredSales: closures.reduce(
        (sum, closure) => sum + closure.totalSales,
        0,
      ),
      totalCardSales: closures.reduce(
        (sum, closure) => sum + closure.cardSales,
        0,
      ),
      totalCashMismatch: closures.reduce((sum, closure) => sum + cashMismatch(closure), 0),
    };
  }, [closures]);

  const formatMetricAmount = useCallback(
    (amount: number) => formatMoney(amount, currency),
    [currency, locale],
  );

  const businessTimeZone = useBusinessTimeZone(); // memo key: the last week is this zone's
  // The register's last week: a check for each day it was closed.
  const closedDays = useMemo(() => {
    const dates = new Set(closures.map((closure) => closure.date));
    return lastDayKeys(7).map((day) => dates.has(day));
  }, [closures, businessTimeZone]);
  // The closures whose cash did not add up, the latest first.
  const mismatchedClosures = closures
    .filter((closure) => cashMismatch(closure) > 0)
    .sort((left, right) => right.date.localeCompare(left.date));
  const series = useMemo(() => {
    const byDay = (valueOf: (closure: RegisterClosureRecord) => number) =>
      dailySeries(closures, (closure) => closure.date, valueOf);
    return {
      declared: byDay((closure) => closure.totalSales),
      card: byDay((closure) => closure.cardSales),
      cash: byDay((closure) => closure.cashSales),
      mismatch: byDay(cashMismatch),
    };
  }, [closures, businessTimeZone]);
  const tenderTotal = metrics.totalCardSales + metrics.totalCashSales;

  const registerClosureMetrics: RegisterClosureMetricProjection[] = [
    {
      key: "totalDeclaredSales",
      title: t("Total Declared Sales"),
      variant: "hero",
      value: formatMetricAmount(metrics.totalDeclaredSales),
      hint: t("Closed {{count}} of 7 days").replace("{{count}}", String(closedDays.filter(Boolean).length)),
      chart: <DayChecks days={closedDays} />,
      series: series.declared,
      icon: CoinsIcon,
    },
    {
      key: "totalCardSales",
      title: t("Total Card Sales"),
      variant: "breakdown",
      value: formatMetricAmount(metrics.totalCardSales),
      hint: shareOfTotal(metrics.totalCardSales, tenderTotal),
      chart: (
        <Breakdown
          segments={[
            { key: "card", label: t("Card"), value: metrics.totalCardSales, display: formatMetricAmount(metrics.totalCardSales), tone: "accent" },
            { key: "cash", label: t("Cash"), value: metrics.totalCashSales, display: formatMetricAmount(metrics.totalCashSales), tone: "muted" },
          ]}
        />
      ),
      series: series.card,
      icon: CreditCardIcon,
    },
    {
      key: "totalCashSales",
      title: t("Total Cash Sales"),
      variant: "progress",
      value: formatMetricAmount(metrics.totalCashSales),
      unit: ofTotal(formatMetricAmount(tenderTotal)),
      chart: <Meter part={metrics.totalCashSales} total={tenderTotal} />,
      series: series.cash,
      icon: MoneyIcon,
    },
    {
      key: "totalCashMismatch",
      title: t("Total Cash Mismatch"),
      variant: "attention",
      value: formatMetricAmount(metrics.totalCashMismatch),
      hint: t("{{count}} with a mismatch").replace("{{count}}", String(mismatchedClosures.length)),
      items: mismatchedClosures.map((closure) => ({
        key: closure.id,
        label: formatDate(closure.date),
        detail: formatMetricAmount(cashMismatch(closure)),
      })),
      series: series.mismatch,
      dayChart: "bars",
      icon: WarningIcon,
    },
  ];

  const hasRegisterClosureRows = closures.length > 0 || suggestions.length > 0;

  return (
    <>
      <ServicePageShell
        title={t("Register Closure")}
        showInitialSkeleton={isLoading}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showFatalError={Boolean(pageError) && !hasResolvedRegisterClosurePage}
        onRetry={() => void reloadPage()}
        metrics={
          <div className="kleaf-metric-grid">
            {registerClosureMetrics.map((metric) => (
              <MetricTile
                key={metric.key}
                variant={metric.variant}
                tone="danger"
                title={metric.title}
                periods={{
                  all: {
                    value: <span className="font-mono tabular-nums">{metric.value}</span>,
                    hint: metric.hint,
                    unit: metric.unit,
                    chart: metric.chart,
                    items: metric.items,
                  },
                  ...seriesPeriods(metric.series, { format: formatMetricAmount, chart: metric.dayChart ?? "line" }),
                }}
                icon={metric.icon}
                onSelect={() => setFilterRequest([])}
              />
            ))}
          </div>
        }
      >
        {pageError && hasResolvedRegisterClosurePage ? <StaleDataNotice /> : null}
        {!hasRegisterClosureRows && hasResolvedRegisterClosurePage ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="register-closure" />}
            title={t("No register closures yet")}
            description={t(
              "Add your first register closure to start tracking daily reconciliation.",
            )}
            action={
              <Button onClick={handleAddClosure}>
                <PlusIcon />
                {t("Add Closure")}
              </Button>
            }
          />
        ) : (
          <RegisterClosuresTable
            closures={closures}
            suggestions={suggestions}
            baseRegisterAmount={baseRegisterAmount ?? 100}
            locationNames={locationNames}
            onEdit={handleEditClosure}
            filterRequest={filterRequest}
          />
        )}
      </ServicePageShell>

      <RegisterClosureDialog
        open={closureDialog.open}
        onClose={handleCloseDialog}
        closure={closureDialog.closure}
        baseRegisterAmount={baseRegisterAmount}
        reconciliation={reconciliation}
        isMultiLocation={(locations?.length ?? 0) > 1}
      />
    </>
  );
};

export default RegisterClosureService;
