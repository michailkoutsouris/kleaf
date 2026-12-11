import * as React from "react";
import { CalendarBlankIcon } from "@/components/ui/phosphor-icons";

import {
  Calendar,
  CALENDAR_START_MONTH,
  CalendarFooter,
  CalendarPopoverContent,
  calendarEndMonth,
  canPickToday,
} from "@/components/ui/calendar";
import { PickerFrame, type PickerFieldProps } from "@/components/ui/field";
import { FieldTrigger } from "@/components/ui/field-trigger";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { useBusiness } from "@/context/BusinessContext";
import { businessTodayDate, formatDate, parseDateValue, toDateValue } from "@/lib/formats";
import { t } from "@/lib/i18n";

interface DatePickerFieldProps extends PickerFieldProps {
  /** "YYYY-MM-DD", or "" for no date. */
  value: string;
  onChange: (date: string) => void;
  /** Placeholder text shown when no date is selected. */
  placeholder?: string;
  /** How the chosen date reads, in the format locale. @default { dateStyle: "long" } */
  displayFormat?: Intl.DateTimeFormatOptions;
  disabled?: boolean;
  /** Classes for the field around the picker (with a label). */
  className?: string;
  /** Alignment of the popover panel. @default "start" */
  align?: "start" | "center" | "end";
  /** Dates that cannot be picked. */
  disabledDates?: (date: Date) => boolean;
  /** The trigger's id, so a label names it and a failed check can focus it. */
  id?: string;
  /** Names the trigger when no label is shown (a date in a table row). */
  "aria-label"?: string;
  "aria-describedby"?: string;
  /** An optional date: the footer gets Clear, which gives "". */
  clearable?: boolean;
}

/** The date member of the picker family: a field trigger that opens a calendar, for a date stored as "YYYY-MM-DD". */
function DatePickerField({
  value,
  onChange,
  label,
  required,
  error,
  name,
  placeholder,
  displayFormat = { dateStyle: "long" },
  disabled = false,
  className,
  align = "start",
  disabledDates,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  clearable = false,
}: DatePickerFieldProps) {
  const { timeZone } = useBusiness();
  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();
  const selectedDate = parseDateValue(value);

  const pick = (day: Date | undefined) => {
    if (!day) return;
    onChange(toDateValue(day));
    setOpen(false);
  };

  const displayText = selectedDate ? formatDate(selectedDate, displayFormat) : null;

  return (
    <PickerFrame label={label} required={required} error={error} name={name} id={id} disabled={disabled} className={className}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <FieldTrigger
            id={id}
            icon={CalendarBlankIcon}
            disabled={disabled}
            placeholder={!selectedDate}
            // A label replaces a button's text as its name, so the chosen date joins it.
            aria-label={ariaLabel && displayText ? `${ariaLabel}, ${displayText}` : ariaLabel}
            aria-invalid={error ? true : undefined}
            // A field label (htmlFor or aria-labelledby) also replaces the text, so the date describes the trigger.
            aria-describedby={[describedBy, ariaLabel ? undefined : valueId].filter(Boolean).join(" ") || undefined}
          >
            <span id={valueId} className="truncate">
              {displayText ?? (placeholder || t("Pick a date"))}
            </span>
          </FieldTrigger>
        </PopoverTrigger>

        <CalendarPopoverContent align={align}>
          <Calendar
            mode="single"
            captionLayout="dropdown"
            showOutsideDays={false}
            startMonth={CALENDAR_START_MONTH}
            endMonth={calendarEndMonth()}
            selected={selectedDate}
            onSelect={pick}
            defaultMonth={selectedDate}
            disabled={disabledDates}
          />
          <CalendarFooter
            onToday={() => pick(businessTodayDate(timeZone))}
            todayDisabled={!canPickToday(businessTodayDate(timeZone), disabledDates)}
            onClear={
              clearable && selectedDate
                ? () => {
                    onChange("");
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

DatePickerField.displayName = "DatePickerField";

export { DatePickerField };
