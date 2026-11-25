import * as React from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "@/components/ui/phosphor-icons";
import { DayPicker, getDefaultClassNames } from "react-day-picker";
import type { DayButton as DayButtonType } from "react-day-picker";

import { businessTodayDate, formatDate, weekStartsOn } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";

/* ------------------------------------------------------------------ */
/*  CSS variable –– used for day-cell sizing throughout                */
/* ------------------------------------------------------------------ */
const CELL = "2rem"; // 32 px — compact but touch-friendly

export type CalendarProps = React.ComponentProps<typeof DayPicker> & {
  buttonVariant?: React.ComponentProps<typeof Button>["variant"];
};

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "label",
  buttonVariant = "ghost",
  formatters,
  labels,
  components,
  ...props
}: CalendarProps) {
  const defaultClassNames = getDefaultClassNames();

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("group/calendar bg-card p-3", className)}
      captionLayout={captionLayout}
      // Week start, month and day names follow the format locale (src/lib/formats.ts).
      weekStartsOn={weekStartsOn()}
      // Today is the business time zone's, whatever the computer's zone says.
      today={businessTodayDate()}
      formatters={{
        formatCaption: (month) => formatDate(month, { month: "long", year: "numeric" }),
        formatMonthDropdown: (month) => formatDate(month, { month: "short" }),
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
        root: cn("w-fit", defaultClassNames.root),
        months: cn(
          "relative flex flex-col gap-4 md:flex-row",
          defaultClassNames.months,
        ),
        month: cn(
          "flex w-full flex-col gap-4",
          defaultClassNames.month,
        ),
        nav: cn(
          "absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1",
          defaultClassNames.nav,
        ),
        button_previous: cn(
          buttonVariants({ variant: buttonVariant }),
          "h-8 w-8 p-0 select-none aria-disabled:opacity-50",
          "focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:border-ring",
          defaultClassNames.button_previous,
        ),
        button_next: cn(
          buttonVariants({ variant: buttonVariant }),
          "h-8 w-8 p-0 select-none aria-disabled:opacity-50",
          "focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:border-ring",
          defaultClassNames.button_next,
        ),
        month_caption: cn(
          "flex h-8 w-full items-center justify-center px-8",
          defaultClassNames.month_caption,
        ),
        dropdowns: cn(
          "flex h-8 w-full items-center justify-center gap-1.5 text-sm font-medium",
          defaultClassNames.dropdowns,
        ),
        dropdown_root: cn(
          "relative rounded-md border border-input bg-input shadow-sm",
          "focus-within:border-ring focus-within:ring-0",
          defaultClassNames.dropdown_root,
        ),
        dropdown: cn(
          "absolute inset-0 cursor-pointer opacity-0",
          defaultClassNames.dropdown,
        ),
        caption_label: cn(
          "font-medium select-none",
          captionLayout === "label"
            ? "text-sm"
            : "flex h-8 items-center gap-1 rounded-md pr-1 pl-2 text-sm [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-muted-foreground",
          defaultClassNames.caption_label,
        ),
        table: "w-full border-collapse",
        weekdays: cn("flex", defaultClassNames.weekdays),
        weekday: cn(
          "flex-1 rounded-md text-[0.8rem] font-normal text-muted-foreground select-none",
          defaultClassNames.weekday,
        ),
        week: cn("mt-2 flex w-full", defaultClassNames.week),
        week_number_header: cn(
          `w-[${CELL}] select-none`,
          defaultClassNames.week_number_header,
        ),
        week_number: cn(
          "text-[0.8rem] text-muted-foreground select-none",
          defaultClassNames.week_number,
        ),
        day: cn(
          "group/day relative aspect-square h-full w-full p-0 text-center select-none",
          "[&:last-child[data-selected=true]_button]:rounded-r-md",
          props.showWeekNumber
            ? "[&:nth-child(2)[data-selected=true]_button]:rounded-l-md"
            : "[&:first-child[data-selected=true]_button]:rounded-l-md",
          defaultClassNames.day,
        ),
        range_start: cn(
          "rounded-l-md bg-accent",
          defaultClassNames.range_start,
        ),
        range_middle: cn(
          "rounded-none",
          defaultClassNames.range_middle,
        ),
        range_end: cn(
          "rounded-r-md bg-accent",
          defaultClassNames.range_end,
        ),
        today: cn(
          "rounded-md bg-secondary text-foreground data-[selected=true]:rounded-none",
          defaultClassNames.today,
        ),
        outside: cn(
          "text-muted-foreground aria-selected:text-muted-foreground",
          defaultClassNames.outside,
        ),
        disabled: cn(
          "text-muted-foreground opacity-50",
          defaultClassNames.disabled,
        ),
        hidden: cn("invisible", defaultClassNames.hidden),
        ...classNames,
      }}
      components={{
        Root: ({ className: rootClassName, rootRef, ...rootProps }) => {
          return (
            <div
              data-slot="calendar"
              ref={rootRef}
              className={cn(rootClassName)}
              {...rootProps}
            />
          );
        },
        Chevron: ({
          className: chevronClassName,
          orientation,
          ...chevronProps
        }) => {
          if (orientation === "left") {
            return (
              <ChevronLeft
                className={cn("h-4 w-4", chevronClassName)}
                {...chevronProps}
              />
            );
          }
          if (orientation === "right") {
            return (
              <ChevronRight
                className={cn("h-4 w-4", chevronClassName)}
                {...chevronProps}
              />
            );
          }
          return (
            <ChevronDown
              className={cn("h-4 w-4", chevronClassName)}
              {...chevronProps}
            />
          );
        },
        DayButton: CalendarDayButton,
        WeekNumber: ({ children, ...wnProps }) => {
          return (
            <td {...wnProps}>
              <div
                className={`flex h-[${CELL}] w-[${CELL}] items-center justify-center text-center`}
              >
                {children}
              </div>
            </td>
          );
        },
        ...components,
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

/* ------------------------------------------------------------------ */
/*  DayButton sub-component                                            */
/* ------------------------------------------------------------------ */

function CalendarDayButton({
  className,
  day,
  modifiers,
  ...props
}: React.ComponentProps<typeof DayButtonType>) {
  const defaultClassNames = getDefaultClassNames();

  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);

  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon-sm"
      data-day={formatDate(day.date)}
      data-selected-single={
        modifiers.selected &&
        !modifiers.range_start &&
        !modifiers.range_end &&
        !modifiers.range_middle
      }
      data-range-start={modifiers.range_start}
      data-range-end={modifiers.range_end}
      data-range-middle={modifiers.range_middle}
      className={cn(
        "flex aspect-square w-full flex-col gap-1 leading-none font-normal",
        /* focus — brand rule: border-only, no glow ring */
        "focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:border-ring",
        /* focused day (keyboard nav) */
        "group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:border-ring",
        /* selected single */
        "data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground",
        /* range start */
        "data-[range-start=true]:rounded-md data-[range-start=true]:rounded-l-md data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground",
        /* range middle */
        "data-[range-middle=true]:rounded-none data-[range-middle=true]:bg-accent data-[range-middle=true]:text-accent-foreground",
        /* range end */
        "data-[range-end=true]:rounded-md data-[range-end=true]:rounded-r-md data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground",
        /* child spans (e.g. event dots) */
        "[&>span]:text-xs [&>span]:opacity-70",
        defaultClassNames.day,
        className,
      )}
      {...props}
    />
  );
}
CalendarDayButton.displayName = "CalendarDayButton";

export { Calendar };
