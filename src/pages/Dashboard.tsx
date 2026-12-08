import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import { useReducedMotion } from "motion/react";

import { NeedsAttentionCard } from "@/components/dashboard/NeedsAttentionCard";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Breakdown, CompareBars, Sparkline } from "@/components/ui/metric-charts";
import { MetricTile, seriesPeriods } from "@/components/ui/metric-tile";
import { CashRegisterIcon, ClipboardTextIcon, CoinsIcon, PlusIcon, ReceiptIcon, ShoppingBagIcon, ShoppingCartIcon, StorefrontIcon, TrendUpIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { useSetPageActions } from "@/context/PageActionsContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MetricTilesSkeleton, Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { businessTodayDate, formatDate, formatLocale, numberFormat, useBusinessTimeZone } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { dailySeries, monthlySeries } from "@/lib/metric-series";
import { buildSeasonalWeekdaySeries, SEASON_MONTHS, type SeasonTimeframe } from "@/lib/sales-trend";
import { type Bill, type DailySale, type Supplier } from "@/lib/storage";

type RevenueTimeframe = "1" | "3" | "6" | "12" | "all";

type RevenueDatum = {
  label: string;
  revenue: number;
  average: number;
};

type DashboardMetrics = {
  totalBills: number;
  /** What the bills still owe, one total per currency: never added across currencies. */
  unpaidAmounts: Array<{ currency: string | null; amount: number }>;
  todaySales: number;
  yesterdaySales: number;
  monthSales: number;
  lastMonthSales: number;
  allTimeIncome: number;
};

const DAY_KEYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const SEASONS: Array<{ value: SeasonTimeframe; label: string }> = [
  { value: "spring", label: "Spring" },
  { value: "summer", label: "Summer" },
  { value: "fall", label: "Fall" },
  { value: "winter", label: "Winter" },
];

const REVENUE_TIMEFRAMES: Array<{ value: RevenueTimeframe; label: string }> = [
  { value: "1", label: "1 Month" },
  { value: "3", label: "3 Months" },
  { value: "6", label: "6 Months" },
  { value: "12", label: "12 Months" },
  { value: "all", label: "All Time" },
];

/** The season the business is in today: what the weekday chart opens on. */
const currentSeason = (): SeasonTimeframe => {
  const month = businessTodayDate().getMonth() + 1;
  return SEASONS.find(({ value }) => SEASON_MONTHS[value].includes(month))?.value ?? "fall";
};

// Where the day's frequent tasks start. The purchasing ones open their form on arrival.
const QUICK_ACTIONS = [
  { label: "Record a sale", icon: ShoppingBagIcon, to: "/operations/sales" },
  { label: "Close the register", icon: CashRegisterIcon, to: "/operations/register-closure" },
  { label: "New Order", icon: ClipboardTextIcon, to: "/operations/suppliers-orders?tab=orders", create: "order" },
  { label: "Add Bill", icon: ReceiptIcon, to: "/operations/suppliers-orders?tab=bills", create: "bill" },
] as const;

const pad = (value: number) => String(value).padStart(2, "0");

const toDateKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const toMonthKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

const parseDateKey = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
};

const clampMoney = (value: number) => (Number.isFinite(value) ? value : 0);

const buildMonthlyRevenueSeries = (
  sales: DailySale[],
  months: number,
  locale: string,
  onlyWithData = false,
): RevenueDatum[] => {
  const monthlyTotals: Record<string, number> = {};

  if (onlyWithData) {
    sales.forEach((sale) => {
      const monthKey = sale.date.slice(0, 7);
      monthlyTotals[monthKey] =
        (monthlyTotals[monthKey] || 0) + clampMoney(sale.totalAmount);
    });
  } else {
    const now = businessTodayDate();
    now.setDate(1);

    for (let offset = months - 1; offset >= 0; offset -= 1) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      monthlyTotals[toMonthKey(monthDate)] = 0;
    }

    sales.forEach((sale) => {
      const monthKey = sale.date.slice(0, 7);
      if (monthKey in monthlyTotals) {
        monthlyTotals[monthKey] += clampMoney(sale.totalAmount);
      }
    });
  }

  const entries = Object.entries(monthlyTotals).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const average =
    entries.length > 0
      ? entries.reduce((sum, [, total]) => sum + total, 0) / entries.length
      : 0;

  return entries.map(([monthKey, total]) => ({
    label: formatDate(parseDateKey(`${monthKey}-01`), {
      month: "short",
      year: "2-digit",
    }),
    revenue: total,
    average,
  }));
};

const buildDailyRevenueSeries = (
  sales: DailySale[],
  months: number,
  locale: string,
): RevenueDatum[] => {
  const today = businessTodayDate();

  const startDate = new Date(
    today.getFullYear(),
    today.getMonth() - (months - 1),
    1,
  );
  startDate.setHours(0, 0, 0, 0);

  const dayTotals: Record<string, number> = {};

  for (
    const cursor = new Date(startDate);
    cursor <= today;
    cursor.setDate(cursor.getDate() + 1)
  ) {
    dayTotals[toDateKey(cursor)] = 0;
  }

  sales.forEach((sale) => {
    if (sale.date in dayTotals) {
      dayTotals[sale.date] += clampMoney(sale.totalAmount);
    }
  });

  const entries = Object.entries(dayTotals);
  const average =
    entries.length > 0
      ? entries.reduce((sum, [, total]) => sum + total, 0) / entries.length
      : 0;

  return entries.map(([dateKey, total]) => ({
    label: formatDate(parseDateKey(dateKey), {
      month: "short",
      day: "numeric",
    }),
    revenue: total,
    average,
  }));
};

/** The dashboard while its first read runs: the shape of what follows. */
const DashboardSkeleton = () => (
  <SkeletonRegion className="flex flex-col gap-4">
    <div aria-hidden="true" className="flex items-center justify-between gap-4">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-10 w-80" />
    </div>
    <Skeleton aria-hidden="true" className="h-48 rounded-lg" />
    <MetricTilesSkeleton count={4} />
    <div aria-hidden="true" className="grid gap-4 xl:grid-cols-3">
      <Skeleton className="h-80 rounded-lg xl:col-span-2" />
      <Skeleton className="h-80 rounded-lg" />
    </div>
  </SkeletonRegion>
);

// The first screen after unlock, in the order it is read: what needs attention,
// the few figures of the day, then where sales are going. The day's frequent
// tasks start from the buttons beside the greeting.
const Dashboard = () => {
  const navigate = useNavigate();
  // ── Server data (stale-while-revalidate) ────────────────────────────
  const {
    data: dashboardData,
    isPending: loading,
    error,
    refetch,
  } = useRpcQuery<{
    suppliers?: Supplier[];
    bills?: Bill[];
    sales?: DailySale[];
    settings?: { baseRegisterAmount?: number; currency?: string };
    metrics?: Record<string, unknown>;
  }>(api.pageData.getDashboardPageData, {});

  const bills = dashboardData?.bills ?? [];
  const sales = dashboardData?.sales ?? [];
  const loaded = dashboardData !== undefined;

  const [seasonTimeframe, setSeasonTimeframe] = useState<SeasonTimeframe>(currentSeason);
  const [revenueTimeframe, setRevenueTimeframe] = useState<RevenueTimeframe>("12");

  const locale = formatLocale(); // memo key: formats changed
  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  const { currencyCode } = useOrganizationCurrency();
  // Amounts in the business currency; plain numbers while none is chosen.
  const money = currencyCode ? ({ style: "currency", currency: currencyCode } as const) : {};
  // Charts draw at once for a person who asked for less motion.
  const animate = !useReducedMotion();
  // One accent: the series is the accent, and everything around it is neutral.
  const chartConfig = {
    revenue: { label: t("Revenue"), color: "hsl(var(--primary))" },
  } satisfies ChartConfig;

  const moneyFormatter = useMemo(
    () =>
      numberFormat({
        ...money,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale, currencyCode],
  );

  const compactMoneyFormatter = useMemo(
    () =>
      numberFormat({
        ...money,
        notation: "compact",
        maximumFractionDigits: 1,
      }),
    [locale, currencyCode],
  );

  const formatMoney = useCallback(
    (value: number) => moneyFormatter.format(clampMoney(value)),
    [moneyFormatter],
  );

  const formatAxisMoney = useCallback(
    (value: number | string) =>
      compactMoneyFormatter.format(Number(value) || 0),
    [compactMoneyFormatter],
  );

  const metrics = useMemo<DashboardMetrics>(() => {
    if (dashboardData?.metrics) {
      return dashboardData.metrics as DashboardMetrics;
    }

    const today = businessTodayDate();
    const todayKey = toDateKey(today);

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = toDateKey(yesterday);

    const currentMonthKey = toMonthKey(today);
    const lastMonthDate = new Date(
      today.getFullYear(),
      today.getMonth() - 1,
      1,
    );
    const lastMonthKey = toMonthKey(lastMonthDate);

    const unpaidByCurrency = new Map<string | null, number>();
    for (const bill of bills) {
      if (bill.status === "paid") continue;
      const currency = bill.currency ?? currencyCode ?? null;
      unpaidByCurrency.set(
        currency,
        (unpaidByCurrency.get(currency) ?? 0) +
          Math.max(0, clampMoney(bill.amount) - clampMoney(bill.paidAmount)),
      );
    }
    const unpaidAmounts = [...unpaidByCurrency]
      .map(([currency, amount]) => ({ currency, amount }))
      .filter(({ amount }) => amount > 0);

    const todaySales = sales
      .filter((sale) => sale.date === todayKey)
      .reduce((sum, sale) => sum + clampMoney(sale.totalAmount), 0);

    const yesterdaySales = sales
      .filter((sale) => sale.date === yesterdayKey)
      .reduce((sum, sale) => sum + clampMoney(sale.totalAmount), 0);

    const monthSales = sales
      .filter((sale) => sale.date.startsWith(currentMonthKey))
      .reduce((sum, sale) => sum + clampMoney(sale.totalAmount), 0);

    const lastMonthSales = sales
      .filter((sale) => sale.date.startsWith(lastMonthKey))
      .reduce((sum, sale) => sum + clampMoney(sale.totalAmount), 0);

    const allTimeIncome = sales.reduce(
      (sum, sale) => sum + clampMoney(sale.totalAmount),
      0,
    );

    return {
      totalBills: bills.length,
      unpaidAmounts,
      todaySales,
      yesterdaySales,
      monthSales,
      lastMonthSales,
      allTimeIncome,
    };
  }, [bills, dashboardData?.metrics, sales, businessTimeZone, currencyCode]);

  // The tiles' pictures: the days' takings, and every month's since the first sale.
  const salesSeries = useMemo(
    () => dailySeries(sales, (sale) => sale.date, (sale) => clampMoney(sale.totalAmount)),
    [sales, businessTimeZone],
  );
  const monthlyIncome = useMemo(
    () => monthlySeries(sales, (sale) => sale.date, (sale) => clampMoney(sale.totalAmount)),
    [sales, businessTimeZone],
  );

  const dayLabels = useMemo(() => DAY_KEYS.map((day) => t(day)), [locale]);

  const salesTrendData = useMemo(
    () => buildSeasonalWeekdaySeries(sales, seasonTimeframe, dayLabels),
    [sales, seasonTimeframe, dayLabels],
  );

  const revenueData = useMemo(() => {
    if (revenueTimeframe === "1") {
      return buildDailyRevenueSeries(sales, 1, locale);
    }

    if (revenueTimeframe === "3") {
      return buildDailyRevenueSeries(sales, 3, locale);
    }

    if (revenueTimeframe === "all") {
      return buildMonthlyRevenueSeries(sales, 120, locale, true);
    }

    return buildMonthlyRevenueSeries(sales, Number(revenueTimeframe), locale);
  }, [sales, revenueTimeframe, locale, businessTimeZone]);

  const hasAnyData = sales.length > 0 || bills.length > 0;
  const hasSalesTrendData = salesTrendData.some((item) => item.revenue > 0);
  const hasRevenueData = revenueData.some((item) => item.revenue > 0);
  const revenueAverage = revenueData[0]?.average ?? 0;
  const bestWeekday = Math.max(0, ...salesTrendData.map((item) => item.revenue));
  const unpaidBills = bills.filter((bill) => bill.status !== "paid").length;
  const sellingPeriods = seriesPeriods(salesSeries, { format: formatMoney, chart: "line" });
  // Today's figure is the dashboard's own (the server's, when it sends one), as before.
  sellingPeriods.today = {
    ...sellingPeriods.today,
    value: <span className="font-mono tabular-nums">{formatMoney(metrics.todaySales)}</span>,
    hint: `${t("Yesterday")} ${formatMoney(metrics.yesterdaySales)}`,
    change: { current: metrics.todaySales, previous: metrics.yesterdaySales },
  };

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 12) return t("Good morning");
    if (hour < 17) return t("Good afternoon");
    return t("Good evening");
  })();

  // The quick actions are the page's actions: they sit in the page head and stay in its pinned strip.
  useSetPageActions(
    <>
      {QUICK_ACTIONS.map((action) => (
        <Button
          key={action.label}
          variant="ghost"
          onClick={() => navigate(action.to, "create" in action ? { state: { create: action.create } } : undefined)}
        >
          <action.icon />
          {t(action.label)}
        </Button>
      ))}
    </>,
  );

  return (
    <ServicePageShell
      title={t("Dashboard")}
      showInitialSkeleton={loading}
      initialSkeleton={<DashboardSkeleton />}
      showFatalError={Boolean(error) && !loaded}
      fatalErrorTitle={t("Failed to load data. Please refresh the page.")}
      fatalErrorDescription={t("An error occurred while loading dashboard metrics. Please retry.")}
      onRetry={() => void refetch()}
    >
      {loaded ? (
        <>
          <SectionHeader
            title={greeting}
            description={formatDate(businessTodayDate(), { weekday: "long", day: "numeric", month: "long" })}
          />

          {!hasAnyData ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="sales" />}
                  title={t("No data")}
                  description={t(
                    "No sales or bills have been recorded yet. Add entries to unlock dashboard analytics.",
                  )}
                  action={
                    <>
                      <Button asChild variant="outline">
                        <Link to="/operations/suppliers-orders?tab=bills" state={{ create: "bill" }}>
                          <PlusIcon />
                          {t("Add Bill")}
                        </Link>
                      </Button>
                      <Button asChild>
                        <Link to="/operations/register-closure">
                          <PlusIcon />
                          {t("Add Sale")}
                        </Link>
                      </Button>
                    </>
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <>
              <NeedsAttentionCard />

              <div className="kleaf-metric-grid">
                <MetricTile
                  variant="hero"
                  title={t("Sales")}
                  periods={sellingPeriods}
                  icon={ShoppingCartIcon}
                  to="/operations/register-closure"
                />
                <MetricTile
                  variant="compare"
                  title={t("This Month")}
                  value={<span className="font-mono tabular-nums">{formatMoney(metrics.monthSales)}</span>}
                  hint={`${t("Last month")} ${formatMoney(metrics.lastMonthSales)}`}
                  // No change chip: the month so far against a whole month would read as a fall.
                  chart={<CompareBars current={metrics.monthSales} previous={metrics.lastMonthSales} labels={[t("This Month"), t("Last month")]} />}
                  icon={TrendUpIcon}
                  to="/operations/register-closure"
                />
                <MetricTile
                  variant="breakdown"
                  title={t("Outstanding payments")}
                  value={
                    <span className="font-mono tabular-nums">
                      {metrics.unpaidAmounts.length === 0
                        ? formatMoney(0)
                        : metrics.unpaidAmounts
                            .map(({ currency, amount }) =>
                              currency && currency !== currencyCode
                                ? numberFormat({ style: "currency", currency }).format(clampMoney(amount))
                                : formatMoney(amount),
                            )
                            .join(" · ")}
                    </span>
                  }
                  chart={
                    // Bills still owed against bills settled: counts, so currencies never mix.
                    <Breakdown
                      segments={[
                        { key: "unpaid", label: t("Unpaid"), value: unpaidBills, display: numberFormat().format(unpaidBills), tone: "warning" },
                        { key: "paid", label: t("Paid"), value: bills.length - unpaidBills, display: numberFormat().format(bills.length - unpaidBills), tone: "success" },
                      ]}
                    />
                  }
                  icon={CoinsIcon}
                  to="/operations/suppliers-orders?tab=bills&status=unpaid,partially_paid"
                />
                <MetricTile
                  title={t("All time income")}
                  value={<span className="font-mono tabular-nums">{formatMoney(metrics.allTimeIncome)}</span>}
                  hint={t("By month")}
                  chart={<Sparkline values={monthlyIncome} />}
                  icon={StorefrontIcon}
                  to="/operations/register-closure"
                />
              </div>

              <div className="grid gap-4 xl:grid-cols-3">
                <Card className="min-w-0 xl:col-span-2">
                  <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
                    <div className="min-w-0 space-y-1">
                      <CardTitle>{t("Revenue")}</CardTitle>
                      {hasRevenueData ? (
                        <CardDescription>
                          {`${t("Average")}: `}
                          <span className="font-mono tabular-nums text-foreground">{formatMoney(revenueAverage)}</span>
                        </CardDescription>
                      ) : null}
                    </div>
                    <Select value={revenueTimeframe} onValueChange={(value) => setRevenueTimeframe(value as RevenueTimeframe)}>
                      <SelectTrigger className="w-36 shrink-0" aria-label={t("Period")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REVENUE_TIMEFRAMES.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {t(label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </CardHeader>
                  <CardContent>
                    {hasRevenueData ? (
                      <ChartContainer config={chartConfig} className="aspect-auto h-[280px] w-full">
                        <BarChart accessibilityLayer data={revenueData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                          <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={formatAxisMoney} />
                          <ChartTooltip
                            cursor={{ fill: "hsl(var(--secondary))" }}
                            content={<ChartTooltipContent valueFormatter={(v) => formatMoney(Number(v))} />}
                          />
                          <ReferenceLine y={revenueAverage} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
                          <Bar
                            dataKey="revenue"
                            name={t("Revenue")}
                            fill="var(--color-revenue)"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={48}
                            isAnimationActive={animate}
                          />
                        </BarChart>
                      </ChartContainer>
                    ) : (
                      <EmptyState
                        density="compact"
                        title={t("No data")}
                        description={t("No revenue records are available for the selected timeframe.")}
                      />
                    )}
                  </CardContent>
                </Card>

                <Card className="min-w-0">
                  <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
                    <div className="min-w-0 space-y-1">
                      <CardTitle>{t("Sales Trend")}</CardTitle>
                      <CardDescription>{t("Revenue by day of week")}</CardDescription>
                    </div>
                    <Select value={seasonTimeframe} onValueChange={(value) => setSeasonTimeframe(value as SeasonTimeframe)}>
                      <SelectTrigger className="w-28 shrink-0" aria-label={t("Season")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SEASONS.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {t(label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </CardHeader>
                  <CardContent>
                    {hasSalesTrendData ? (
                      <ChartContainer config={chartConfig} className="aspect-auto h-[280px] w-full">
                        <BarChart accessibilityLayer data={salesTrendData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                          <XAxis
                            dataKey="label"
                            tickLine={false}
                            axisLine={false}
                            tickMargin={8}
                            tickFormatter={(value: string) => value.slice(0, 3)}
                          />
                          <ChartTooltip
                            cursor={{ fill: "hsl(var(--secondary))" }}
                            content={<ChartTooltipContent valueFormatter={(v) => formatMoney(Number(v))} />}
                          />
                          {/* Neutral bars; the accent marks the strongest day. */}
                          <Bar dataKey="revenue" name={t("Revenue")} radius={[3, 3, 0, 0]} maxBarSize={48} isAnimationActive={animate}>
                            {salesTrendData.map((item) => (
                              <Cell
                                key={item.label}
                                fill={
                                  item.revenue === bestWeekday
                                    ? "var(--color-revenue)"
                                    : "hsl(var(--muted-foreground) / 0.3)"
                                }
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ChartContainer>
                    ) : (
                      <EmptyState
                        density="compact"
                        title={t("No data")}
                        description={t("No sales data exists for this seasonal window yet.")}
                      />
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </>
      ) : null}
    </ServicePageShell>
  );
};

export default Dashboard;
