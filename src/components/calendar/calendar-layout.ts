// The calendar's column and row sizing: the person drags a divider to resize a
// day column or a row (double-click fits it to its events), and each view
// remembers its own sizes on this computer.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { formatISO } from "date-fns";

import type { CalendarView } from "@/components/calendar/calendar-shared";
import type { CalendarEventRecord } from "@/lib/calendar-events";
import { weekStartsOn } from "@/lib/formats";
import { t } from "@/lib/i18n";

export type CalendarLayoutOverrides = {
  cols: Record<string, number>;
  rows: Record<string, number>;
};

const EMPTY_CALENDAR_LAYOUT_OVERRIDES: CalendarLayoutOverrides = {
  cols: {},
  rows: {},
};

const CALENDAR_LAYOUT_STORAGE_KEY = "kleaf_operations_calendar_layout_v1";
const CALENDAR_LAYOUT_COL_MIN_PX = 80;
const CALENDAR_LAYOUT_COL_MAX_PX = 4000;
const CALENDAR_LAYOUT_ROW_MIN_PX = 28;
const CALENDAR_LAYOUT_ROW_MAX_PX = 2000;

function clampLayoutValue(value: number, axis: keyof CalendarLayoutOverrides) {
  if (!Number.isFinite(value)) {
    return null;
  }
  const min =
    axis === "cols" ? CALENDAR_LAYOUT_COL_MIN_PX : CALENDAR_LAYOUT_ROW_MIN_PX;
  const max =
    axis === "cols" ? CALENDAR_LAYOUT_COL_MAX_PX : CALENDAR_LAYOUT_ROW_MAX_PX;
  return Math.round(clampNumber(value, min, max));
}

function getCalendarLayoutStorageKey(view: CalendarView) {
  return `${CALENDAR_LAYOUT_STORAGE_KEY}:${view}`;
}

function isFiniteRecord(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== "object") {
    return false;
  }
  return Object.values(value as Record<string, unknown>).every(
    (entry) => typeof entry === "number" && Number.isFinite(entry),
  );
}

function readStoredCalendarLayout(storageKey: string): CalendarLayoutOverrides {
  if (typeof window === "undefined") {
    return EMPTY_CALENDAR_LAYOUT_OVERRIDES;
  }

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return EMPTY_CALENDAR_LAYOUT_OVERRIDES;
    }
    const parsed = JSON.parse(raw) as Partial<CalendarLayoutOverrides> | null;
    if (!parsed || typeof parsed !== "object") {
      return EMPTY_CALENDAR_LAYOUT_OVERRIDES;
    }
    const cols = isFiniteRecord(parsed.cols) ? parsed.cols : {};
    const rows = isFiniteRecord(parsed.rows) ? parsed.rows : {};
    return { cols, rows };
  } catch {
    return EMPTY_CALENDAR_LAYOUT_OVERRIDES;
  }
}

function persistCalendarLayout(
  storageKey: string,
  overrides: CalendarLayoutOverrides,
) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (
      Object.keys(overrides.cols).length === 0 &&
      Object.keys(overrides.rows).length === 0
    ) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(storageKey, JSON.stringify(overrides));
  } catch {
    // Storage can be unavailable in private browsing or locked-down embeds.
  }
}
const CALENDAR_EVENT_MIN_WIDTH = 220;
// Allow events to grow as wide as their title needs; the calendar shell
// supplies horizontal scroll so long titles stay fully visible by default.
const CALENDAR_EVENT_MAX_WIDTH = 1600;
const CALENDAR_COLUMN_MIN_WIDTH = 240;
const CALENDAR_COLUMN_MAX_WIDTH = 16000;
const CALENDAR_EVENT_FALLBACK_TEXT_PX = 7.6;
const CALENDAR_EVENT_INLINE_PADDING = 96;
const CALENDAR_EVENT_GAP = 8;
const CALENDAR_EVENT_OUTER_PADDING = 48;
// A half-hour slot at rest (1.75rem in calendar.css).
const CALENDAR_BASE_SLOT_HEIGHT = 28;
function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

let calendarMeasureCanvas: HTMLCanvasElement | null = null;
let calendarMeasureContext: CanvasRenderingContext2D | null = null;
let calendarMeasureContextFailed = false;
const calendarTextWidthCache = new Map<string, number>();

function getCalendarMeasureContext(): CanvasRenderingContext2D | null {
  if (calendarMeasureContextFailed) {
    return null;
  }
  if (calendarMeasureContext) {
    return calendarMeasureContext;
  }
  if (typeof document === "undefined") {
    return null;
  }
  try {
    if (!calendarMeasureCanvas) {
      calendarMeasureCanvas = document.createElement("canvas");
    }
    const ctx = calendarMeasureCanvas.getContext("2d");
    if (!ctx) {
      calendarMeasureContextFailed = true;
      return null;
    }
    // The rendered event font (calendar.css, .fc-h-event/.fc-v-event): 0.75rem,
    // medium weight, the body family, read from the tokens so it cannot drift.
    const tokens = getComputedStyle(document.documentElement);
    const weight = tokens.getPropertyValue("--font-weight-medium").trim() || "500";
    const family = tokens.getPropertyValue("--font-sans").trim() || "sans-serif";
    ctx.font = `${weight} 12px ${family}`;
    calendarMeasureContext = ctx;
    return ctx;
  } catch {
    calendarMeasureContextFailed = true;
    return null;
  }
}

function measureCalendarTextWidth(text: string) {
  if (!text) {
    return 0;
  }
  const cached = calendarTextWidthCache.get(text);
  if (cached !== undefined) {
    return cached;
  }
  const ctx = getCalendarMeasureContext();
  if (!ctx) {
    return Math.ceil(text.length * CALENDAR_EVENT_FALLBACK_TEXT_PX);
  }
  const width = Math.ceil(ctx.measureText(text).width);
  calendarTextWidthCache.set(text, width);
  return width;
}

function eventReadableWidth(event: CalendarEventRecord) {
  return clampNumber(
    measureCalendarTextWidth(event.title) + CALENDAR_EVENT_INLINE_PADDING,
    CALENDAR_EVENT_MIN_WIDTH,
    CALENDAR_EVENT_MAX_WIDTH,
  );
}

function calendarDayKey(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10);
  }
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function calendarEventStartMs(event: CalendarEventRecord) {
  const time = new Date(event.start).getTime();
  return Number.isFinite(time) ? time : null;
}

function calendarEventEndMs(event: CalendarEventRecord, startMs: number) {
  const end = event.end ? new Date(event.end).getTime() : Number.NaN;
  if (Number.isFinite(end) && end > startMs) {
    return end;
  }
  return startMs + (event.allDay ? 24 * 60 : 30) * 60 * 1000;
}

function maxTimedEventRowWidth(events: CalendarEventRecord[]) {
  const eventsByDay = new Map<
    string,
    Array<{ id: string; start: number; end: number; width: number }>
  >();

  for (const event of events) {
    if (event.allDay) {
      continue;
    }
    const start = calendarEventStartMs(event);
    if (start === null) {
      continue;
    }
    const dayKey = calendarDayKey(event.start);
    const dayEvents = eventsByDay.get(dayKey) ?? [];
    dayEvents.push({
      id: event.id,
      start,
      end: calendarEventEndMs(event, start),
      width: eventReadableWidth(event),
    });
    eventsByDay.set(dayKey, dayEvents);
  }

  let widestRow = CALENDAR_COLUMN_MIN_WIDTH;
  for (const dayEvents of eventsByDay.values()) {
    const times = Array.from(
      new Set(dayEvents.flatMap((event) => [event.start, event.end])),
    ).sort((left, right) => left - right);
    const active = new Map<string, number>();

    for (const time of times) {
      for (const event of dayEvents) {
        if (event.end === time) {
          active.delete(event.id);
        }
      }
      for (const event of dayEvents) {
        if (event.start === time) {
          active.set(event.id, event.width);
        }
      }
      if (active.size > 0) {
        // FullCalendar splits column width evenly across overlapping events
        // (slotEventOverlap=false). To make sure every event in the overlap
        // can show its full title, size the column so that the widest event
        // in the densest overlap fits in its share of the column.
        const widthsInRow = Array.from(active.values());
        const widestInRow = Math.max(...widthsInRow);
        const overlapColumnsNeeded = active.size * widestInRow;
        const sumOfWidths = widthsInRow.reduce(
          (total, width) => total + width,
          0,
        );
        const rowWidth =
          Math.max(overlapColumnsNeeded, sumOfWidths) +
          Math.max(0, active.size - 1) * CALENDAR_EVENT_GAP +
          CALENDAR_EVENT_OUTER_PADDING;
        widestRow = Math.max(widestRow, rowWidth);
      }
    }
  }

  return clampNumber(
    Math.ceil(widestRow),
    CALENDAR_COLUMN_MIN_WIDTH,
    CALENDAR_COLUMN_MAX_WIDTH,
  );
}

function maxDayGridEventWidth(events: CalendarEventRecord[]) {
  return clampNumber(
    Math.max(
      CALENDAR_COLUMN_MIN_WIDTH,
      ...events.map((event) => eventReadableWidth(event) + 24),
    ),
    CALENDAR_COLUMN_MIN_WIDTH,
    CALENDAR_COLUMN_MAX_WIDTH,
  );
}
type CalendarColumnDescriptor = {
  key: string;
  index: number;
  headerEl: HTMLElement;
  colEls: HTMLTableColElement[];
  isTimeAxis: boolean;
  date: Date | null;
};

type CalendarRowDescriptor = {
  key: string;
  index: number;
  rowEl: HTMLElement;
  rowDate: Date | null;
};

function readDateAttr(el: Element | null) {
  const value = el?.getAttribute?.("data-date") ?? null;
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function findCalendarRoot(container: HTMLElement | null): HTMLElement | null {
  if (!container) return null;
  return container.querySelector<HTMLElement>(".fc");
}

function collectColsAcrossSections(
  root: HTMLElement,
  numDayColumns: number,
): HTMLTableColElement[][] {
  // For each <colgroup> that has the right shape (i.e., its <col> count
  // matches or is offset by a leading time-gutter column), return the list of
  // <col> elements aligned with the day columns in left-to-right order. The
  // result is a 2D array shaped [section][dayIndex] so callers can align
  // widths across all sections (header / all-day / slots).
  const colgroups = Array.from(root.querySelectorAll<HTMLElement>("colgroup"));
  const aligned: HTMLTableColElement[][] = [];
  for (const cg of colgroups) {
    const cols = Array.from(
      cg.querySelectorAll<HTMLTableColElement>("col"),
    );
    if (cols.length < numDayColumns) continue;
    const offset = cols.length - numDayColumns;
    if (offset < 0 || offset > 2) continue;
    aligned.push(cols.slice(offset, offset + numDayColumns));
  }
  return aligned;
}

function collectCalendarColumns(
  container: HTMLElement | null,
  view: CalendarView,
): CalendarColumnDescriptor[] {
  const root = findCalendarRoot(container);
  if (!root) return [];

  if (view === "listWeek") {
    return [];
  }

  // dayGridMonth, timeGridWeek, timeGridDay all use `.fc-col-header-cell`.
  const headerCells = Array.from(
    root.querySelectorAll<HTMLElement>(".fc-col-header-cell"),
  );
  if (headerCells.length === 0) {
    return [];
  }
  const sections = collectColsAcrossSections(root, headerCells.length);

  return headerCells.map((cell, index) => {
    const date = readDateAttr(cell);
    const isoKey = date
      ? `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
      : `col-${index}`;
    return {
      key: `day:${isoKey}`,
      index,
      headerEl: cell,
      colEls: sections.map((cols) => cols[index]).filter(Boolean),
      isTimeAxis: false,
      date,
    };
  });
}

function collectCalendarRows(
  container: HTMLElement | null,
  view: CalendarView,
): CalendarRowDescriptor[] {
  const root = findCalendarRoot(container);
  if (!root) return [];

  if (view === "dayGridMonth") {
    const rows = Array.from(
      root.querySelectorAll<HTMLElement>(
        ".fc-daygrid-body tbody > tr.fc-daygrid-row, .fc-scrollgrid-section-body tbody > tr",
      ),
    ).filter((row) => row.querySelector(".fc-daygrid-day"));
    return rows.map((rowEl, index) => {
      const firstCell = rowEl.querySelector<HTMLElement>(".fc-daygrid-day");
      const date = readDateAttr(firstCell ?? null);
      const dateKey = date ? date.toISOString() : `week-${index}`;
      return {
        key: `week:${dateKey}`,
        index,
        rowEl,
        rowDate: date,
      };
    });
  }

  // For timeGridWeek / timeGridDay we expose a single uniform "slot" row
  // resize handle on the first slot lane — dragging it adjusts all slot
  // heights together (per-slot resize would be visually meaningless because
  // every slot represents the same duration).
  if (view === "timeGridWeek" || view === "timeGridDay") {
    const firstSlot = root.querySelector<HTMLElement>(
      ".fc-timegrid-slots tbody > tr.fc-timegrid-slot",
    );
    if (!firstSlot) return [];
    return [
      {
        key: "timegrid-slot",
        index: 0,
        rowEl: firstSlot,
        rowDate: null,
      },
    ];
  }

  return [];
}

function autoFitColumnWidth(
  view: CalendarView,
  events: CalendarEventRecord[],
  descriptor: CalendarColumnDescriptor,
): number {
  if (view === "dayGridMonth" || view === "listWeek") {
    if (!descriptor.date) return maxDayGridEventWidth(events);
    const dayOfWeek = descriptor.date.getDay();
    const matching = events.filter((event) => {
      const start = new Date(event.start);
      return start.getDay() === dayOfWeek;
    });
    return matching.length > 0
      ? maxDayGridEventWidth(matching)
      : maxDayGridEventWidth(events);
  }
  // timeGridWeek / timeGridDay
  if (!descriptor.date) return maxTimedEventRowWidth(events);
  const dayOfWeek = descriptor.date.getDay();
  const matching = events.filter((event) => {
    const start = new Date(event.start);
    return start.getDay() === dayOfWeek;
  });
  return matching.length > 0
    ? maxTimedEventRowWidth(matching)
    : maxTimedEventRowWidth(events);
}

// Max number of events landing on any single calendar day within the given set
// (drives month-view row height). A miscount only mis-sizes a row; it never
// throws — empty input yields 0.
function maxEventsInDay(events: CalendarEventRecord[]): number {
  const perDay = new Map<string, number>();
  for (const event of events) {
    const date = new Date(event.start);
    if (Number.isNaN(date.getTime())) continue;
    const key = formatISO(date, { representation: "date" }); // the calendar shows days in the computer's zone
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  let max = 0;
  for (const count of perDay.values()) max = Math.max(max, count);
  return max;
}

function autoFitRowHeight(
  view: CalendarView,
  events: CalendarEventRecord[],
  descriptor: CalendarRowDescriptor,
): number {
  if (view === "dayGridMonth") {
    const weekStart = descriptor.rowDate
      ? startOfWeekUtc(descriptor.rowDate)
      : null;
    const eventsInWeek = weekStart
      ? events.filter((event) => {
          const eventDate = new Date(event.start);
          return (
            eventDate.getTime() >= weekStart.getTime() &&
            eventDate.getTime() < weekStart.getTime() + 7 * 24 * 60 * 60 * 1000
          );
        })
      : events;
    const stacked = maxEventsInDay(eventsInWeek);
    return clampNumber(
      96 + stacked * 28,
      CALENDAR_LAYOUT_ROW_MIN_PX,
      CALENDAR_LAYOUT_ROW_MAX_PX,
    );
  }
  return CALENDAR_BASE_SLOT_HEIGHT;
}

function startOfWeekUtc(date: Date) {
  const d = new Date(date);
  // Match FullCalendar's `firstDay`: go back to the most recent first day of the week.
  d.setDate(d.getDate() - ((d.getDay() - weekStartsOn() + 7) % 7));
  d.setHours(0, 0, 0, 0);
  return d;
}

const HANDLE_DATA_ATTR = "data-kleaf-handle";

function clearKleafHandles(container: HTMLElement | null) {
  if (!container) return;
  container
    .querySelectorAll(`[${HANDLE_DATA_ATTR}]`)
    .forEach((node) => node.remove());
}

function ensureRelativePosition(el: HTMLElement) {
  if (!el || typeof window === "undefined") return;
  const computed = window.getComputedStyle(el).position;
  if (computed === "static" || computed === "") {
    el.style.position = "relative";
  }
}

function applyColWidth(col: CalendarColumnDescriptor, width: number | null) {
  for (const colEl of col.colEls) {
    if (width === null) {
      colEl.style.removeProperty("width");
      colEl.style.removeProperty("min-width");
    } else {
      colEl.style.width = `${width}px`;
      colEl.style.minWidth = `${width}px`;
    }
  }
  if (col.headerEl) {
    if (width === null) {
      col.headerEl.style.removeProperty("min-width");
    } else {
      col.headerEl.style.minWidth = `${width}px`;
    }
  }
}

function applyRowHeight(row: CalendarRowDescriptor, height: number | null) {
  if (height === null) {
    row.rowEl.style.removeProperty("height");
    row.rowEl.style.removeProperty("min-height");
    return;
  }
  row.rowEl.style.height = `${height}px`;
  row.rowEl.style.minHeight = `${height}px`;
}

/** The narrowest a day column gets before the calendar scrolls sideways instead. */
const CALENDAR_FLUID_COL_MIN_PX = 112;

/**
 * Once a column has a set width the calendar may be wider than its frame: the
 * frame then scrolls sideways instead of squeezing the other days.
 */
function syncShellMinWidth(
  shell: HTMLElement,
  columns: CalendarColumnDescriptor[],
  widths: Record<string, number>,
) {
  const sized = columns.filter((col) => typeof widths[col.key] === "number");
  if (sized.length === 0) {
    shell.style.removeProperty("--kleaf-calendar-min-width");
    return;
  }
  const total = columns.reduce(
    (sum, col) => sum + (widths[col.key] ?? CALENDAR_FLUID_COL_MIN_PX),
    64,
  );
  shell.style.setProperty("--kleaf-calendar-min-width", `${Math.round(total)}px`);
}

/**
 * Draggable dividers on the calendar's day columns and rows, and the sizes the
 * person set with them. `renderTick` changes whenever FullCalendar redraws, so
 * the handles are attached to the fresh DOM.
 */
export function useCalendarLayoutResize({
  shellRef,
  view,
  events,
  renderTick,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  view: CalendarView;
  events: CalendarEventRecord[];
  renderTick: number;
}) {
  const storageKey = getCalendarLayoutStorageKey(view);
  const [layoutOverrides, setLayoutOverrides] = useState<CalendarLayoutOverrides>(
    EMPTY_CALENDAR_LAYOUT_OVERRIDES,
  );

  // Each view keeps its own sizes.
  useEffect(() => {
    setLayoutOverrides(readStoredCalendarLayout(storageKey));
  }, [storageKey]);

  const updateLayoutOverride = useCallback(
    (axis: keyof CalendarLayoutOverrides, key: string, value: number | null) => {
      setLayoutOverrides((current) => {
        const currentAxisMap = current[axis];
        const next: CalendarLayoutOverrides = {
          cols: { ...current.cols },
          rows: { ...current.rows },
        };
        if (value === null) {
          if (!(key in currentAxisMap)) {
            return current;
          }
          delete next[axis][key];
        } else {
          if (currentAxisMap[key] === value) {
            return current;
          }
          next[axis][key] = value;
        }
        persistCalendarLayout(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const resetLayout = useCallback(() => {
    setLayoutOverrides((current) => {
      if (
        Object.keys(current.cols).length === 0 &&
        Object.keys(current.rows).length === 0
      ) {
        return current;
      }
      persistCalendarLayout(
        storageKey,
        EMPTY_CALENDAR_LAYOUT_OVERRIDES,
      );
      return EMPTY_CALENDAR_LAYOUT_OVERRIDES;
    });
  }, [storageKey]);

  const hasLayoutOverrides =
    Object.keys(layoutOverrides.cols).length > 0 ||
    Object.keys(layoutOverrides.rows).length > 0;

  // The latest events and view, for the handlers below, without re-binding them on every change.
  const eventsRef = useRef(events);
  const viewRef = useRef(view);
  useEffect(() => {
    eventsRef.current = events;
  }, [events]);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell || typeof window === "undefined") {
      return;
    }
    if (view === "listWeek") {
      // Single-column list view — no columns or rows to resize.
      clearKleafHandles(shell);
      shell.style.removeProperty("--kleaf-calendar-min-width");
      return;
    }

    const columns = collectCalendarColumns(shell, view);
    const rows = collectCalendarRows(shell, view);

    // Apply persisted overrides first so the layout settles before we attach
    // handles based on the rendered geometry.
    for (const col of columns) {
      const stored = layoutOverrides.cols[col.key];
      applyColWidth(col, typeof stored === "number" ? stored : null);
    }
    for (const row of rows) {
      const stored = layoutOverrides.rows[row.key];
      applyRowHeight(row, typeof stored === "number" ? stored : null);
    }
    syncShellMinWidth(shell, columns, layoutOverrides.cols);

    // Always start clean so the handles map 1:1 to the freshly-rendered cells.
    clearKleafHandles(shell);

    const cleanups: Array<() => void> = [];

    // Column handles
    for (const col of columns) {
      if (col.isTimeAxis) continue;
      ensureRelativePosition(col.headerEl);
      const handle = document.createElement("div");
      handle.className = "kleaf-resize-handle kleaf-resize-handle--col";
      handle.setAttribute(HANDLE_DATA_ATTR, "col");
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");
      const columnHint = t("Drag to resize this column. Double-click to auto-fit.");
      handle.setAttribute("aria-label", columnHint);
      handle.setAttribute("data-tip", columnHint);
      col.headerEl.appendChild(handle);

      const onDown = (event: PointerEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = col.headerEl.getBoundingClientRect().width;
        handle.dataset.active = "true";
        document.body.style.cursor = "col-resize";
        const onMove = (moveEvent: PointerEvent) => {
          const next = clampLayoutValue(
            startWidth + (moveEvent.clientX - startX),
            "cols",
          );
          if (next === null) return;
          applyColWidth(col, next);
          syncShellMinWidth(shell, columns, { ...layoutOverrides.cols, [col.key]: next });
        };
        const onUp = (upEvent: PointerEvent) => {
          delete handle.dataset.active;
          document.body.style.cursor = "";
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
          const finalValue = clampLayoutValue(
            startWidth + (upEvent.clientX - startX),
            "cols",
          );
          if (finalValue !== null) {
            updateLayoutOverride("cols", col.key, finalValue);
          }
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      };

      const onDouble = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const fittedRaw = autoFitColumnWidth(
          viewRef.current,
          eventsRef.current,
          col,
        );
        const fitted = clampLayoutValue(fittedRaw, "cols");
        if (fitted === null) return;
        applyColWidth(col, fitted);
        updateLayoutOverride("cols", col.key, fitted);
      };

      handle.addEventListener("pointerdown", onDown);
      handle.addEventListener("dblclick", onDouble);
      cleanups.push(() => {
        handle.removeEventListener("pointerdown", onDown);
        handle.removeEventListener("dblclick", onDouble);
      });
    }

    // Row handles. Anchor the handle inside the row's first cell because a
    // bare <div> child of <tr> is invalid HTML and not rendered consistently
    // across browsers. We then stretch the handle past the cell's right edge
    // so it visually spans the whole row.
    for (const row of rows) {
      const anchorCell =
        row.rowEl.querySelector<HTMLElement>(
          ":scope > td:first-child, :scope > th:first-child",
        ) ?? null;
      const handleHost = anchorCell ?? row.rowEl;
      ensureRelativePosition(handleHost);
      const handle = document.createElement("div");
      handle.className = "kleaf-resize-handle kleaf-resize-handle--row";
      handle.setAttribute(HANDLE_DATA_ATTR, "row");
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "horizontal");
      const rowHint = t("Drag to resize this row. Double-click to auto-fit.");
      handle.setAttribute("aria-label", rowHint);
      handle.setAttribute("data-tip", rowHint);
      // Make sure the handle reaches across the entire row even when anchored
      // inside the first cell. The shell already clips overflow, so the
      // negative right value is harmless visually.
      handle.style.right = "-9999px";
      handleHost.appendChild(handle);

      const onDown = (event: PointerEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const startY = event.clientY;
        const startHeight = row.rowEl.getBoundingClientRect().height;
        handle.dataset.active = "true";
        document.body.style.cursor = "row-resize";
        const onMove = (moveEvent: PointerEvent) => {
          const next = clampLayoutValue(
            startHeight + (moveEvent.clientY - startY),
            "rows",
          );
          if (next === null) return;
          applyRowHeight(row, next);
        };
        const onUp = (upEvent: PointerEvent) => {
          delete handle.dataset.active;
          document.body.style.cursor = "";
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
          const finalValue = clampLayoutValue(
            startHeight + (upEvent.clientY - startY),
            "rows",
          );
          if (finalValue !== null) {
            updateLayoutOverride("rows", row.key, finalValue);
          }
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      };

      const onDouble = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const fittedRaw = autoFitRowHeight(
          viewRef.current,
          eventsRef.current,
          row,
        );
        const fitted = clampLayoutValue(fittedRaw, "rows");
        if (fitted === null) return;
        applyRowHeight(row, fitted);
        updateLayoutOverride("rows", row.key, fitted);
      };

      handle.addEventListener("pointerdown", onDown);
      handle.addEventListener("dblclick", onDouble);
      cleanups.push(() => {
        handle.removeEventListener("pointerdown", onDown);
        handle.removeEventListener("dblclick", onDouble);
      });
    }

    return () => {
      cleanups.forEach((fn) => fn());
      clearKleafHandles(shell);
    };
  }, [
    shellRef,
    view,
    layoutOverrides,
    renderTick,
    updateLayoutOverride,
  ]);

  return { hasLayoutOverrides, resetLayout };
}
