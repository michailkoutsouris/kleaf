import type { ReactNode } from "react";

import { DateRangePicker, type DateRangeValue } from "@/components/ui/date-range-picker";
import { Toggle } from "@/components/ui/toggle";
import { useBusiness } from "@/context/BusinessContext";
import { DATE_PERIODS } from "@/lib/date-periods";
import { businessToday, weekStartsOn } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const PERIODS = (["today", "week", "month", "lastMonth", "year", "lastYear"] as const).map((key) => DATE_PERIODS[key]);

/** The span a report covers: a date range, or one of the usual periods in a click, counted from the business day. */
export function PeriodPicker({
  value,
  onChange,
  until,
  allTime = false,
  className,
  children,
}: {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  /** The last day a period reaches: an account closes today, not at the end of the year. */
  until?: string;
  /** Offers All time: neither day. */
  allTime?: boolean;
  className?: string;
  /** What else sits in the row, after the periods. */
  children?: ReactNode;
}) {
  const today = businessToday(useBusiness().timeZone);
  const periods: Array<{ label: string; range: DateRangeValue }> = PERIODS.map(({ label, range }) => {
    const { from, to } = range(today, weekStartsOn());
    return { label, range: { from, to: until && until < to ? until : to } };
  });
  if (allTime) periods.push({ label: "All time", range: {} });
  // Two periods can be the same days (on 1 January, today and this year): only the first shows as picked.
  const picked = periods.find(({ range }) => range.from === value.from && range.to === value.to);

  return (
    <div className={cn("flex flex-wrap items-end gap-x-3 gap-y-2", className)}>
      <DateRangePicker label={t("Date range")} className="w-64" value={value} onChange={onChange} />
      <div role="group" aria-label={t("Date range")} className="flex flex-wrap items-center gap-1">
        {periods.map((period) => (
          <Toggle key={period.label} size="sm" pressed={period === picked} onClick={() => onChange(period.range)}>
            {t(period.label)}
          </Toggle>
        ))}
      </div>
      {children}
    </div>
  );
}
