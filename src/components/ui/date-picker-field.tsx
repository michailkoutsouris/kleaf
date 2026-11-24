import * as React from "react";
import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import { CalendarIcon } from "@/components/ui/phosphor-icons";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import type { CalendarProps } from "@/components/ui/calendar";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { t, getLanguage } from "@/lib/i18n";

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
  /** Date display format (date-fns token). @default "dd MMMM yyyy" */
  displayFormat?: string;
  /** Disable the entire control. */
  disabled?: boolean;
  /** Extra className applied to the outermost wrapper. */
  className?: string;
  /** Extra className applied to the trigger button. */
  triggerClassName?: string;
  /** Button treatment for the trigger. Defaults to the universal outlined field. */
  buttonVariant?: ButtonProps["variant"];
  /** Optional custom trigger label while retaining the universal calendar picker. */
  triggerContent?: React.ReactNode;
  /** Show a required marker next to the label. */
  required?: boolean;
  /** Alignment of the popover panel. @default "center" */
  align?: "start" | "center" | "end";
  /** Predicate passed to Calendar to disable specific dates. */
  disabledDates?: (date: Date) => boolean;
  /** Additional CalendarProps forwarded to the inner Calendar. */
  calendarProps?: Partial<CalendarProps>;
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
    displayFormat = "dd MMMM yyyy",
    disabled = false,
    className,
    triggerClassName,
    buttonVariant = "outline",
    triggerContent,
    required = false,
    align = "center",
    disabledDates,
    calendarProps,
  } = props;

  const [open, setOpen] = React.useState(false);

  // Resolve the current locale
  const locale = getLanguage() === "el" ? el : enUS;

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

  const displayText = selectedDate
    ? format(selectedDate, displayFormat, { locale })
    : null;

  return (
    <Field className={className} data-disabled={disabled || undefined}>
      {label != null && (
        <FieldLabel>
          {label}
          {required && <span className="korvin-dialog-required"> *</span>}
        </FieldLabel>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant={buttonVariant}
            disabled={disabled}
            className={cn(
              "w-full justify-start text-left font-normal focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:border-ring",
              !selectedDate && "text-muted-foreground",
              triggerClassName,
            )}
          >
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
            {triggerContent ?? displayText ?? (placeholder || t("Pick a date"))}
          </Button>
        </PopoverTrigger>

        <PopoverContent
          className="w-auto overflow-hidden p-0"
          align={align}
        >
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
              locale,
              disabled: disabledDates,
              ...calendarProps,
            } as CalendarProps)}
          />
        </PopoverContent>
      </Popover>
    </Field>
  );
}

DatePickerField.displayName = "DatePickerField";

export { DatePickerField };
