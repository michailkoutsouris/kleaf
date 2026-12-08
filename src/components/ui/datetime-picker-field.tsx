import * as React from "react";
import { CalendarBlankIcon, ClockIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Calendar, CalendarFooter, CalendarPopoverContent, canPickToday } from "@/components/ui/calendar";
import type { CalendarProps } from "@/components/ui/calendar";
import { Field, FieldLabel } from "@/components/ui/field";
import { FieldTrigger } from "@/components/ui/field-trigger";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { businessTodayDate, formatDate } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const pad = (n: number) => String(n).padStart(2, "0");

/** Fixed row height (px) — must match the button height below for exact maths. */
const ITEM_H = 32;

const YEAR_RANGE_START = new Date(1900, 0);
const yearRangeEnd = () => new Date(new Date().getFullYear() + 5, 11);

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
                onClick={() => {
                  onSelect(value);
                  centerAbsIndex(i, true);
                }}
                className={cn(
                  // Inset pill (not full column width) so the dividers between
                  // the calendar and the columns stay visible behind it.
                  "flex h-8 w-full shrink-0 items-center justify-center rounded-md text-sm font-normal transition-colors duration-fast ease-kleaf",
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

interface DateTimePickerFieldProps {
  /** Visible label above the trigger. */
  label?: React.ReactNode;
  /** Placeholder shown when no value is selected. */
  placeholder?: string;
  /** How the chosen moment reads, in the format locale. @default { dateStyle: "medium", timeStyle: "short" } */
  displayFormat?: Intl.DateTimeFormatOptions;
  value: Date | undefined;
  onChange: (value: Date | undefined) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  align?: "start" | "center" | "end";
  disabledDates?: (date: Date) => boolean;
  /** Default hour:minute applied when a date/time is picked first. @default "09:00" */
  defaultTime?: string;
  /** The trigger's id, so the label names it and a failed check can focus it. */
  id?: string;
  /** Marks the trigger invalid; `describedBy` points it at the error text. */
  invalid?: boolean;
  describedBy?: string;
}

/**
 * Single-popover date + time picker: a calendar plus two infinite-loop scrollable
 * columns for the hour (00–23) and minute (00–59). Value is a `Date | undefined`.
 */
function DateTimePickerField({
  label,
  placeholder,
  displayFormat = { dateStyle: "medium", timeStyle: "short" },
  value,
  onChange,
  required = false,
  disabled = false,
  className,
  align = "start",
  disabledDates,
  defaultTime = "09:00",
  id,
  invalid,
  describedBy,
}: DateTimePickerFieldProps) {
  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();
  // The month shown; undefined until Today moves it, so it opens on the value's month.
  const [month, setMonth] = React.useState<Date | undefined>();
  const [timeHeight, setTimeHeight] = React.useState(288);
  const observerRef = React.useRef<ResizeObserver | null>(null);

  const selectedHour = value ? value.getHours() : null;
  const selectedMinute = value ? value.getMinutes() : null;
  const [defH, defM] = defaultTime.split(":").map(Number);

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

  const handleSelectDate = (day: Date | undefined) => {
    if (!day) return;
    const next = new Date(day);
    if (value) {
      next.setHours(value.getHours(), value.getMinutes(), 0, 0);
    } else {
      next.setHours(defH || 0, defM || 0, 0, 0);
    }
    onChange(next);
  };

  const handleSelectHour = (hour: number) => {
    const next = value ? new Date(value) : new Date();
    next.setHours(hour, value ? value.getMinutes() : defM || 0, 0, 0);
    onChange(next);
  };

  const handleSelectMinute = (minute: number) => {
    const next = value ? new Date(value) : new Date();
    next.setHours(value ? value.getHours() : defH || 0, minute, 0, 0);
    onChange(next);
  };

  return (
    <Field className={className} data-disabled={disabled || undefined}>
      {label != null && (
        <FieldLabel htmlFor={id}>
          {label}
          {required && <span className="kleaf-dialog-required"> *</span>}
        </FieldLabel>
      )}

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
            placeholder={!value}
            aria-invalid={invalid || undefined}
            // The label replaces the text as the name, so the chosen moment describes the trigger.
            aria-describedby={[describedBy, id ? valueId : undefined].filter(Boolean).join(" ") || undefined}
          >
            <span id={valueId} className="truncate">
              {value
                ? formatDate(value, displayFormat)
                : placeholder || t("Pick date & time")}
            </span>
          </FieldTrigger>
        </PopoverTrigger>

        <CalendarPopoverContent align={align}>
          <div className="flex items-start">
            <div ref={calendarRef} className="flex-1">
              <Calendar
                {...({
                  mode: "single",
                  captionLayout: "dropdown",
                  showOutsideDays: false,
                  startMonth: YEAR_RANGE_START,
                  endMonth: yearRangeEnd(),
                  selected: value,
                  onSelect: handleSelectDate,
                  defaultMonth: value,
                  month,
                  onMonthChange: setMonth,
                  disabled: disabledDates,
                } as CalendarProps)}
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
                onSelect={handleSelectHour}
                open={open}
              />
              <TimeColumn
                label={t("Minute")}
                values={MINUTES}
                selected={selectedMinute}
                onSelect={handleSelectMinute}
                open={open}
              />
            </div>
          </div>
          <CalendarFooter
            onToday={() => {
              const today = businessTodayDate();
              handleSelectDate(today);
              setMonth(today);
            }}
            todayDisabled={!canPickToday(disabledDates)}
          />
        </CalendarPopoverContent>
      </Popover>
    </Field>
  );
}

DateTimePickerField.displayName = "DateTimePickerField";

/** Seven rows of the time columns: the open time-only picker's height. */
const TIME_ONLY_H = ITEM_H * 7;

interface TimePickerFieldProps {
  /** "HH:mm", or "" for no time. */
  value: string;
  onChange: (value: string) => void;
  /** The trigger's id, so an outside label names it. */
  id?: string;
  /** Names the trigger when no label is shown (a time in a table row). */
  "aria-label"?: string;
  placeholder?: string;
  disabled?: boolean;
  /** An optional time: the picker gets Clear, which gives "". */
  clearable?: boolean;
  /** Hour:minute the other column takes when one is picked first. @default "09:00" */
  defaultTime?: string;
  invalid?: boolean;
  describedBy?: string;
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
  id,
  "aria-label": ariaLabel,
  placeholder,
  disabled = false,
  clearable = false,
  defaultTime = "09:00",
  invalid,
  describedBy,
  className,
  align = "start",
}: TimePickerFieldProps) {
  const [open, setOpen] = React.useState(false);
  const valueId = React.useId();
  const match = /^(\d{2}):(\d{2})/.exec(value);
  const hour = match ? Number(match[1]) : null;
  const minute = match ? Number(match[2]) : null;
  const [defH, defM] = defaultTime.split(":").map(Number);
  const emit = (h: number, m: number) => onChange(`${pad(h)}:${pad(m)}`);
  const shown = match ? formatDate(new Date(2000, 0, 1, hour ?? 0, minute ?? 0), { timeStyle: "short" }) : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldTrigger
          id={id}
          // A label replaces a button's text as its name, so the chosen time joins it.
          aria-label={ariaLabel && shown ? `${ariaLabel}, ${shown}` : ariaLabel}
          icon={ClockIcon}
          disabled={disabled}
          placeholder={!match}
          aria-invalid={invalid || undefined}
          // An outside label (htmlFor=id) replaces the text as the name, so the time describes it.
          aria-describedby={[describedBy, id && !ariaLabel ? valueId : undefined].filter(Boolean).join(" ") || undefined}
          className={className}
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
            onSelect={(h) => emit(h, minute ?? (defM || 0))}
            open={open}
            fallback={defH || 0}
          />
          <TimeColumn
            label={t("Minute")}
            values={MINUTES}
            selected={minute}
            onSelect={(m) => emit(hour ?? (defH || 0), m)}
            open={open}
            fallback={defM || 0}
          />
        </div>
        {clearable && match ? (
          <div className="kleaf-cal-footer" style={{ justifyContent: "flex-end" }}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange("");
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

TimePickerField.displayName = "TimePickerField";

export { DateTimePickerField, TimePickerField };
