import * as React from "react";
import { CalendarBlankIcon, ClockIcon } from "@/components/ui/phosphor-icons";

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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useBusiness } from "@/context/BusinessContext";
import { businessTodayDate, formatDate, parseDateTimeValue, toDateValue } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const pad = (n: number) => String(n).padStart(2, "0");

/** Row height (px). Options take it inline, so the scroll maths and the rows agree. */
const ITEM_H = 32;

/** The hour and minute a picker opens on, and the other column takes, before one is picked. */
const DEFAULT_HOUR = 9;
const DEFAULT_MINUTE = 0;

interface TimeColumnProps {
  label: string;
  values: number[];
  selected: number | null;
  onSelect: (value: number) => void;
  open: boolean;
  /** The value to open on when none is picked yet. @default 0 */
  fallback?: number;
}

/**
 * Infinite, wrap-around scrollable hour/minute column. The values are rendered
 * as many repeated copies; on scroll we silently jump by one full cycle when
 * nearing either end, so 59→00 (minutes) and 23→00 (hours) loop seamlessly.
 * The selected value is auto-centred on open and when picked.
 */
function TimeColumn({ label, values, selected, onSelect, open, fallback = 0 }: TimeColumnProps) {
  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const selectedRef = React.useRef(selected);
  selectedRef.current = selected;
  const centeredRef = React.useRef(false);

  const n = values.length;
  // Enough copies that resets are rare; centre band sits in the middle copy.
  const repeat = Math.max(7, Math.ceil(540 / n));
  const baseCopy = Math.floor(repeat / 2);
  const cycle = n * ITEM_H;
  const total = n * repeat * ITEM_H;

  const centerAbsIndex = React.useCallback(
    (absIndex: number, smooth = false) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const offset = (vp.clientHeight - ITEM_H) / 2;
      const top = absIndex * ITEM_H - offset;
      if (smooth) vp.scrollTo({ top, behavior: "smooth" });
      else vp.scrollTop = top;
    },
    [],
  );

  // Centre the selected value (in the middle copy) once — but only after the
  // viewport actually has a scrollable height. The column height is measured
  // after open (so it ends flush with the calendar), so a single rAF can fire
  // too early; instead we retry on the first resize that makes it scrollable.
  React.useEffect(() => {
    if (!open) {
      centeredRef.current = false;
      return;
    }
    const vp = viewportRef.current;
    if (!vp) return;
    const tryCenter = () => {
      if (centeredRef.current) return;
      if (vp.clientHeight > 0 && vp.scrollHeight > vp.clientHeight) {
        centerAbsIndex(baseCopy * n + (selectedRef.current ?? fallback));
        centeredRef.current = true;
      }
    };
    tryCenter();
    const raf = requestAnimationFrame(tryCenter);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(tryCenter);
      ro.observe(vp);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [open, baseCopy, n, centerAbsIndex, fallback]);

  // Seamless wrap + manual wheel. The picker lives in a portalled Popover inside
  // a Radix Dialog whose `react-remove-scroll` lock swallows native wheel events
  // on the portalled content — so we drive the scroll ourselves on `wheel` and
  // keep the position inside the safe middle band (jumping by one cycle at the
  // edges, which is invisible since every copy is identical → endless loop).
  React.useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    let raf = 0;
    const normalize = () => {
      const minTop = cycle;
      const maxTop = total - vp.clientHeight - cycle;
      if (vp.scrollTop < minTop) vp.scrollTop += cycle;
      else if (vp.scrollTop > maxTop) vp.scrollTop -= cycle;
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        normalize();
      });
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta =
        event.deltaMode === 1 ? event.deltaY * ITEM_H : event.deltaY;
      vp.scrollTop += delta;
      normalize();
    };
    vp.addEventListener("scroll", onScroll, { passive: true });
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      vp.removeEventListener("scroll", onScroll);
      vp.removeEventListener("wheel", onWheel);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [cycle, total]);

  const middle = baseCopy * n;
  // The column's one Tab stop: the chosen value, else the one it opens on.
  const current = selected ?? fallback;
  const typedRef = React.useRef({ text: "", at: 0 });

  // A listbox's keys: arrows (looping), Home/End and typed digits ("1","8" is 18)
  // move the choice within the middle copy; the choice follows, as a native spinner's does.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const at = values.indexOf(current);
    let next = -1;
    if (event.key === "ArrowDown") next = (at + 1) % n;
    else if (event.key === "ArrowUp") next = (at - 1 + n) % n;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = n - 1;
    else if (/^\d$/.test(event.key)) {
      const typed = typedRef.current;
      const now = Date.now();
      typed.text = now - typed.at < 1000 ? (typed.text + event.key).slice(-2) : event.key;
      typed.at = now;
      next = values.indexOf(Number(typed.text));
      if (next < 0) next = values.indexOf(Number(event.key));
    }
    if (next < 0) return;
    event.preventDefault();
    onSelect(values[next]);
    centerAbsIndex(middle + next);
    viewportRef.current
      ?.querySelector<HTMLElement>(`[data-index='${middle + next}']`)
      ?.focus({ preventScroll: true });
  };

  return (
    // Outer item stretches to the row height (= calendar height) so the column
    // ends flush with the calendar (no bottom "chin"); the inner scroller takes
    // a definite height via flex-1 + min-h-0 so native overflow actually scrolls.
    <div className="flex w-16 shrink-0 flex-col">
      <div
        ref={viewportRef}
        role="listbox"
        data-time-column=""
        aria-label={label}
        onKeyDown={onKeyDown}
        className="kleaf-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="flex flex-col px-1.5">
          {Array.from({ length: n * repeat }, (_, i) => {
            const value = values[i % n];
            const active = selected === value;
            // The middle copy is the listbox; the copies around it are the
            // loop's scenery, hidden from assistive tech and from Tab.
            const inMiddle = Math.floor(i / n) === baseCopy;
            return (
              <button
                key={i}
                type="button"
                role={inMiddle ? "option" : undefined}
                aria-selected={inMiddle ? active : undefined}
                aria-hidden={inMiddle ? undefined : true}
                tabIndex={inMiddle && value === current ? 0 : -1}
                data-active={active}
                data-value={value}
                data-index={i}
                style={{ height: ITEM_H }}
                onClick={() => {
                  onSelect(value);
                  centerAbsIndex(i, true);
                }}
                className={cn(
                  // Inset pill (not full column width) so the dividers between
                  // the calendar and the columns stay visible behind it.
                  "flex w-full shrink-0 items-center justify-center rounded-md text-sm font-normal transition-colors duration-fast ease-kleaf",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-fill-hover",
                )}
              >
                {pad(value)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface DateTimePickerFieldProps extends PickerFieldProps {
  /** "YYYY-MM-DDTHH:mm" (a date value and a time value joined by "T"), or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Placeholder shown when no value is selected. */
  placeholder?: string;
  /** How the chosen moment reads, in the format locale. @default { dateStyle: "medium", timeStyle: "short" } */
  displayFormat?: Intl.DateTimeFormatOptions;
  disabled?: boolean;
  /** Classes for the field around the picker (with a label). */
  className?: string;
  align?: "start" | "center" | "end";
  disabledDates?: (date: Date) => boolean;
  /** The trigger's id, so the label names it and a failed check can focus it. */
  id?: string;
  /** Names the trigger when no label is shown. */
  "aria-label"?: string;
  "aria-describedby"?: string;
  /** An optional moment: the footer gets Clear, which gives "". */
  clearable?: boolean;
}

/**
 * The date-time member of the picker family: a calendar plus two infinite-loop
 * scrollable columns for the hour (00–23) and minute (00–59), for a moment
 * stored as "YYYY-MM-DDTHH:mm". A day picked first takes 09:00.
 */
function DateTimePickerField({
  value,
  onChange,
  label,
  required,
  error,
  name,
  placeholder,
  displayFormat = { dateStyle: "medium", timeStyle: "short" },
  disabled = false,
  className,
  align = "start",
  disabledDates,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  clearable = false,
}: DateTimePickerFieldProps) {
  const { timeZone } = useBusiness();
  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();
  // The month shown; undefined until Today moves it, so it opens on the value's month.
  const [month, setMonth] = React.useState<Date | undefined>();
  // Until the calendar is measured: nine rows, about a six-week month.
  const [timeHeight, setTimeHeight] = React.useState(ITEM_H * 9);
  const observerRef = React.useRef<ResizeObserver | null>(null);
  const moment = parseDateTimeValue(value);

  const displayText = moment ? formatDate(moment, displayFormat) : null;
  const selectedHour = moment ? moment.getHours() : null;
  const selectedMinute = moment ? moment.getMinutes() : null;

  // Size the time columns to the calendar's height (it varies by month rows /
  // breakpoint) so they end flush with the calendar — no bottom "chin" — and so
  // the scrollers get a definite height (their own content can't dictate it). A
  // callback ref measures the moment the (portalled) calendar mounts and tracks
  // any later size change.
  const calendarRef = React.useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node) return;
    setTimeHeight(node.offsetHeight);
    if (typeof ResizeObserver === "undefined") return;
    observerRef.current = new ResizeObserver(() => setTimeHeight(node.offsetHeight));
    observerRef.current.observe(node);
  }, []);

  const emit = (day: Date, hour: number, minute: number) => onChange(`${toDateValue(day)}T${pad(hour)}:${pad(minute)}`);
  // A time picked before a day lands on the business's today.
  const day = moment ?? businessTodayDate(timeZone);

  const handleSelectDate = (picked: Date | undefined) => {
    if (!picked) return;
    emit(picked, selectedHour ?? DEFAULT_HOUR, selectedMinute ?? DEFAULT_MINUTE);
  };

  return (
    <PickerFrame label={label} required={required} error={error} name={name} id={id} disabled={disabled} className={className}>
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
            disabled={disabled}
            placeholder={!moment}
            // A label replaces a button's text as its name, so the chosen moment joins it.
            aria-label={ariaLabel && displayText ? `${ariaLabel}, ${displayText}` : ariaLabel}
            aria-invalid={error ? true : undefined}
            // A field label (htmlFor or aria-labelledby) also replaces the text, so the moment describes the trigger.
            aria-describedby={[describedBy, ariaLabel ? undefined : valueId].filter(Boolean).join(" ") || undefined}
          >
            <span id={valueId} className="truncate">
              {displayText ?? (placeholder || t("Pick date & time"))}
            </span>
          </FieldTrigger>
        </PopoverTrigger>

        <CalendarPopoverContent align={align}>
          <div className="flex items-start">
            <div ref={calendarRef} className="flex-1">
              <Calendar
                mode="single"
                captionLayout="dropdown"
                showOutsideDays={false}
                startMonth={CALENDAR_START_MONTH}
                endMonth={calendarEndMonth()}
                selected={moment}
                onSelect={handleSelectDate}
                defaultMonth={moment}
                month={month}
                onMonthChange={setMonth}
                disabled={disabledDates}
              />
            </div>
            <div
              style={{ height: timeHeight }}
              className="flex border-l border-border [&>*+*]:border-l [&>*+*]:border-border"
            >
              <TimeColumn
                label={t("Hour")}
                values={HOURS}
                selected={selectedHour}
                onSelect={(hour) => emit(day, hour, selectedMinute ?? DEFAULT_MINUTE)}
                open={open}
                fallback={DEFAULT_HOUR}
              />
              <TimeColumn
                label={t("Minute")}
                values={MINUTES}
                selected={selectedMinute}
                onSelect={(minute) => emit(day, selectedHour ?? DEFAULT_HOUR, minute)}
                open={open}
                fallback={DEFAULT_MINUTE}
              />
            </div>
          </div>
          <CalendarFooter
            onToday={() => {
              const today = businessTodayDate(timeZone);
              handleSelectDate(today);
              setMonth(today);
            }}
            todayDisabled={!canPickToday(businessTodayDate(timeZone), disabledDates)}
            onClear={
              clearable && moment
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

DateTimePickerField.displayName = "DateTimePickerField";

/** Seven rows of the time columns: the open time-only picker's height. */
const TIME_ONLY_H = ITEM_H * 7;

interface TimePickerFieldProps extends PickerFieldProps {
  /** "HH:mm", or "" for no time. */
  value: string;
  onChange: (value: string) => void;
  /** The trigger's id, so an outside label names it. */
  id?: string;
  /** Names the trigger when no label is shown (a time in a table row). */
  "aria-label"?: string;
  "aria-describedby"?: string;
  placeholder?: string;
  disabled?: boolean;
  /** An optional time: the picker gets Clear, which gives "". */
  clearable?: boolean;
  /** Classes for the field around the picker (with a label). */
  className?: string;
  align?: "start" | "center" | "end";
}

/**
 * The time-only member of the picker family: the date-time picker's hour and
 * minute columns in the same trigger and popover, for a time of day stored as
 * "HH:mm" (opening hours, a shift, a closure). Shows the time in the format locale.
 */
function TimePickerField({
  value,
  onChange,
  label,
  required,
  error,
  name,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  placeholder,
  disabled = false,
  clearable = false,
  className,
  align = "start",
}: TimePickerFieldProps) {
  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();
  const match = /^(\d{2}):(\d{2})/.exec(value);
  const hour = match ? Number(match[1]) : null;
  const minute = match ? Number(match[2]) : null;
  const emit = (h: number, m: number) => onChange(`${pad(h)}:${pad(m)}`);
  const shown = match ? formatDate(new Date(2000, 0, 1, hour ?? 0, minute ?? 0), { timeStyle: "short" }) : null;

  return (
    <PickerFrame label={label} required={required} error={error} name={name} id={id} disabled={disabled} className={className}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <FieldTrigger
            id={id}
            // A label replaces a button's text as its name, so the chosen time joins it.
            aria-label={ariaLabel && shown ? `${ariaLabel}, ${shown}` : ariaLabel}
            icon={ClockIcon}
            disabled={disabled}
            placeholder={!match}
            aria-invalid={error ? true : undefined}
            // A field label (htmlFor or aria-labelledby) replaces the text as the name, so the time describes it.
            aria-describedby={[describedBy, ariaLabel ? undefined : valueId].filter(Boolean).join(" ") || undefined}
          >
            <span id={valueId} className="truncate">
              {shown ?? (placeholder || t("Pick a time"))}
            </span>
          </FieldTrigger>
        </PopoverTrigger>
        <PopoverContent
          align={align}
          className="w-auto overflow-hidden p-0"
          // Focus lands on the chosen hour (or the default one), not the scroller's end.
          onOpenAutoFocus={(event) => {
            const column = (event.target as HTMLElement).querySelector("[data-time-column]");
            const target = column?.querySelector<HTMLElement>("button[tabindex='0']");
            if (!target) return;
            event.preventDefault();
            target.focus({ preventScroll: true });
          }}
        >
          <div style={{ height: TIME_ONLY_H }} className="flex [&>*+*]:border-l [&>*+*]:border-border">
            <TimeColumn
              label={t("Hour")}
              values={HOURS}
              selected={hour}
              onSelect={(h) => emit(h, minute ?? DEFAULT_MINUTE)}
              open={open}
              fallback={DEFAULT_HOUR}
            />
            <TimeColumn
              label={t("Minute")}
              values={MINUTES}
              selected={minute}
              onSelect={(m) => emit(hour ?? DEFAULT_HOUR, m)}
              open={open}
              fallback={DEFAULT_MINUTE}
            />
          </div>
          <CalendarFooter
            onClear={
              clearable && match
                ? () => {
                    onChange("");
                    setOpen(false);
                  }
                : undefined
            }
          />
        </PopoverContent>
      </Popover>
    </PickerFrame>
  );
}

TimePickerField.displayName = "TimePickerField";

export { DateTimePickerField, TimePickerField };
