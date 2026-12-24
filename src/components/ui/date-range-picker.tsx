import * as React from "react";
import { addToRange, type DateRange } from "react-day-picker";

import { CalendarBlankIcon } from "@/components/ui/phosphor-icons";
import { Calendar, CalendarFooter, CalendarPopoverContent } from "@/components/ui/calendar";
import { PickerFrame, type PickerFieldProps } from "@/components/ui/field";
import { FieldTrigger } from "@/components/ui/field-trigger";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { useBusiness } from "@/context/BusinessContext";
import { RECORD_DATE, businessTodayDate, formatDate, parseDateValue, toDateValue } from "@/lib/formats";
import { t } from "@/lib/i18n";

/** Two date values ("YYYY-MM-DD"), either missing while the range is half picked. */
export interface DateRangeValue {
  from?: string;
  to?: string;
}

interface DateRangePickerProps extends PickerFieldProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  placeholder?: string;
  /** The footer gets Clear, which empties the range. */
  clearable?: boolean;
  id?: string;
  /** Classes for the field around the picker (with a label). */
  className?: string;
  align?: "start" | "center" | "end";
}

/** The range member of the picker family: a two-month calendar for a span of date values. */
export function DateRangePicker({
  value,
  onChange,
  label,
  required,
  error,
  name,
  placeholder,
  clearable = false,
  id,
  className,
  align = "start",
}: DateRangePickerProps) {
  const { timeZone } = useBusiness();
  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();
  // The first month shown; undefined until Today moves it, so it opens on the range's start.
  const [month, setMonth] = React.useState<Date | undefined>();

  const hasValue = Boolean(value.from || value.to);
  const selected: DateRange | undefined = hasValue
    ? { from: parseDateValue(value.from), to: parseDateValue(value.to) }
    : undefined;

  const part = (s?: string) => {
    const date = parseDateValue(s);
    return date ? formatDate(date, RECORD_DATE) : "…";
  };
  const text = hasValue ? `${part(value.from)} – ${part(value.to)}` : placeholder || t("Date range");

  const emit = (range: DateRange | undefined) =>
    onChange({
      from: range?.from ? toDateValue(range.from) : undefined,
      to: range?.to ? toDateValue(range.to) : undefined,
    });

  return (
    <PickerFrame label={label} required={required} error={error} name={name} id={id} className={className}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setMonth(undefined);
        }}
      >
        <PopoverTrigger asChild>
          <FieldTrigger
            id={id}
            icon={CalendarBlankIcon}
            placeholder={!hasValue}
            aria-invalid={error ? true : undefined}
            // A field label replaces a button's text as its name, so the range describes the trigger.
            aria-describedby={valueId}
          >
            <span id={valueId} className="truncate">
              {text}
            </span>
          </FieldTrigger>
        </PopoverTrigger>
        <CalendarPopoverContent align={align}>
          <Calendar
            mode="range"
            numberOfMonths={2}
            showOutsideDays={false}
            selected={selected}
            onSelect={emit}
            defaultMonth={selected?.from}
            month={month}
            onMonthChange={setMonth}
          />
          <CalendarFooter
            onToday={() => {
              // Today does what a click on today's day does (starts the range, or ends it),
              // and the pair of months turns so today is in the second one.
              const today = businessTodayDate(timeZone);
              // A range with only an end is treated as started there; a click that would clear
              // the range (today to today already) keeps it on today instead.
              const base = selected && !selected.from ? { from: selected.to, to: undefined } : selected;
              emit(addToRange(today, base) ?? { from: today, to: today });
              setMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
            }}
            onClear={
              clearable && hasValue
                ? () => {
                    onChange({});
                    setOpen(false);
                  }
                : undefined
            }
          />
        </CalendarPopoverContent>
      </Popover>
    </PickerFrame>
  );
}
