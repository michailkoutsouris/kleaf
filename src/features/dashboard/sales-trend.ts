// Pure client-side aggregator for the Dashboard "Sales Trend" sparkline.
//
// The sparkline derives from `pageData.getDashboardPageData.sales`, which is
// itself a register-closure-derived local-first projection. Extracting the
// aggregator into a shared module lets it be unit-tested as the local-first
// rollup that bridges the local sales array to the displayed sparkline.

import type { DailySale } from "@/features/register-closure/register-closures-storage";

export type SeasonTimeframe = "spring" | "summer" | "fall" | "winter";

export type SalesTrendDatum = {
  label: string;
  revenue: number;
  average: number;
};

export const SEASON_MONTHS: Record<SeasonTimeframe, number[]> = {
  spring: [3, 4, 5],
  summer: [6, 7, 8],
  fall: [9, 10, 11],
  winter: [12, 1, 2],
};

const parseDateKey = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
};

const clampMoney = (value: number) => (Number.isFinite(value) ? value : 0);

export function buildSeasonalWeekdaySeries(
  sales: Array<Pick<DailySale, "date" | "totalSales">>,
  season: SeasonTimeframe,
  dayLabels: string[],
): SalesTrendDatum[] {
  const buckets = Array.from({ length: 7 }, () => ({ total: 0, count: 0 }));
  const seasonMonths = SEASON_MONTHS[season];

  sales.forEach((sale) => {
    const saleDate = parseDateKey(sale.date);
    const saleMonth = saleDate.getMonth() + 1;
    if (!seasonMonths.includes(saleMonth)) return;
    const weekdayIndex = saleDate.getDay();
    buckets[weekdayIndex].total += clampMoney(sale.totalSales);
    buckets[weekdayIndex].count += 1;
  });

  const overallRevenue = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const overallCount = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const overallAverage = overallCount > 0 ? overallRevenue / overallCount : 0;

  return dayLabels.map((label, index) => ({
    label,
    revenue:
      buckets[index].count > 0
        ? buckets[index].total / buckets[index].count
        : 0,
    average: overallAverage,
  }));
}
