import * as React from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "@/components/ui/phosphor-icons";
import { DayPicker, dateMatchModifiers, type Matcher } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { PopoverContent } from "@/components/ui/popover";
import { businessTodayDate, formatDate, weekStartsOn } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

/* The look lives in index.css (`.korvin-cal*`, DESIGN.md "Pickers"): a compact
   head (the month and year as quiet text buttons, the arrows at its right),
   day cells the size of a control, today in the accent with a dot, the chosen
   day filled with the accent and a range washed between its ends.
   react-day-picker keeps the grid's keyboard navigation and its labels. */
function Calendar({ className, classNames, showOutsideDays = true, formatters, labels, components, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("korvin-cal", className)}
      // Week start, month and day names follow the format locale (src/lib/formats.ts).
      weekStartsOn={weekStartsOn()}
      // Today is the business time zone's, whatever the computer's zone says.
      today={businessTodayDate()}
      formatters={{
        formatCaption: (month) => formatDate(month, { month: "long", year: "numeric" }),
        formatMonthDropdown: (month) => formatDate(month, { month: "long" }),
        formatWeekdayName: (weekday) => formatDate(weekday, { weekday: "short" }),
        ...formatters,
      }}
      labels={{
        labelGrid: (month) => formatDate(month, { month: "long", year: "numeric" }),
        labelWeekday: (weekday) => formatDate(weekday, { weekday: "long" }),
        labelDayButton: (day, modifiers) =>
          `${modifiers.today ? "Today, " : ""}${formatDate(day, { dateStyle: "full" })}${modifiers.selected ? ", selected" : ""}`,
        ...labels,
      }}
      classNames={{
        months: "korvin-cal-months",
        month: "korvin-cal-month",
        nav: "korvin-cal-nav",
        button_previous: "korvin-cal-nav-button",
        button_next: "korvin-cal-nav-button",
        month_caption: "korvin-cal-caption",
        caption_label: "korvin-cal-caption-label",
        dropdowns: "korvin-cal-dropdowns",
        dropdown_root: "korvin-cal-dropdown-root",
        dropdown: "korvin-cal-dropdown",
        month_grid: "korvin-cal-grid",
        weekday: "korvin-cal-weekday",
        day: "korvin-cal-day",
        day_button: "korvin-cal-day-button",
        range_start: "korvin-cal-range-start",
        range_middle: "korvin-cal-range-middle",
        range_end: "korvin-cal-range-end",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ className: chevronClassName, orientation }) => {
          const Icon = orientation === "left" ? ChevronLeft : orientation === "right" ? ChevronRight : ChevronDown;
          return <Icon aria-hidden className={cn("h-4 w-4", chevronClassName)} />;
        },
        ...components,
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

/** Whether the business's today can be picked under a calendar's `disabled` matcher. */
function canPickToday(disabled?: Matcher | Matcher[]) {
  return !disabled || !dateMatchModifiers(businessTodayDate(), disabled);
}

interface CalendarFooterProps {
  /** Picks (or jumps to) today. Disabled when today cannot be picked. */
  onToday: () => void;
  todayDisabled?: boolean;
  /** Further actions at the trailing end (Clear). */
  children?: React.ReactNode;
}

/** The bar under every calendar picker: Today, always there, then any further action. */
function CalendarFooter({ onToday, todayDisabled, children }: CalendarFooterProps) {
  return (
    <div className="korvin-cal-footer">
      <Button type="button" variant="ghost" className="h-7 rounded-[var(--radius-sm)] px-1.5 text-xs" onClick={onToday} disabled={todayDisabled}>
        {t("Today")}
      </Button>
      {children}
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
      const day = (event.target as HTMLElement).querySelector<HTMLElement>(".korvin-cal-day-button[tabindex='0']");
      if (!day) return;
      event.preventDefault();
      day.focus();
    }}
    {...props}
  />
));
CalendarPopoverContent.displayName = "CalendarPopoverContent";

export { Calendar, CalendarFooter, CalendarPopoverContent, canPickToday };
