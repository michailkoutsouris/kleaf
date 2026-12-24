// The named date ranges a filter or a report offers ("This week", "Last 7
// days"), each declared once. A range is business dates, both ends kept,
// counted from the business day; "Last N days" includes today, and a week is
// the calendar week from the locale's first day (calendarWeek).
import { addDays, addMonths, calendarWeek, dateInTimeZone } from "@/shared/business-dates";
import { DAY_HEADING, formatDate } from "./formats";
import { t } from "./i18n";

export interface DatePeriod {
  /** A translation key. */
  label: string;
  range: (today: string, weekStartsOn: number) => { from: string; to: string };
  /** A period of whole days ending today: how many (the metric tiles count their series by it). */
  days?: number;
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const lastDays = (label: string, days: number): DatePeriod & { days: number } => ({ label, days, range: (today) => ({ from: addDays(today, 1 - days), to: today }) });
const lastMonths = (label: string, months: number): DatePeriod => ({ label, range: (today) => ({ from: addMonths(today, -months), to: today }) });

export const DATE_PERIODS = {
  today: { label: "Today", days: 1, range: (today) => ({ from: today, to: today }) },
  week: {
    label: "This week",
    range: (today, weekStartsOn) => {
      const { start, end } = calendarWeek(today, weekStartsOn);
      return { from: start, to: addDays(end, -1) };
    },
  },
  month: { label: "This month", range: (today) => ({ from: monthStart(today), to: addDays(addMonths(monthStart(today), 1), -1) }) },
  lastMonth: { label: "Last month", range: (today) => ({ from: addMonths(monthStart(today), -1), to: addDays(monthStart(today), -1) }) },
  year: { label: "This year", range: (today) => ({ from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }) },
  lastYear: { label: "Last year", range: (today) => ({ from: `${Number(today.slice(0, 4)) - 1}-01-01`, to: `${Number(today.slice(0, 4)) - 1}-12-31` }) },
  "7d": lastDays("Last 7 days", 7),
  "30d": lastDays("Last 30 days", 30),
  "3m": lastMonths("Last 3 months", 3),
  "6m": lastMonths("Last 6 months", 6),
  "1y": lastMonths("Last 12 months", 12),
} satisfies Record<string, DatePeriod>;

/** A list's heading for a business day (YYYY-MM-DD): "Today", "Yesterday", else the day in full. */
export function businessDayTitle(day: string, timeZone: string): string {
  const today = dateInTimeZone(timeZone);
  if (day === today) return t("Today");
  if (day === addDays(today, -1)) return t("Yesterday");
  return formatDate(day, DAY_HEADING);
}
