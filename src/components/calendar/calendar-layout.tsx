// The calendar's sizes the person sets: one width for the day columns and one
// height for the rows (half-hour slots, or the month's weeks), each view its
// own, remembered on this computer. They reach FullCalendar as CSS custom
// properties on the shell (calendar.css); the dividers are rendered through
// FullCalendar's own content hooks, so they come back with every redraw.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";
import type FullCalendar from "@fullcalendar/react";

import type { CalendarView } from "@/components/calendar/calendar-shared";
import { t } from "@/lib/i18n";
import { getPreference, setPreference } from "@/lib/preferences";
import type { CalendarLayout } from "@/shared/preferences";

type Axis = keyof CalendarLayout;

const LIMITS: Record<Axis, { min: number; max: number; property: string }> = {
  col: { min: 80, max: 1600, property: "--kleaf-calendar-col" },
  row: { min: 20, max: 400, property: "--kleaf-calendar-row" },
};

const clamp = (axis: Axis, value: number) => Math.round(Math.min(LIMITS[axis].max, Math.max(LIMITS[axis].min, value)));

function storeLayout(view: CalendarView, layout: CalendarLayout) {
  const { [view]: _previous, ...others } = getPreference("calendarLayout");
  setPreference("calendarLayout", layout.col === undefined && layout.row === undefined ? others : { ...others, [view]: layout });
}

/**
 * A divider the person drags to set a size, or double-clicks to put it back.
 * It sits on the edge of the cell it is rendered in (calendar.css positions
 * the cell); pointer capture keeps the drag, and its cursor, until release or cancel.
 */
function ResizeHandle({ axis, onResize, onReset }: { axis: Axis; onResize: (size: number, done: boolean) => void; onReset: () => void }) {
  const drag = useRef<{ pointer: number; from: number; size: number } | null>(null);
  const position = (event: PointerEvent<HTMLElement>) => (axis === "col" ? event.clientX : event.clientY);
  const end = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.active;
    onResize(clamp(axis, current.size + position(event) - current.from), true);
  };
  const hint = axis === "col" ? t("Drag to resize the day columns. Double-click to reset.") : t("Drag to resize the rows. Double-click to reset.");
  return (
    <span
      role="separator"
      aria-orientation={axis === "col" ? "vertical" : "horizontal"}
      aria-label={hint}
      data-tip={hint}
      className={`kleaf-resize-handle kleaf-resize-handle--${axis}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const cell = event.currentTarget.closest("th, td")?.getBoundingClientRect();
        if (!cell) return;
        drag.current = { pointer: event.pointerId, from: position(event), size: axis === "col" ? cell.width : cell.height };
        event.currentTarget.dataset.active = "true";
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (current && current.pointer === event.pointerId) onResize(clamp(axis, current.size + position(event) - current.from), false);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onReset();
      }}
    />
  );
}

/**
 * The sizes of the calendar's `view`, the shell's custom properties for them,
 * and the content hooks that draw the dividers. `calendarRef` is measured
 * again after each change: FullCalendar places timed events from the slot
 * heights it measured.
 */
export function useCalendarLayout({
  view,
  shellRef,
  calendarRef,
}: {
  view: CalendarView;
  shellRef: RefObject<HTMLDivElement | null>;
  calendarRef: RefObject<FullCalendar | null>;
}) {
  const [layout, setLayout] = useState<CalendarLayout>(() => getPreference("calendarLayout")[view] ?? {});
  useEffect(() => setLayout(getPreference("calendarLayout")[view] ?? {}), [view]);
  useEffect(() => calendarRef.current?.getApi().updateSize(), [layout, calendarRef]);

  const save = useCallback(
    (next: CalendarLayout) => {
      setLayout(next);
      storeLayout(view, next);
    },
    [view],
  );

  const resize = useCallback(
    (axis: Axis) => (size: number, done: boolean) => {
      // While dragging, only the shell's property moves; the size is kept on release.
      shellRef.current?.style.setProperty(LIMITS[axis].property, `${size}px`);
      if (done) save({ ...layout, [axis]: size });
      else calendarRef.current?.getApi().updateSize();
    },
    [calendarRef, layout, save, shellRef],
  );

  const handles = useMemo(() => {
    const handle = (axis: Axis) => (
      <ResizeHandle
        axis={axis}
        onResize={resize(axis)}
        onReset={() => save({ ...layout, [axis]: undefined })}
      />
    );
    const withHandle = (axis: Axis) => (content: ReactNode) => (
      <>
        {content}
        {handle(axis)}
      </>
    );
    return { col: withHandle("col"), row: withHandle("row") };
  }, [layout, resize, save]);

  const style = {
    ...(layout.col ? { [LIMITS.col.property]: `${layout.col}px` } : {}),
    ...(layout.row ? { [LIMITS.row.property]: `${layout.row}px` } : {}),
  } as CSSProperties;

  return {
    /** The shell's custom properties. */
    style,
    /** Content hooks for FullCalendar: each wraps the default text with a divider. */
    dayHeaderContent: (arg: { text: string }) => handles.col(arg.text),
    slotLabelContent: (arg: { text: string }) => handles.row(arg.text),
    dayCellContent: (arg: { dayNumberText: string }) => handles.row(arg.dayNumberText),
    hasLayout: layout.col !== undefined || layout.row !== undefined,
    resetLayout: () => save({}),
  };
}
