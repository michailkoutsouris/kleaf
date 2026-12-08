import * as React from "react";
import { addToRange, type DateRange } from "react-day-picker";

import { CalendarBlankIcon } from "@/components/ui/phosphor-icons";
import { Button } from "@/components/ui/button";
import { Calendar, CalendarFooter, CalendarPopoverContent } from "@/components/ui/calendar";
import type { CalendarProps } from "@/components/ui/calendar";
import { FieldTrigger } from "@/components/ui/field-trigger";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { businessTodayDate, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";

/** Value shape — "YYYY-MM-DD" strings so callers can store/serialize directly. */
export interface DateRangeValue {
  from?: string;
  to?: string;
}

const fromStr = (s?: string): Date | undefined =>
  s ? new Date(`${s}T00:00:00`) : undefined;
const toStr = (d?: Date): string | undefined =>
  d
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : undefined;

interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  placeholder?: string;
  className?: string;
  align?: "start" | "center" | "end";
}

/**
 * A native shadcn calendar range picker (Popover + two-month `mode="range"`
 * Calendar), replacing paired browser `<input type="date">`. Values are plain
 * "YYYY-MM-DD" strings.
 */
export function DateRangePicker({
  value,
  onChange,
  placeholder,
  className,
  align = "start",
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  // The first month shown; undefined until Today moves it, so it opens on the range's start.
  const [month, setMonth] = React.useState<Date | undefined>();

  const hasValue = Boolean(value.from || value.to);
  const selected: DateRange | undefined = hasValue
    ? { from: fromStr(value.from), to: fromStr(value.to) }
    : undefined;

  const part = (s?: string) => (s ? formatDate(fromStr(s), { dateStyle: "medium" }) : "…");
  const label = hasValue ? `${part(value.from)} – ${part(value.to)}` : placeholder || t("Date range");

  const emit = (range: DateRange | undefined) =>
    onChange({ from: toStr(range?.from), to: toStr(range?.to) });

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setMonth(undefined);
      }}
    >
      <PopoverTrigger asChild>
        <FieldTrigger icon={CalendarBlankIcon} placeholder={!hasValue} className={className}>
          <span className="truncate">{label}</span>
        </FieldTrigger>
      </PopoverTrigger>
      <CalendarPopoverContent align={align}>
        <Calendar
          {...({
            mode: "range",
            numberOfMonths: 2,
            showOutsideDays: false,
            selected,
            onSelect: emit,
            defaultMonth: selected?.from,
            month,
            onMonthChange: setMonth,
          } as CalendarProps)}
        />
        <CalendarFooter
          onToday={() => {
            // Today does what a click on today's day does (starts the range, or ends it),
            // and the pair of months turns so today is in the second one.
            const today = businessTodayDate();
            // A range with only an end is treated as started there; a click that would clear
            // the range (today to today already) keeps it on today instead.
            const base = selected && !selected.from ? { from: selected.to, to: undefined } : selected;
            emit(addToRange(today, base) ?? { from: today, to: today });
            setMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
          }}
        >
          {hasValue ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange({});
                setOpen(false);
              }}
            >
              {t("Clear")}
            </Button>
          ) : null}
        </CalendarFooter>
      </CalendarPopoverContent>
    </Popover>
  );
}
