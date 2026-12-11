import * as React from "react";
import { CaretDownIcon, CaretLeftIcon, CaretRightIcon } from "@/components/ui/phosphor-icons";
import { DayPicker, dateMatchModifiers, type Matcher } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { PopoverContent } from "@/components/ui/popover";
import { useBusiness } from "@/context/BusinessContext";
import { businessTodayDate, formatDate, weekStartsOn } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

/* The look lives in calendar.css (`.kleaf-cal*`, DESIGN.md "Pickers"): a compact
   head (the month and year as quiet text buttons, the arrows at its right),
   day cells the size of a control, today in the accent with a dot, the chosen
   day filled with the accent and a range washed between its ends.
   react-day-picker keeps the grid's keyboard navigation and its labels. */
function Calendar({ className, classNames, showOutsideDays = true, formatters, labels, components, ...props }: CalendarProps) {
  const { timeZone } = useBusiness();
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("kleaf-cal", className)}
      // Week start, month and day names follow the format locale (src/lib/formats.ts).
      weekStartsOn={weekStartsOn()}
      // Today is the business time zone's, whatever the computer's zone says.
      today={businessTodayDate(timeZone)}
      formatters={{
        formatCaption: (month) => formatDate(month, { month: "long", year: "numeric" }),
        formatMonthDropdown: (month) => formatDate(month, { month: "long" }),
        formatWeekdayName: (weekday) => formatDate(weekday, { weekday: "short" }),
        ...formatters,
      }}
      labels={{
        labelGrid: (month) => formatDate(month, { month: "long", year: "numeric" }),
        labelWeekday: (weekday) => formatDate(weekday, { weekday: "long" }),
        labelDayButton: (day, modifiers) => {
          const date = formatDate(day, { dateStyle: "full" });
          const named = modifiers.today ? t("Today, {{date}}", { date }) : date;
          return modifiers.selected ? t("{{date}}, selected", { date: named }) : named;
        },
        ...labels,
      }}
      classNames={{
        months: "kleaf-cal-months",
        month: "kleaf-cal-month",
        nav: "kleaf-cal-nav",
        button_previous: "kleaf-cal-nav-button",
        button_next: "kleaf-cal-nav-button",
        month_caption: "kleaf-cal-caption",
        caption_label: "kleaf-cal-caption-label",
        dropdowns: "kleaf-cal-dropdowns",
        dropdown_root: "kleaf-cal-dropdown-root",
        dropdown: "kleaf-cal-dropdown",
        month_grid: "kleaf-cal-grid",
        weekday: "kleaf-cal-weekday",
        day: "kleaf-cal-day",
        day_button: "kleaf-cal-day-button",
        range_start: "kleaf-cal-range-start",
        range_middle: "kleaf-cal-range-middle",
        range_end: "kleaf-cal-range-end",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ className: chevronClassName, orientation }) => {
          const Icon = orientation === "left" ? CaretLeftIcon : orientation === "right" ? CaretRightIcon : CaretDownIcon;
          return <Icon aria-hidden className={cn("h-4 w-4", chevronClassName)} />;
        },
        ...components,
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

/** The months a picker's month and year dropdowns offer: from 1900 to thirty years ahead (a lot's expiry, a lease's end). */
const CALENDAR_START_MONTH = new Date(1900, 0);
const calendarEndMonth = () => new Date(new Date().getFullYear() + 30, 11);

/** Whether the business's today can be picked under a calendar's `disabled` matcher. */
function canPickToday(today: Date, disabled?: Matcher | Matcher[]) {
  return !disabled || !dateMatchModifiers(today, disabled);
}

interface CalendarFooterProps {
  /** Picks (or jumps to) today. Disabled when today cannot be picked. A time-only picker has none. */
  onToday?: () => void;
  todayDisabled?: boolean;
  /** Empties an optional value; shown only while there is one. */
  onClear?: () => void;
}

const FOOTER_BUTTON = "h-7 rounded-[var(--radius-sm)] px-1.5 text-xs";

/** The bar under every picker's popover: Today at the start, Clear at the end, both alike. */
function CalendarFooter({ onToday, todayDisabled, onClear }: CalendarFooterProps) {
  if (!onToday && !onClear) return null;
  return (
    <div className="kleaf-cal-footer">
      {onToday ? (
        <Button type="button" variant="ghost" className={FOOTER_BUTTON} onClick={onToday} disabled={todayDisabled}>
          {t("Today")}
        </Button>
      ) : null}
      {onClear ? (
        <Button type="button" variant="ghost" className={cn(FOOTER_BUTTON, "ms-auto")} onClick={onClear}>
          {t("Clear")}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The popover a calendar picker opens in. It opens with focus on the chosen
 * day, or today (the grid's one tabbable day), so the arrow keys move through
 * days at once; the popover's own first-control focus would land on the month
 * arrows. (react-day-picker's autoFocus cannot do it inside a dialog: it runs
 * before the popover's focus scope and the dialog's takes focus back.)
 */
const CalendarPopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverContent>,
  React.ComponentPropsWithoutRef<typeof PopoverContent>
>(({ className, ...props }, ref) => (
  <PopoverContent
    ref={ref}
    className={cn("w-max min-w-[min(var(--radix-popover-trigger-width),calc(100vw-1rem))] overflow-x-auto p-0", className)}
    onOpenAutoFocus={(event) => {
      const day = (event.target as HTMLElement).querySelector<HTMLElement>(".kleaf-cal-day-button[tabindex='0']");
      if (!day) return;
      event.preventDefault();
      day.focus();
    }}
    {...props}
  />
));
CalendarPopoverContent.displayName = "CalendarPopoverContent";

export { Calendar, CalendarFooter, CalendarPopoverContent, CALENDAR_START_MONTH, calendarEndMonth, canPickToday };
