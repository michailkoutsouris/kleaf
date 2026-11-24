import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Bug,
  Building2,
  ChevronLeft,
  ChevronRight,
  Euro,
  Lightbulb,
  RefreshCw,
  ShoppingBag,
  Store,
  TrendingUp,
} from "@/components/ui/phosphor-icons";

import { useSetPageBackground } from "@/context/PageBackgroundContext";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import PageTransition from "@/components/PageTransition";
import { NEUTRAL_PAGE_ACCENT } from "@/components/services/ServicePageShell";
import { useAuth } from "@/context/AuthContext";
import { getLanguage, t } from "@/lib/i18n";
import {
  type Bill,
  type DailySale,
  type Settings,
  type Supplier,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { useSetPageActions } from "@/context/PageActionsContext";
import { PageHeader } from "@/components/ui/glass";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EmptyState } from "@/components/ui/state";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { NeedsAttentionCard } from "@/components/dashboard/NeedsAttentionCard";
import { api } from "@/lib/rpc-api";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  LabelList,
  Pie,
  PieChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  AnimatedHatchedPattern,
  GlowFilter,
  GlowingBarShape,
  HatchedBarShape,
} from "@/components/dashboard/EvilCharts";
import {
  FeatureRequestDialog,
  BugReportDialog,
} from "@/components/dashboard/FeedbackDialogs";
import { ChartCardSurface } from "@/components/dashboard/ChartCardSurface";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type SeasonTimeframe = "spring" | "summer" | "fall" | "winter";
type RevenueTimeframe = "1" | "3" | "6" | "12" | "all";
type SupplierTab = "paid" | "unpaid";

type SalesTrendDatum = {
  label: string;
  revenue: number;
  average: number;
};

type BillsStatusDatum = {
  key: "paid" | "partially_paid" | "unpaid";
  label: string;
  value: number;
  color: string;
};

type RevenueDatum = {
  label: string;
  revenue: number;
  average: number;
};

type PaymentMethodDatum = {
  label: string;
  pos: number;
  cash: number;
  cashVariance: number;
};

type DashboardMetrics = {
  totalBills: number;
  unpaidAmount: number;
  todaySales: number;
  yesterdaySales: number;
  monthSales: number;
  lastMonthSales: number;
  allTimeIncome: number;
};

const DASHBOARD_AXIS_TICK_MARGIN = 12;
const DASHBOARD_AXIS_HEIGHT = 44;
const DASHBOARD_DENSE_AXIS_HEIGHT = 72;

type TopSupplierDatum = {
  name: string;
  paid: number;
  unpaid: number;
  total: number;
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

import { buildSeasonalWeekdaySeries } from "@/lib/sales-trend";

// The dashboard only consumes the register float; currency comes from the
// organization currency hook elsewhere.
type DashboardSettings = Pick<Settings, "baseRegisterAmount">;

const BASE_SETTINGS: DashboardSettings = {
  baseRegisterAmount: 0,
};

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
    const now = new Date();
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
    label: parseDateKey(`${monthKey}-01`).toLocaleDateString(locale, {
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
  const today = new Date();
  today.setHours(0, 0, 0, 0);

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
    label: parseDateKey(dateKey).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
    }),
    revenue: total,
    average,
  }));
};

const buildPaymentMethodsSeries = (
  sales: DailySale[],
  settings: DashboardSettings,
  monthOffset: number,
  locale: string,
): PaymentMethodDatum[] => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const targetMonthDate = new Date(
    today.getFullYear(),
    today.getMonth() - monthOffset,
    1,
  );
  const targetYear = targetMonthDate.getFullYear();
  const targetMonth = targetMonthDate.getMonth() + 1;
  const daysInTargetMonth = new Date(targetYear, targetMonth, 0).getDate();
  const endDay = monthOffset === 0 ? today.getDate() : daysInTargetMonth;

  const dailyTotals: Record<
    string,
    { pos: number; cash: number; cashVariance: number }
  > = {};

  for (let day = 1; day <= endDay; day += 1) {
    const dateKey = `${targetYear}-${pad(targetMonth)}-${pad(day)}`;
    dailyTotals[dateKey] = { pos: 0, cash: 0, cashVariance: 0 };
  }

  sales.forEach((sale) => {
    if (!dailyTotals[sale.date]) return;

    const posAmount = clampMoney(sale.posAmount);
    const cashAmount = Math.max(0, clampMoney(sale.totalAmount) - posAmount);
    const cashVariance = Math.max(
      0,
      clampMoney(sale.registerAmount) -
        clampMoney(settings.baseRegisterAmount) -
        cashAmount,
    );

    dailyTotals[sale.date].pos += posAmount;
    dailyTotals[sale.date].cash += cashAmount;
    dailyTotals[sale.date].cashVariance += cashVariance;
  });

  return Object.entries(dailyTotals).map(([dateKey, values]) => ({
    label: parseDateKey(dateKey).toLocaleDateString(locale, { day: "numeric" }),
    pos: values.pos,
    cash: values.cash,
    cashVariance: values.cashVariance,
  }));
};

const buildTopSuppliersSeries = (
  bills: Bill[],
  suppliers: Supplier[],
  sortBy: SupplierTab,
): TopSupplierDatum[] => {
  const supplierTotals: Record<string, TopSupplierDatum> = {};

  bills.forEach((bill) => {
    const supplierId = String(bill.supplierId);
    if (!supplierTotals[supplierId]) {
      const supplier = suppliers.find((item) => String(item.id) === supplierId);
      supplierTotals[supplierId] = {
        name: supplier?.name || t("Unknown"),
        paid: 0,
        unpaid: 0,
        total: 0,
      };
    }

    const amount = clampMoney(bill.amount);
    const paidAmount = clampMoney(bill.paidAmount);
    const unpaidAmount = Math.max(0, amount - paidAmount);

    supplierTotals[supplierId].paid += paidAmount;
    supplierTotals[supplierId].unpaid += unpaidAmount;
    supplierTotals[supplierId].total += amount;
  });

  const sortKey = sortBy === "paid" ? "paid" : "unpaid";

  return Object.values(supplierTotals).sort(
    (a, b) => b[sortKey] - a[sortKey] || b.total - a.total,
  );
};

const ChartState = ({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) => (
  <EmptyState
    className="h-[300px] bg-secondary/25"
    icon={<AlertCircle className="h-5 w-5" />}
    title={title}
    description={description}
    action={action}
  />
);

const DashboardSkeleton = () => (
  <>
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-4 w-64" />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="korvin-metric-grid">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={`store-skeleton-${index}`} className="space-y-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-5 w-36" />
            </div>
          ))}
        </div>
        <Skeleton className="h-14 w-full" />
      </CardContent>
    </Card>

    <div className="korvin-metric-grid">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={`metric-skeleton-${index}`}>
          <CardHeader>
            <Skeleton className="h-4 w-24" />
          </CardHeader>
          <CardContent className="space-y-2">
            <Skeleton className="h-7 w-28" />
            <Skeleton className="h-3.5 w-32" />
          </CardContent>
        </Card>
      ))}
    </div>

    <div className="grid gap-4 xl:grid-cols-2">
      {Array.from({ length: 2 }).map((_, index) => (
        <Card key={`chart-top-skeleton-${index}`}>
          <CardHeader>
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-48" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-[300px] w-full" />
          </CardContent>
        </Card>
      ))}
    </div>

    {Array.from({ length: 3 }).map((_, index) => (
      <Card key={`chart-main-skeleton-${index}`}>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-52" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-[320px] w-full" />
        </CardContent>
      </Card>
    ))}
  </>
);

const Dashboard = () => {
  // Layout is hoisted above the routes (App.tsx); register the page accent
  // through the page-background context so the persistent <main> picks it up.
  useSetPageBackground(NEUTRAL_PAGE_ACCENT);

  const { user, organization, hasOrganization } = useAuth();
  // ── Server data (stale-while-revalidate) ────────────────────────────
  const { data: dashboardData, isPending: loading } = useRpcQuery<{
    suppliers?: Supplier[];
    bills?: Bill[];
    sales?: DailySale[];
    settings?: { baseRegisterAmount?: number; currency?: string };
    metrics?: Record<string, unknown>;
  }>(api.pageData.getDashboardPageData, {}, { enabled: hasOrganization });

  const bills = dashboardData?.bills ?? [];
  const sales = dashboardData?.sales ?? [];
  const suppliers = dashboardData?.suppliers ?? [];
  const settings: DashboardSettings = {
    baseRegisterAmount:
      dashboardData?.settings?.baseRegisterAmount ??
      BASE_SETTINGS.baseRegisterAmount,
  };
  const loaded = dashboardData !== undefined;

  const [seasonTimeframe, setSeasonTimeframe] =
    useState<SeasonTimeframe>("fall");
  const [revenueTimeframe, setRevenueTimeframe] =
    useState<RevenueTimeframe>("12");
  const [supplierTab, setSupplierTab] = useState<SupplierTab>("paid");
  const [paymentMethodsMonthOffset, setPaymentMethodsMonthOffset] = useState(0);
  const [activePaymentArea, setActivePaymentArea] = useState<string | null>(
    null,
  );

  const [featureDialogOpen, setFeatureDialogOpen] = useState(false);
  const [bugDialogOpen, setBugDialogOpen] = useState(false);

  const locale = getLanguage() === "en" ? "en-US" : "el-GR";
  const evilBarConfig = {
    revenue: { label: t("Revenue"), color: "hsl(var(--chart-1))" },
  } satisfies ChartConfig;
  const evilPaymentConfig = {
    pos: { label: t("POS"), color: "hsl(var(--chart-1))" },
    cash: { label: t("Cash"), color: "hsl(var(--chart-2))" },
    cashVariance: { label: t("Cash Variance"), color: "hsl(var(--chart-3))" },
  } satisfies ChartConfig;
  const evilSupplierConfig = {
    paid: { label: t("Payments Made"), color: "hsl(var(--success))" },
    unpaid: {
      label: t("Outstanding Balance"),
      color: "hsl(var(--destructive))",
    },
  } satisfies ChartConfig;

  useSetPageActions(
    <div className="flex items-center gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0"
            aria-label={t("Feature Request")}
            disabled={!hasOrganization}
            onClick={() => setFeatureDialogOpen(true)}
          >
            <Lightbulb className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("Feature Request")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0"
            aria-label={t("Bug Report")}
            disabled={!hasOrganization}
            onClick={() => setBugDialogOpen(true)}
          >
            <Bug className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("Bug Report")}</TooltipContent>
      </Tooltip>
    </div>,
  );

  const moneyFormatter = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale],
  );

  const compactMoneyFormatter = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "EUR",
        notation: "compact",
        maximumFractionDigits: 1,
      }),
    [locale],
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

    const today = new Date();
    today.setHours(0, 0, 0, 0);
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

    const unpaidAmount = bills.reduce((sum, bill) => {
      if (bill.status === "paid") return sum;
      return (
        sum + Math.max(0, clampMoney(bill.amount) - clampMoney(bill.paidAmount))
      );
    }, 0);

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
      unpaidAmount,
      todaySales,
      yesterdaySales,
      monthSales,
      lastMonthSales,
      allTimeIncome,
    };
  }, [bills, dashboardData?.metrics, sales]);

  const dayLabels = useMemo(() => DAY_KEYS.map((day) => t(day)), [locale]);

  const salesTrendData = useMemo(
    () => buildSeasonalWeekdaySeries(sales, seasonTimeframe, dayLabels),
    [sales, seasonTimeframe, dayLabels],
  );

  const billsStatusData = useMemo<BillsStatusDatum[]>(() => {
    const paidCount = bills.filter((bill) => bill.status === "paid").length;
    const partiallyPaidCount = bills.filter(
      (bill) => bill.status === "partially_paid",
    ).length;
    const unpaidCount = bills.filter((bill) => bill.status === "unpaid").length;

    return [
      {
        key: "paid",
        label: t("Paid"),
        value: paidCount,
        color: "hsl(var(--success))",
      },
      {
        key: "partially_paid",
        label: t("Partially Paid"),
        value: partiallyPaidCount,
        color: "hsl(var(--primary))",
      },
      {
        key: "unpaid",
        label: t("Unpaid"),
        value: unpaidCount,
        color: "hsl(var(--destructive))",
      },
    ];
  }, [bills, locale]);

  const billsStatusTotal = useMemo(
    () => billsStatusData.reduce((sum, item) => sum + item.value, 0),
    [billsStatusData],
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
  }, [sales, revenueTimeframe, locale]);

  const paymentMethodsData = useMemo(
    () =>
      buildPaymentMethodsSeries(
        sales,
        settings,
        paymentMethodsMonthOffset,
        locale,
      ),
    [sales, settings, paymentMethodsMonthOffset, locale],
  );

  const paymentMethodsMonthLabel = useMemo(() => {
    const now = new Date();
    const targetMonthDate = new Date(
      now.getFullYear(),
      now.getMonth() - paymentMethodsMonthOffset,
      1,
    );
    return targetMonthDate.toLocaleDateString(locale, {
      month: "long",
      year: "numeric",
    });
  }, [paymentMethodsMonthOffset, locale]);

  const topSuppliersData = useMemo(
    () => buildTopSuppliersSeries(bills, suppliers, supplierTab),
    [bills, suppliers, supplierTab],
  );

  const hasAnyData = sales.length > 0 || bills.length > 0;
  const hasSalesTrendData = salesTrendData.some((item) => item.revenue > 0);
  const hasBillsStatusData = billsStatusData.some((item) => item.value > 0);
  const hasPaymentMethodsData = paymentMethodsData.some(
    (item) => item.pos > 0 || item.cash > 0 || item.cashVariance > 0,
  );
  const hasRevenueData = revenueData.some((item) => item.revenue > 0);
  const hasTopSuppliersData = topSuppliersData.length > 0;

  const salesTrendAverage = salesTrendData[0]?.average ?? 0;
  const revenueAverage = revenueData[0]?.average ?? 0;

  const paymentChartDense = paymentMethodsData.length > 18;
  const revenueChartDense = revenueData.length > 14;

  const userName = user?.firstName || t("Guest");

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 12) return t("Good morning");
    if (hour < 17) return t("Good afternoon");
    return t("Good evening");
  })();

  const storeAddress = [
    organization?.street && organization?.streetNumber
      ? `${organization.street} ${organization.streetNumber}`
      : organization?.street || "",
    organization?.postalCode && organization?.city
      ? `${organization.postalCode} ${organization.city}`
      : organization?.city || "",
  ]
    .filter(Boolean)
    .join(", ");

  const showInitialLoading = loading;
  const showFatalError = false;

  return (
    <>
      <PageTransition>
        <div className="korvin-page">
          <PageHeader
            description={t("Overview of your business metrics")}
            title={`${greeting}, ${userName}`}
          />

          {!hasOrganization ? (
            <OrganizationRequiredState
              description={t(
                "Create your organization first to unlock dashboard metrics, live totals and business reporting.",
              )}
            />
          ) : null}

          {/* Errors are handled by Convex provider */}

          {hasOrganization && showInitialLoading ? <DashboardSkeleton /> : null}

          {hasOrganization && showFatalError ? (
            <Card>
              <CardContent className="py-10">
                <ChartState
                  title={t("Failed to load data. Please refresh the page.")}
                  description={t(
                    "An error occurred while loading dashboard metrics. Please retry.",
                  )}
                  action={
                    <Button onClick={() => window.location.reload()}>
                      <RefreshCw className="h-4 w-4" />
                      {t("Refresh")}
                    </Button>
                  }
                />
              </CardContent>
            </Card>
          ) : null}

          {hasOrganization && loaded ? (
            <>
              <Card>
                <CardHeader className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="space-y-1">
                    <CardTitle className="flex items-center gap-2">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-secondary">
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                      </span>
                      {t("Store Information")}
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-md border border-border bg-secondary/30 p-3 korvin-metric-grid">
                    <div className="space-y-1">
                      <p className="korvin-eyebrow">
                        {t("Company Name")}
                      </p>
                      <p className="text-sm font-medium">
                        {organization?.companyName || "-"}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="korvin-eyebrow">
                        {t("Competent GEMI Service")}
                      </p>
                      <p className="text-sm font-medium">
                        {organization?.gemiOffice || "-"}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="korvin-eyebrow">
                        {t("GEMI Number")}
                      </p>
                      <p className="text-sm font-medium">
                        {organization?.gemiNumber || "-"}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="korvin-eyebrow">
                        {t("Tax ID")}
                      </p>
                      <p className="font-mono text-sm font-medium tabular-nums">
                        {organization?.taxId || "-"}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="korvin-eyebrow">
                      {t("Business Address")}
                    </p>
                    <p className="mt-1 text-sm">
                      {storeAddress || "-"}, {t("Region")} {organization?.region || "-"}
                    </p>
                  </div>
                </CardContent>
              </Card>

              {!hasAnyData ? (
                <Card>
                  <CardContent className="py-10">
                    <ChartState
                      title={t("No data")}
                      description={t(
                        "No sales or bills have been recorded yet. Add entries to unlock dashboard analytics.",
                      )}
                      action={
                        <div className="flex flex-wrap justify-center gap-2">
                          <Button asChild>
                            <Link to="/operations/register-closure">{t("Add Sale")}</Link>
                          </Button>
                          <Button asChild variant="outline">
                            <Link to="/operations/suppliers-orders?tab=bills">{t("Add Bill")}</Link>
                          </Button>
                        </div>
                      }
                    />
                  </CardContent>
                </Card>
              ) : (
                <>
                  <NeedsAttentionCard />
                  <div className="korvin-metric-grid">
                    <MetricTile
                      title={t("All time income")}
                      value={
                        <span className="font-mono tabular-nums">
                          {formatMoney(metrics.allTimeIncome)}
                        </span>
                      }
                      icon={Store}
                    />

                    <MetricTile
                      title={t("Outstanding payments")}
                      value={
                        <span className="font-mono tabular-nums">
                          {formatMoney(metrics.unpaidAmount)}
                        </span>
                      }
                      icon={Euro}
                    />

                    <MetricTile
                      title={t("Today's Sales")}
                      value={
                        <span className="font-mono tabular-nums">
                          {formatMoney(metrics.todaySales)}
                        </span>
                      }
                      icon={ShoppingBag}
                    />

                    <MetricTile
                      title={t("This Month")}
                      value={
                        <span className="font-mono tabular-nums">
                          {formatMoney(metrics.monthSales)}
                        </span>
                      }
                      icon={TrendingUp}
                    />
                  </div>

                  <div className="grid gap-4 xl:grid-cols-2">
                    <ChartCardSurface className="min-w-0">
                      <Tabs
                        value={seasonTimeframe}
                        onValueChange={(value) =>
                          setSeasonTimeframe(value as SeasonTimeframe)
                        }
                      >
                        <CardHeader className="flex-row items-start justify-between gap-4">
                          <div className="grid">
                            <CardTitle>{t("Sales Trend")}</CardTitle>
                            <CardDescription>
                              {t("Revenue by day of week")}
                            </CardDescription>
                          </div>
                          <div
                            data-slot="card-action"
                            className="shrink-0 self-start"
                          >
                            <ToggleGroup
                              type="single"
                              variant="outline"
                              size="sm"
                              value={seasonTimeframe}
                              onValueChange={(v) => {
                                if (v) setSeasonTimeframe(v as SeasonTimeframe);
                              }}
                              className="hidden gap-0 rounded-md sm:flex"
                            >
                              <ToggleGroupItem
                                value="spring"
                                className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                              >
                                {t("Spring")}
                              </ToggleGroupItem>
                              <ToggleGroupItem
                                value="summer"
                                className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                              >
                                {t("Summer")}
                              </ToggleGroupItem>
                              <ToggleGroupItem
                                value="fall"
                                className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                              >
                                {t("Fall")}
                              </ToggleGroupItem>
                              <ToggleGroupItem
                                value="winter"
                                className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                              >
                                {t("Winter")}
                              </ToggleGroupItem>
                            </ToggleGroup>
                            <Select
                              value={seasonTimeframe}
                              onValueChange={(v) =>
                                setSeasonTimeframe(v as SeasonTimeframe)
                              }
                            >
                              <SelectTrigger className="flex w-32 sm:hidden">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="spring">
                                  {t("Spring")}
                                </SelectItem>
                                <SelectItem value="summer">
                                  {t("Summer")}
                                </SelectItem>
                                <SelectItem value="fall">
                                  {t("Fall")}
                                </SelectItem>
                                <SelectItem value="winter">
                                  {t("Winter")}
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </CardHeader>
                        <CardContent>
                          <TabsContent
                            value={seasonTimeframe}
                            className="space-y-3"
                          >
                            {hasSalesTrendData ? (
                              <ChartContainer
                                config={evilBarConfig}
                                className="aspect-auto h-[300px] w-full"
                              >
                                <BarChart
                                  accessibilityLayer
                                  data={salesTrendData}
                                >
                                  <XAxis
                                    dataKey="label"
                                    height={DASHBOARD_AXIS_HEIGHT}
                                    tickLine={false}
                                    tickMargin={DASHBOARD_AXIS_TICK_MARGIN}
                                    axisLine={false}
                                    tickFormatter={(value: string) =>
                                      value.slice(0, 3)
                                    }
                                  />
                                  <ChartTooltip
                                    cursor={false}
                                    content={
                                      <ChartTooltipContent
                                        hideLabel
                                        valueFormatter={(v) =>
                                          formatMoney(Number(v))
                                        }
                                      />
                                    }
                                  />
                                  <ReferenceLine
                                    y={salesTrendAverage}
                                    stroke="hsl(var(--accent))"
                                    strokeDasharray="4 4"
                                  />
                                  <Bar
                                    dataKey="revenue"
                                    fill="var(--color-revenue)"
                                    shape={<HatchedBarShape />}
                                    radius={4}
                                  />
                                </BarChart>
                              </ChartContainer>
                            ) : (
                              <ChartState
                                title={t("No data")}
                                description={t(
                                  "No sales data exists for this seasonal window yet.",
                                )}
                              />
                            )}

                            {hasSalesTrendData ? (
                              <p className="text-center text-sm text-muted-foreground">
                                <span>{`${t("Average")}: `}</span>
                                <span className="font-mono font-medium tabular-nums text-foreground">
                                  {formatMoney(salesTrendAverage)}
                                </span>
                              </p>
                            ) : null}
                          </TabsContent>
                        </CardContent>
                      </Tabs>
                    </ChartCardSurface>

                    <ChartCardSurface className="min-w-0">
                      <CardHeader className="flex flex-row items-start justify-between gap-3">
                        <div>
                          <CardTitle>{t("Bills Status")}</CardTitle>
                          <CardDescription>
                            {t("Payment distribution")}
                          </CardDescription>
                        </div>
                        <Badge
                          icon={null}
                          variant="outline"
                          className="font-mono tabular-nums"
                        >
                          {`${metrics.totalBills} ${t("Bills")}`}
                        </Badge>
                      </CardHeader>
                      <CardContent>
                        {hasBillsStatusData ? (
                          <div className="space-y-4">
                            <ChartContainer
                              config={billsStatusData.reduce<ChartConfig>(
                                (acc, item) => {
                                  acc[item.key] = {
                                    label: item.label,
                                    color: item.color,
                                  };
                                  return acc;
                                },
                                { value: { label: t("Bills") } },
                              )}
                              className="mx-auto aspect-square max-h-[240px] [&_.recharts-text]:fill-background"
                            >
                              <PieChart>
                                <ChartTooltip
                                  content={
                                    <ChartTooltipContent
                                      nameKey="key"
                                      hideLabel
                                    />
                                  }
                                />
                                <Pie
                                  data={billsStatusData.map((item) => ({
                                    ...item,
                                    fill: item.color,
                                  }))}
                                  dataKey="value"
                                  nameKey="label"
                                  innerRadius={30}
                                  cornerRadius={8}
                                  paddingAngle={4}
                                >
                                  <LabelList
                                    dataKey="value"
                                    stroke="none"
                                    fontSize={12}
                                    fontWeight={500}
                                    fill="currentColor"
                                    formatter={(value: number) =>
                                      value.toString()
                                    }
                                  />
                                </Pie>
                              </PieChart>
                            </ChartContainer>

                            <div className="space-y-2">
                              {billsStatusData.map((item) => {
                                const percentage =
                                  billsStatusTotal > 0
                                    ? (
                                        (item.value / billsStatusTotal) *
                                        100
                                      ).toFixed(1)
                                    : "0.0";

                                return (
                                  <div
                                    key={`legend-${item.key}`}
                                    className="flex items-center justify-between rounded-md border border-border bg-secondary/20 px-3 py-2"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span
                                        className="h-2.5 w-2.5 rounded-full"
                                        style={{ backgroundColor: item.color }}
                                      />
                                      <span className="text-sm text-foreground">
                                        {item.label}
                                      </span>
                                    </div>
                                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                      {`${item.value} (${percentage}%)`}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <ChartState
                            title={t("No data")}
                            description={t("No bills have been recorded yet.")}
                          />
                        )}
                      </CardContent>
                    </ChartCardSurface>
                  </div>

                  <ChartCardSurface className="min-w-0">
                    <CardHeader className="flex flex-row items-start justify-between gap-3">
                      <div>
                        <CardTitle>{t("Payment Methods")}</CardTitle>
                        <CardDescription>
                          {t(
                            "POS vs Cash vs Cash Variance payments - Per 1 Month",
                          )}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          icon={null}
                          variant="outline"
                          className="hidden text-xs sm:inline-flex"
                        >
                          {paymentMethodsMonthLabel}
                        </Badge>
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() =>
                            setPaymentMethodsMonthOffset(
                              (current) => current + 1,
                            )
                          }
                          aria-label={t("Previous")}
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() =>
                            setPaymentMethodsMonthOffset((current) =>
                              Math.max(0, current - 1),
                            )
                          }
                          disabled={paymentMethodsMonthOffset === 0}
                          aria-label={t("Next")}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent>
                      {hasPaymentMethodsData ? (
                        <>
                          <div className="w-full overflow-x-auto">
                            <div
                              className={cn(
                                "h-[320px]",
                                paymentChartDense
                                  ? "min-w-[680px] lg:min-w-[860px]"
                                  : "min-w-[520px] lg:min-w-[620px]",
                              )}
                            >
                              <ChartContainer
                                config={evilPaymentConfig}
                                className="aspect-auto h-full w-full"
                              >
                                <AreaChart
                                  accessibilityLayer
                                  data={paymentMethodsData}
                                >
                                  <XAxis
                                    dataKey="label"
                                    angle={paymentChartDense ? -45 : 0}
                                    textAnchor={
                                      paymentChartDense ? "end" : "middle"
                                    }
                                    height={
                                      paymentChartDense
                                        ? DASHBOARD_DENSE_AXIS_HEIGHT
                                        : DASHBOARD_AXIS_HEIGHT
                                    }
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={DASHBOARD_AXIS_TICK_MARGIN}
                                  />
                                  <ChartTooltip
                                    cursor={false}
                                    content={
                                      <ChartTooltipContent
                                        indicator="dot"
                                        valueFormatter={(v) =>
                                          formatMoney(Number(v))
                                        }
                                      />
                                    }
                                  />
                                  <defs>
                                    <AnimatedHatchedPattern
                                      config={evilPaymentConfig}
                                    />
                                    <linearGradient
                                      id="evil-area-grad-pos"
                                      x1="0"
                                      y1="0"
                                      x2="0"
                                      y2="1"
                                    >
                                      <stop
                                        offset="5%"
                                        stopColor="var(--color-pos)"
                                        stopOpacity={0.4}
                                      />
                                      <stop
                                        offset="95%"
                                        stopColor="var(--color-pos)"
                                        stopOpacity={0}
                                      />
                                    </linearGradient>
                                    <linearGradient
                                      id="evil-area-grad-cash"
                                      x1="0"
                                      y1="0"
                                      x2="0"
                                      y2="1"
                                    >
                                      <stop
                                        offset="5%"
                                        stopColor="var(--color-cash)"
                                        stopOpacity={0.4}
                                      />
                                      <stop
                                        offset="95%"
                                        stopColor="var(--color-cash)"
                                        stopOpacity={0}
                                      />
                                    </linearGradient>
                                    <linearGradient
                                      id="evil-area-grad-cashVariance"
                                      x1="0"
                                      y1="0"
                                      x2="0"
                                      y2="1"
                                    >
                                      <stop
                                        offset="5%"
                                        stopColor="var(--color-cashVariance)"
                                        stopOpacity={0.4}
                                      />
                                      <stop
                                        offset="95%"
                                        stopColor="var(--color-cashVariance)"
                                        stopOpacity={0}
                                      />
                                    </linearGradient>
                                  </defs>
                                  <Area
                                    onMouseEnter={() =>
                                      setActivePaymentArea("pos")
                                    }
                                    onMouseLeave={() =>
                                      setActivePaymentArea(null)
                                    }
                                    dataKey="pos"
                                    name={t("POS")}
                                    type="monotone"
                                    fill={
                                      activePaymentArea === "pos"
                                        ? "url(#evil-hatched-area-pos)"
                                        : "url(#evil-area-grad-pos)"
                                    }
                                    fillOpacity={0.4}
                                    stroke="var(--color-pos)"
                                    strokeWidth={1.5}
                                    stackId="a"
                                  />
                                  <Area
                                    onMouseEnter={() =>
                                      setActivePaymentArea("cash")
                                    }
                                    onMouseLeave={() =>
                                      setActivePaymentArea(null)
                                    }
                                    dataKey="cash"
                                    name={t("Cash")}
                                    type="monotone"
                                    fill={
                                      activePaymentArea === "cash"
                                        ? "url(#evil-hatched-area-cash)"
                                        : "url(#evil-area-grad-cash)"
                                    }
                                    fillOpacity={0.4}
                                    stroke="var(--color-cash)"
                                    strokeWidth={1.5}
                                    stackId="a"
                                  />
                                  <Area
                                    onMouseEnter={() =>
                                      setActivePaymentArea("cashVariance")
                                    }
                                    onMouseLeave={() =>
                                      setActivePaymentArea(null)
                                    }
                                    dataKey="cashVariance"
                                    name={t("Cash Variance")}
                                    type="monotone"
                                    fill={
                                      activePaymentArea === "cashVariance"
                                        ? "url(#evil-hatched-area-cashVariance)"
                                        : "url(#evil-area-grad-cashVariance)"
                                    }
                                    fillOpacity={0.4}
                                    stroke="var(--color-cashVariance)"
                                    strokeWidth={1.5}
                                    stackId="a"
                                  />
                                </AreaChart>
                              </ChartContainer>
                            </div>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-xs">
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor: "hsl(var(--chart-1))",
                                }}
                              />
                              {t("POS")}
                            </span>
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor: "hsl(var(--chart-2))",
                                }}
                              />
                              {t("Cash")}
                            </span>
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor: "hsl(var(--chart-3))",
                                }}
                              />
                              {t("Cash Variance")}
                            </span>
                          </div>
                        </>
                      ) : (
                        <ChartState
                          title={t("No data")}
                          description={t(
                            "No payment method records are available for this month.",
                          )}
                        />
                      )}
                    </CardContent>
                  </ChartCardSurface>

                  <ChartCardSurface className="min-w-0">
                    <Tabs
                      value={revenueTimeframe}
                      onValueChange={(value) =>
                        setRevenueTimeframe(value as RevenueTimeframe)
                      }
                    >
                      <CardHeader className="flex-row items-start justify-between gap-4">
                        <div className="grid">
                          <CardTitle>{t("Revenue Comparison")}</CardTitle>
                          <CardDescription>
                            {t("Monthly revenue over time")}
                          </CardDescription>
                        </div>
                        <div
                          data-slot="card-action"
                          className="shrink-0 self-start"
                        >
                          <ToggleGroup
                            type="single"
                            variant="outline"
                            size="sm"
                            value={revenueTimeframe}
                            onValueChange={(v) => {
                              if (v) setRevenueTimeframe(v as RevenueTimeframe);
                            }}
                            className="hidden gap-0 rounded-md sm:flex"
                          >
                            <ToggleGroupItem
                              value="1"
                              className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                            >
                              {t("1M")}
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="3"
                              className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                            >
                              {t("3M")}
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="6"
                              className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                            >
                              {t("6M")}
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="12"
                              className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                            >
                              {t("12M")}
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="all"
                              className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                            >
                              {t("All")}
                            </ToggleGroupItem>
                          </ToggleGroup>
                          <Select
                            value={revenueTimeframe}
                            onValueChange={(v) =>
                              setRevenueTimeframe(v as RevenueTimeframe)
                            }
                          >
                            <SelectTrigger className="flex w-32 sm:hidden">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">{t("1 Month")}</SelectItem>
                              <SelectItem value="3">{t("3 Months")}</SelectItem>
                              <SelectItem value="6">{t("6 Months")}</SelectItem>
                              <SelectItem value="12">
                                {t("12 Months")}
                              </SelectItem>
                              <SelectItem value="all">
                                {t("All Time")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </CardHeader>
                      <CardContent>
                        <TabsContent
                          value={revenueTimeframe}
                          className="space-y-3"
                        >
                          {hasRevenueData ? (
                            <>
                              <div className="w-full overflow-x-auto">
                                <div
                                  className={cn(
                                    "h-[320px]",
                                    revenueChartDense
                                      ? "min-w-[680px] lg:min-w-[860px]"
                                      : "min-w-[520px] lg:min-w-[620px]",
                                  )}
                                >
                                  <ChartContainer
                                    config={evilBarConfig}
                                    className="aspect-auto h-full w-full"
                                  >
                                    <BarChart
                                      data={revenueData}
                                      margin={{
                                        top: 8,
                                        right: 12,
                                        left: 0,
                                        bottom: 6,
                                      }}
                                    >
                                      <XAxis
                                        dataKey="label"
                                        angle={revenueChartDense ? -45 : 0}
                                        textAnchor={
                                          revenueChartDense ? "end" : "middle"
                                        }
                                        height={
                                          revenueChartDense
                                            ? DASHBOARD_DENSE_AXIS_HEIGHT
                                            : DASHBOARD_AXIS_HEIGHT
                                        }
                                        tickMargin={DASHBOARD_AXIS_TICK_MARGIN}
                                        tick={{
                                          fill: "hsl(var(--muted-foreground))",
                                          fontSize: 12,
                                        }}
                                        axisLine={false}
                                        tickLine={false}
                                      />
                                      <YAxis
                                        axisLine={false}
                                        tickLine={false}
                                        tick={false}
                                        width={12}
                                      />
                                      <ChartTooltip
                                        cursor={false}
                                        content={
                                          <ChartTooltipContent
                                            hideLabel
                                            valueFormatter={(v) =>
                                              formatMoney(Number(v))
                                            }
                                          />
                                        }
                                      />
                                      <ReferenceLine
                                        y={revenueAverage}
                                        stroke="hsl(var(--accent))"
                                        strokeDasharray="4 4"
                                      />
                                      <Bar
                                        dataKey="revenue"
                                        name={t("Revenue")}
                                        fill="var(--color-revenue)"
                                        shape={(
                                          props: React.SVGProps<SVGRectElement>,
                                        ) => (
                                          <HatchedBarShape
                                            {...props}
                                            dataKey="revenue"
                                            patternPrefix="evil-hatched-revenue"
                                          />
                                        )}
                                      />
                                    </BarChart>
                                  </ChartContainer>
                                </div>
                              </div>

                              <p className="text-center text-sm text-muted-foreground">
                                <span>{`${t("Average")}: `}</span>
                                <span className="font-mono font-medium tabular-nums text-foreground">
                                  {formatMoney(revenueAverage)}
                                </span>
                              </p>
                            </>
                          ) : (
                            <ChartState
                              title={t("No data")}
                              description={t(
                                "No revenue records are available for the selected timeframe.",
                              )}
                            />
                          )}
                        </TabsContent>
                      </CardContent>
                    </Tabs>
                  </ChartCardSurface>

                  <ChartCardSurface className="min-w-0">
                    <CardHeader className="flex-row items-start justify-between gap-4">
                      <div className="grid">
                        <CardTitle>{t("Top Suppliers")}</CardTitle>
                        <CardDescription>{t("By bill amount")}</CardDescription>
                      </div>
                      <div
                        data-slot="card-action"
                        className="shrink-0 self-start"
                      >
                        <ToggleGroup
                          type="single"
                          variant="outline"
                          size="sm"
                          value={supplierTab}
                          onValueChange={(v) => {
                            if (v) setSupplierTab(v as SupplierTab);
                          }}
                          className="hidden gap-0 rounded-md sm:flex"
                        >
                          <ToggleGroupItem
                            value="paid"
                            className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                          >
                            {t("Payments Made")}
                          </ToggleGroupItem>
                          <ToggleGroupItem
                            value="unpaid"
                            className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
                          >
                            {t("Outstanding Balance")}
                          </ToggleGroupItem>
                        </ToggleGroup>
                        <Select
                          value={supplierTab}
                          onValueChange={(v) =>
                            setSupplierTab(v as SupplierTab)
                          }
                        >
                          <SelectTrigger className="flex w-40 sm:hidden">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="paid">
                              {t("Payments Made")}
                            </SelectItem>
                            <SelectItem value="unpaid">
                              {t("Outstanding Balance")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </CardHeader>
                    <CardContent>
                      {hasTopSuppliersData ? (
                        <>
                          <div className="overflow-y-auto">
                            <ChartContainer
                              config={evilSupplierConfig}
                              className="aspect-auto w-full"
                              style={{
                                height: Math.max(
                                  280,
                                  topSuppliersData.length * 44,
                                ),
                              }}
                            >
                              <BarChart
                                data={topSuppliersData}
                                layout="vertical"
                                margin={{
                                  top: 8,
                                  right: 12,
                                  left: 8,
                                  bottom: 8,
                                }}
                              >
                                <defs>
                                  <GlowFilter id="evil-glow-supplier" />
                                </defs>
                                <XAxis
                                  type="number"
                                  height={DASHBOARD_AXIS_HEIGHT}
                                  tickMargin={DASHBOARD_AXIS_TICK_MARGIN}
                                  tickFormatter={formatAxisMoney}
                                  tick={{
                                    fill: "hsl(var(--muted-foreground))",
                                    fontSize: 12,
                                  }}
                                  axisLine={false}
                                  tickLine={false}
                                />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={140}
                                  tick={{
                                    fill: "hsl(var(--muted-foreground))",
                                    fontSize: 12,
                                  }}
                                  axisLine={false}
                                  tickLine={false}
                                  interval={0}
                                />
                                <ChartTooltip
                                  cursor={false}
                                  content={
                                    <ChartTooltipContent
                                      valueFormatter={(v) =>
                                        formatMoney(Number(v))
                                      }
                                    />
                                  }
                                />
                                <Bar
                                  dataKey="paid"
                                  name={t("Payments Made")}
                                  fill="var(--color-paid)"
                                  stackId="supplier"
                                  shape={(
                                    props: React.SVGProps<SVGRectElement>,
                                  ) => (
                                    <GlowingBarShape
                                      {...props}
                                      glow={supplierTab === "paid"}
                                      filterId="evil-glow-supplier"
                                    />
                                  )}
                                />
                                <Bar
                                  dataKey="unpaid"
                                  name={t("Outstanding Balance")}
                                  fill="var(--color-unpaid)"
                                  stackId="supplier"
                                  radius={[0, 4, 4, 0]}
                                  shape={(
                                    props: React.SVGProps<SVGRectElement>,
                                  ) => (
                                    <GlowingBarShape
                                      {...props}
                                      glow={supplierTab === "unpaid"}
                                      filterId="evil-glow-supplier"
                                    />
                                  )}
                                />
                              </BarChart>
                            </ChartContainer>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-xs">
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor: "hsl(var(--success))",
                                }}
                              />
                              {t("Payments Made")}
                            </span>
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor: "hsl(var(--destructive))",
                                }}
                              />
                              {t("Outstanding Balance")}
                            </span>
                          </div>
                        </>
                      ) : (
                        <ChartState
                          title={t("No data")}
                          description={t(
                            "Supplier balances will appear once bills are added.",
                          )}
                        />
                      )}
                    </CardContent>
                  </ChartCardSurface>
                </>
              )}
            </>
          ) : null}
        </div>
        <FeatureRequestDialog
          open={featureDialogOpen}
          onClose={() => setFeatureDialogOpen(false)}
        />
        <BugReportDialog
          open={bugDialogOpen}
          onClose={() => setBugDialogOpen(false)}
        />
      </PageTransition>
    </>
  );
};

export default Dashboard;
