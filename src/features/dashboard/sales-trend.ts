import type { DailySale } from "@/features/register-closure/register-closures-storage";
import { parseDateValue, weekdayName, weekdaysInOrder } from "@/lib/formats";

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

const clampMoney = (value: number) => (Number.isFinite(value) ? value : 0);

/**
 * The season's average takings per weekday, one entry per ISO weekday in the
 * week's order (`weekdays`, the business week from its first day), labelled
 * with the weekday's short name.
 */
export function buildSeasonalWeekdaySeries(
  sales: Array<Pick<DailySale, "date" | "totalSales">>,
  season: SeasonTimeframe,
  weekdays: number[] = weekdaysInOrder(),
  label: (isoDay: number) => string = (isoDay) => weekdayName(isoDay, "short"),
): SalesTrendDatum[] {
  // Indexed by ISO weekday, 1 Monday … 7 Sunday.
  const buckets = Array.from({ length: 8 }, () => ({ total: 0, count: 0 }));
  const seasonMonths = SEASON_MONTHS[season];

  sales.forEach((sale) => {
    const saleDate = parseDateValue(sale.date);
    if (!saleDate) return;
    const saleMonth = saleDate.getMonth() + 1;
    if (!seasonMonths.includes(saleMonth)) return;
    const isoDay = saleDate.getDay() || 7;
    buckets[isoDay].total += clampMoney(sale.totalSales);
    buckets[isoDay].count += 1;
  });

  const overallRevenue = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const overallCount = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const overallAverage = overallCount > 0 ? overallRevenue / overallCount : 0;

  return weekdays.map((isoDay) => ({
    label: label(isoDay),
    revenue: buckets[isoDay].count > 0 ? buckets[isoDay].total / buckets[isoDay].count : 0,
    average: overallAverage,
  }));
}
