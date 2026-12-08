import * as React from "react";
import { CalendarBlankIcon } from "@/components/ui/phosphor-icons";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Calendar, CalendarFooter, CalendarPopoverContent, canPickToday } from "@/components/ui/calendar";
import type { CalendarProps } from "@/components/ui/calendar";
import { Field, FieldLabel } from "@/components/ui/field";
import { FieldTrigger } from "@/components/ui/field-trigger";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { businessTodayDate, formatDate } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Build a timezone-safe Date from a "YYYY-MM-DD" string. */
const dateFromString = (value: string): Date =>
  new Date(`${value}T00:00:00`);

/** Format a Date back to "YYYY-MM-DD". */
const dateToString = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const YEAR_RANGE_START = new Date(1900, 0);
const yearRangeEnd = () => new Date(new Date().getFullYear() + 5, 11);

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

interface DatePickerFieldBaseProps {
  /** Visible label rendered above the trigger. */
  label?: React.ReactNode;
  /** Placeholder text shown when no date is selected. */
  placeholder?: string;
  /** How the chosen date reads, in the format locale. @default { dateStyle: "long" } */
  displayFormat?: Intl.DateTimeFormatOptions;
  /** Disable the entire control. */
  disabled?: boolean;
  /** Extra className applied to the outermost wrapper. */
  className?: string;
  /** Extra className applied to the trigger button. */
  triggerClassName?: string;
  /** A plain button in place of the field trigger, for a date bar (the schedule's). Unset: the field trigger every form uses. */
  buttonVariant?: ButtonProps["variant"];
  /** Optional custom trigger label while retaining the universal calendar picker. */
  triggerContent?: React.ReactNode;
  /** Show a required marker next to the label. */
  required?: boolean;
  /** Alignment of the popover panel. @default "start" */
  align?: "start" | "center" | "end";
  /** Predicate passed to Calendar to disable specific dates. */
  disabledDates?: (date: Date) => boolean;
  /** Additional CalendarProps forwarded to the inner Calendar. */
  calendarProps?: Partial<CalendarProps>;
  /** The trigger's id, so an outside label names it and a failed check can focus it. */
  id?: string;
  /** Names the trigger when no label is shown (a date in a table row). */
  "aria-label"?: string;
  /** Marks the trigger invalid; `describedBy` points it at the error text. */
  invalid?: boolean;
  describedBy?: string;
  /** An optional date: the footer gets Clear, which empties the value. */
  clearable?: boolean;
}

/**
 * When the consumer stores the value as a **Date | undefined**
 * (e.g. BookingDialog check-in / check-out).
 */
interface DatePickerFieldDateValue extends DatePickerFieldBaseProps {
  /** `"date"` mode — value is `Date | undefined`. */
  valueType?: "date";
  value: Date | undefined;
  onChange: (date: Date | undefined) => void;
}

/**
 * When the consumer stores the value as a **string** ("YYYY-MM-DD")
 * (e.g. BillDialog, SaleDialog, PurchaseOrderDialog).
 */
interface DatePickerFieldStringValue extends DatePickerFieldBaseProps {
  /** `"string"` mode — value is a "YYYY-MM-DD" string. */
  valueType: "string";
  value: string;
  onChange: (date: string) => void;
}

type DatePickerFieldProps =
  | DatePickerFieldDateValue
  | DatePickerFieldStringValue;

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

function DatePickerField(props: DatePickerFieldProps) {
  const {
    label,
    placeholder,
    displayFormat = { dateStyle: "long" },
    disabled = false,
    className,
    triggerClassName,
    buttonVariant,
    triggerContent,
    required = false,
    align = "start",
    disabledDates,
    calendarProps,
    id,
    "aria-label": ariaLabel,
    invalid,
    describedBy,
    clearable = false,
  } = props;

  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();

  // Normalise value → Date | undefined regardless of mode
  const selectedDate: Date | undefined =
    props.valueType === "string"
      ? props.value
        ? dateFromString(props.value)
        : undefined
      : props.value;

  const handleSelect = (day: Date | undefined) => {
    if (!day) return;

    if (props.valueType === "string") {
      props.onChange(dateToString(day));
    } else {
      props.onChange(day);
    }

    setOpen(false);
  };

  const clear = () => {
    if (props.valueType === "string") props.onChange("");
    else props.onChange(undefined);
    setOpen(false);
  };

  const displayText = selectedDate
    ? formatDate(selectedDate, displayFormat)
    : null;

  const triggerProps = {
    id,
    // A label replaces a button's text as its name, so the chosen date joins it.
    "aria-label": ariaLabel && displayText ? `${ariaLabel}, ${displayText}` : ariaLabel,
    "aria-invalid": invalid || undefined,
    // An outside label (htmlFor=id) also replaces the text, so the date describes the trigger.
    "aria-describedby": [describedBy, id && !ariaLabel ? valueId : undefined].filter(Boolean).join(" ") || undefined,
  };

  return (
    <Field className={className} data-disabled={disabled || undefined}>
      {label != null && (
        <FieldLabel htmlFor={id}>
          {label}
          {required && <span className="kleaf-dialog-required"> *</span>}
        </FieldLabel>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {buttonVariant ? (
            <Button
              {...triggerProps}
              type="button"
              variant={buttonVariant}
              disabled={disabled}
              className={cn("w-full justify-start text-left font-normal", triggerClassName)}
            >
              <CalendarBlankIcon className="mr-2 h-4 w-4 shrink-0" />
              <span id={valueId}>{triggerContent ?? displayText ?? (placeholder || t("Pick a date"))}</span>
            </Button>
          ) : (
            <FieldTrigger
              {...triggerProps}
              icon={CalendarBlankIcon}
              disabled={disabled}
              placeholder={!selectedDate}
              className={triggerClassName}
            >
              <span id={valueId} className="truncate">
                {triggerContent ?? displayText ?? (placeholder || t("Pick a date"))}
              </span>
            </FieldTrigger>
          )}
        </PopoverTrigger>

        <CalendarPopoverContent align={align}>
          <Calendar
            {...({
              mode: "single",
              captionLayout: "dropdown",
              showOutsideDays: false,
              startMonth: YEAR_RANGE_START,
              endMonth: yearRangeEnd(),
              selected: selectedDate,
              onSelect: handleSelect,
              defaultMonth: selectedDate,
              disabled: disabledDates,
              ...calendarProps,
            } as CalendarProps)}
          />
          <CalendarFooter
            onToday={() => handleSelect(businessTodayDate())}
            todayDisabled={!canPickToday(calendarProps?.disabled ?? disabledDates)}
          >
            {clearable && selectedDate ? (
              <Button type="button" variant="ghost" size="sm" onClick={clear}>
                {t("Clear")}
              </Button>
            ) : null}
          </CalendarFooter>
        </CalendarPopoverContent>
      </Popover>
    </Field>
  );
}

DatePickerField.displayName = "DatePickerField";

export { DatePickerField };
