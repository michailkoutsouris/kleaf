import * as React from "react";
import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import type { DateRange } from "react-day-picker";

import { CalendarIcon } from "@/components/ui/phosphor-icons";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import type { CalendarProps } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { getLanguage, t } from "@/lib/i18n";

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
  const locale = getLanguage() === "el" ? el : enUS;

  const hasValue = Boolean(value.from || value.to);
  const selected: DateRange | undefined = hasValue
    ? { from: fromStr(value.from), to: fromStr(value.to) }
    : undefined;

  const part = (s?: string) => (s ? format(fromStr(s)!, "dd MMM yyyy", { locale }) : "…");
  const label = hasValue ? `${part(value.from)} – ${part(value.to)}` : placeholder || t("Date range");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn(
            "justify-start text-left font-normal",
            !hasValue && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
          <span className="truncate">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto overflow-hidden p-0" align={align}>
        <Calendar
          {...({
            mode: "range",
            numberOfMonths: 2,
            showOutsideDays: false,
            selected,
            onSelect: (range: DateRange | undefined) =>
              onChange({ from: toStr(range?.from), to: toStr(range?.to) }),
            defaultMonth: selected?.from,
            locale,
          } as CalendarProps)}
        />
        {hasValue ? (
          <div className="border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => {
                onChange({});
                setOpen(false);
              }}
            >
              {t("Clear")}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
