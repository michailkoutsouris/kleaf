import * as React from "react";

import { Button } from "@/components/ui/button";
import { Calendar, CALENDAR_START_MONTH, CalendarFooter, CalendarPopoverContent, calendarEndMonth } from "@/components/ui/calendar";
import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon } from "@/components/ui/phosphor-icons";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { useBusiness } from "@/context/BusinessContext";
import { businessTodayDate } from "@/lib/formats";
import { t } from "@/lib/i18n";

interface DateNavigatorProps {
  /** A day in the period shown (none until the view has one). */
  date: Date | undefined;
  /** The period's name (a day, a week, a month): it opens a calendar to jump to any day. */
  label: React.ReactNode;
  /** Steps a period back (-1) or on (1). */
  onStep: (direction: -1 | 1) => void;
  /** Goes to the period of the picked day; Today picks the business's today. */
  onDateChange: (date: Date) => void;
}

/**
 * The bar that moves a time view through its periods (the schedule, the
 * calendar, the week of shifts): back, Today, on, and the period's name,
 * which opens a calendar to jump to any day.
 */
export function DateNavigator({ date, label, onStep, onDateChange }: DateNavigatorProps) {
  const { timeZone } = useBusiness();
  const [open, setOpen] = React.useState(false);
  const pick = (day: Date | undefined) => {
    if (!day) return;
    onDateChange(day);
    setOpen(false);
  };
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Button type="button" variant="ghost" size="icon" onClick={() => onStep(-1)} aria-label={t("Previous")}>
        <CaretLeftIcon />
      </Button>
      <Button type="button" variant="outline" onClick={() => onDateChange(businessTodayDate(timeZone))}>
        {t("Today")}
      </Button>
      <Button type="button" variant="ghost" size="icon" onClick={() => onStep(1)} aria-label={t("Next")}>
        <CaretRightIcon />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" className="min-w-0 justify-start px-2 font-semibold">
            <CalendarBlankIcon />
            <span className="truncate" aria-live="polite">
              {label}
            </span>
          </Button>
        </PopoverTrigger>
        <CalendarPopoverContent align="start">
          <Calendar
            mode="single"
            captionLayout="dropdown"
            showOutsideDays={false}
            startMonth={CALENDAR_START_MONTH}
            endMonth={calendarEndMonth()}
            selected={date}
            onSelect={pick}
            defaultMonth={date}
          />
          <CalendarFooter onToday={() => pick(businessTodayDate(timeZone))} />
        </CalendarPopoverContent>
      </Popover>
    </div>
  );
}
