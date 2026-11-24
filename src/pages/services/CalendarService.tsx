import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import FullCalendar from "@fullcalendar/react";
import type {
  DateSelectArg,
  DatesSetArg,
  EventClickArg,
  EventDropArg,
} from "@fullcalendar/core";
import type { EventResizeDoneArg } from "@fullcalendar/interaction";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import resourceTimelinePlugin from "@fullcalendar/resource-timeline";
import { Link } from "react-router-dom";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DataTableDisplayPanel,
  FilterToolbar,
} from "@/components/ui/data-table/data-table-toolbar";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  Dialog,
  DialogClose,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MetricTile } from "@/components/ui/metric-tile";
import {
  CalendarGlyph,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit,
  Eye,
  Link2,
  ListFilter,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { type FilterValues } from "@/components/ui/table-filters";
import { SectionHeader } from "@/components/ui/section-header";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useToast } from "@/hooks/use-toast";
import {
  CalendarEventFormValues,
  CalendarEventRecord,
  CalendarPageData,
  CalendarRecurrenceFrequency,
  CalendarRecurrenceRule,
  CalendarSourceId,
  CalendarSourceRecord,
  filterCalendarEvents,
  getCalendarRangeForDate,
  getDefaultVisibleCalendarIds,
  getEventPublicId,
  toFullCalendarEvent,
} from "@/lib/calendar-events";
import { downloadCalendarExport } from "@/lib/calendar-export";
import {
  deleteCalendarEvent,
  saveCalendarEvent,
} from "@/lib/calendar-storage";
import { getLanguage, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";

type CalendarView =
  | "dayGridMonth"
  | "timeGridWeek"
  | "timeGridDay"
  | "listWeek"
  | "resourceTimelineDay"
  | "resourceTimelineWeek"
  | "resourceTimelineMonth";

type EventDialogPreset = {
  start?: Date;
  end?: Date;
  allDay?: boolean;
  calendarId?: CalendarSourceId;
};

type CalendarSizing = {
  dayMinWidth: number;
  eventMinWidth: number;
  minWidth: number;
  slotMinWidth: number;
  slotHeight: number;
  dayRowMinHeight: number;
  timelineRowMinHeight: number;
};

const VIEW_OPTIONS: Array<{ value: CalendarView; label: string }> = [
  { value: "dayGridMonth", label: "Month" },
  { value: "timeGridWeek", label: "Week" },
  { value: "timeGridDay", label: "Day" },
  { value: "listWeek", label: "Agenda" },
  { value: "resourceTimelineDay", label: "Day Timeline" },
  { value: "resourceTimelineWeek", label: "Week Timeline" },
  { value: "resourceTimelineMonth", label: "Month Timeline" },
];

const DEFAULT_CALENDAR_VIEW: CalendarView = "timeGridWeek";
const CALENDAR_VIEW_STORAGE_KEY = "korvin_operations_calendar_view";
const CALENDAR_VIEW_VALUES = new Set<CalendarView>(
  VIEW_OPTIONS.map((view) => view.value),
);

function isCalendarView(value: string | null): value is CalendarView {
  return value !== null && CALENDAR_VIEW_VALUES.has(value as CalendarView);
}

function getCalendarViewStorageKey({
  organizationId,
  userId,
}: {
  organizationId?: string | null;
  userId?: string | null;
} = {}) {
  const scope = [userId, organizationId].filter(Boolean).join(":");
  return scope
    ? `${CALENDAR_VIEW_STORAGE_KEY}:${scope}`
    : CALENDAR_VIEW_STORAGE_KEY;
}

function readStoredCalendarView(storageKey = CALENDAR_VIEW_STORAGE_KEY) {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const storedView = window.localStorage.getItem(storageKey);
    return isCalendarView(storedView) ? storedView : null;
  } catch {
    return null;
  }
}

function getInitialCalendarView(): CalendarView {
  const storedView = readStoredCalendarView();
  return storedView ?? DEFAULT_CALENDAR_VIEW;
}

function persistCalendarView(
  view: CalendarView,
  storageKey = CALENDAR_VIEW_STORAGE_KEY,
) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(storageKey, view);
  } catch {
    // Storage can be unavailable in private browsing or locked-down embeds.
  }
}

type CalendarLayoutOverrides = {
  cols: Record<string, number>;
  rows: Record<string, number>;
};

const EMPTY_CALENDAR_LAYOUT_OVERRIDES: CalendarLayoutOverrides = {
  cols: {},
  rows: {},
};

const CALENDAR_LAYOUT_STORAGE_KEY = "korvin_operations_calendar_layout_v1";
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

function getCalendarLayoutStorageKey({
  organizationId,
  userId,
  view,
}: {
  organizationId?: string | null;
  userId?: string | null;
  view: CalendarView;
}) {
  const scope = [userId, organizationId, view].filter(Boolean).join(":");
  return `${CALENDAR_LAYOUT_STORAGE_KEY}:${scope}`;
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

const REPEAT_FREQUENCY_OPTIONS: Array<{
  value: CalendarRecurrenceFrequency | "none";
  label: string;
}> = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const REPEAT_END_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "on", label: "On date" },
  { value: "after", label: "After occurrences" },
] as const;

const DEFAULT_EVENT_COLOR = "#64748b";
const DEFAULT_CALENDAR_COLOR = "#64748b";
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
const CALENDAR_BASE_SLOT_HEIGHT = 48;
const CALENDAR_BASE_DAY_ROW_MIN_HEIGHT = 168;
const CALENDAR_BASE_TIMELINE_ROW_MIN_HEIGHT = 56;
const VIEW_COLUMN_COUNT: Record<CalendarView, number> = {
  dayGridMonth: 7,
  timeGridWeek: 7,
  timeGridDay: 1,
  listWeek: 1,
  resourceTimelineDay: 12,
  resourceTimelineWeek: 14,
  resourceTimelineMonth: 31,
};

const TIMELINE_SLOT_MIN_WIDTH: Partial<Record<CalendarView, number>> = {
  resourceTimelineDay: 140,
  resourceTimelineWeek: 120,
  resourceTimelineMonth: 88,
};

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
    // Match the rendered FullCalendar event font (.fc 0.82rem, weight 600).
    // Mirrors --font-body in src/index.css.
    ctx.font =
      '600 13.12px Geist, "Noto Sans", "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif';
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

function getCalendarSizing(
  view: CalendarView,
  events: CalendarEventRecord[],
  resourceCount: number,
): CalendarSizing {
  const eventMinWidth = Math.max(
    CALENDAR_EVENT_MIN_WIDTH,
    maxDayGridEventWidth(events),
  );
  const timeGridDayWidth = maxTimedEventRowWidth(events);
  const timelineSlotMinWidth = TIMELINE_SLOT_MIN_WIDTH[view];
  const dayMinWidth = timelineSlotMinWidth
    ? timelineSlotMinWidth
    : view === "dayGridMonth"
      ? maxDayGridEventWidth(events)
      : view === "listWeek"
        ? CALENDAR_COLUMN_MIN_WIDTH
        : timeGridDayWidth;
  const viewColumnCount = VIEW_COLUMN_COUNT[view];
  const timelineMinWidth = timelineSlotMinWidth
    ? Math.max(
        eventMinWidth + 280,
        timelineSlotMinWidth * viewColumnCount + 280,
      )
    : null;

  return {
    dayMinWidth,
    eventMinWidth,
    minWidth: Math.max(
      320,
      timelineMinWidth ?? dayMinWidth * viewColumnCount + 88,
    ),
    slotMinWidth: clampNumber(
      timelineSlotMinWidth ?? Math.ceil(eventMinWidth / 2),
      timelineSlotMinWidth ?? 140,
      520,
    ),
    slotHeight: CALENDAR_BASE_SLOT_HEIGHT,
    dayRowMinHeight: CALENDAR_BASE_DAY_ROW_MIN_HEIGHT,
    timelineRowMinHeight:
      resourceCount > 8
        ? CALENDAR_BASE_TIMELINE_ROW_MIN_HEIGHT + 8
        : CALENDAR_BASE_TIMELINE_ROW_MIN_HEIGHT,
  };
}

function toDateInputValue(value: Date | string | undefined) {
  if (!value) {
    return "";
  }
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toDateTimeInputValue(value: Date | string | undefined) {
  if (!value) {
    return "";
  }
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function toIsoFromDateTimeInput(value: string) {
  return value ? new Date(value).toISOString() : "";
}

function sourceTitle(source: CalendarSourceRecord | undefined) {
  return source ? t(source.title) : t("Calendar");
}

function calendarLocale() {
  return getLanguage() === "el" ? "el-GR" : "en-US";
}

function formatEventDate(value: string | undefined, allDay: boolean) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const locale = calendarLocale();
  if (allDay) {
    return date.toLocaleDateString(locale, {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  }
  return date.toLocaleString(locale, {
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getRecurrenceFields(recurrence?: CalendarRecurrenceRule) {
  return {
    repeatFrequency: recurrence?.frequency ?? "none",
    repeatInterval: recurrence?.interval ?? 1,
    repeatEndMode: recurrence?.until ? "on" : recurrence?.count ? "after" : "never",
    repeatUntil: recurrence?.until ?? "",
    repeatCount: recurrence?.count ?? 10,
    recurrence,
  } satisfies Pick<
    CalendarEventFormValues,
    | "repeatFrequency"
    | "repeatInterval"
    | "repeatEndMode"
    | "repeatUntil"
    | "repeatCount"
    | "recurrence"
  >;
}

function buildRecurrenceRule(
  values: CalendarEventFormValues,
): CalendarRecurrenceRule | undefined {
  if (!values.repeatFrequency || values.repeatFrequency === "none") {
    return undefined;
  }

  const recurrence: CalendarRecurrenceRule = {
    frequency: values.repeatFrequency,
    interval: Math.min(
      365,
      Math.max(1, Math.floor(Number(values.repeatInterval) || 1)),
    ),
  };

  if (values.repeatEndMode === "on" && values.repeatUntil) {
    recurrence.until = values.repeatUntil;
  }
  if (values.repeatEndMode === "after") {
    recurrence.count = Math.min(
      500,
      Math.max(1, Math.floor(Number(values.repeatCount) || 1)),
    );
  }

  return recurrence;
}

function getFormValues(
  event?: CalendarEventRecord,
  preset?: EventDialogPreset,
  defaultCalendarId: CalendarSourceId = "custom",
): CalendarEventFormValues {
  if (event) {
    const recurrenceFields = getRecurrenceFields(event.recurrence);
    return {
      id: getEventPublicId(event),
      calendarId: event.calendarId,
      title: event.title,
      description: event.description ?? "",
      location: event.location ?? "",
      startAt: event.recurrenceMasterStart ?? event.start,
      endAt: event.recurrenceMasterEnd ?? event.end ?? "",
      allDay: event.allDay,
      color: event.color ?? DEFAULT_EVENT_COLOR,
      notes: "",
      ...recurrenceFields,
    };
  }

  const allDay = preset?.allDay ?? false;
  const startAt = allDay
    ? toDateInputValue(preset?.start ?? new Date())
    : (preset?.start ?? new Date()).toISOString();
  const endAt = preset?.end
    ? allDay
      ? toDateInputValue(preset.end)
      : preset.end.toISOString()
    : "";

  return {
    calendarId: preset?.calendarId ?? defaultCalendarId,
    title: "",
    description: "",
    location: "",
    startAt,
    endAt,
    allDay,
    color: DEFAULT_EVENT_COLOR,
    notes: "",
    newCalendarTitle: "",
    newCalendarColor: DEFAULT_CALENDAR_COLOR,
    ...getRecurrenceFields(),
  };
}

function CalendarEventDialog({
  open,
  event,
  preset,
  calendars,
  defaultCalendarId,
  onClose,
  onSaved,
}: {
  open: boolean;
  event?: CalendarEventRecord;
  preset?: EventDialogPreset;
  calendars: CalendarSourceRecord[];
  defaultCalendarId?: CalendarSourceId;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const resolvedDefaultCalendarId =
    event?.calendarId ??
    preset?.calendarId ??
    defaultCalendarId ??
    calendars.find((calendar) => calendar.id === "custom")?.id ??
    calendars[0]?.id ??
    "custom";
  const [values, setValues] = useState<CalendarEventFormValues>(() =>
    getFormValues(event, preset, resolvedDefaultCalendarId),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isCreatingCalendar, setIsCreatingCalendar] = useState(false);

  useEffect(() => {
    if (open) {
      setValues(getFormValues(event, preset, resolvedDefaultCalendarId));
      setIsCreatingCalendar(false);
    }
  }, [event, open, preset, resolvedDefaultCalendarId]);

  const startDate = values.allDay
    ? values.startAt
    : toDateTimeInputValue(values.startAt);
  const endDate = values.allDay
    ? values.endAt ?? ""
    : toDateTimeInputValue(values.endAt);

  const updateValue = <K extends keyof CalendarEventFormValues>(
    key: K,
    value: CalendarEventFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = async () => {
    if (!values.title.trim()) {
      toast({
        title: t("Couldn't save event"),
        description: t("Title is required."),
        variant: "destructive",
      });
      return;
    }
    const startAt = values.allDay
      ? values.startAt
      : toIsoFromDateTimeInput(startDate);
    const endAt = values.allDay
      ? values.endAt || undefined
      : endDate
        ? toIsoFromDateTimeInput(endDate)
        : undefined;
    if (!startAt) {
      toast({
        title: t("Couldn't save event"),
        description: t("Start date is required."),
        variant: "destructive",
      });
      return;
    }
    const newCalendarTitle = values.newCalendarTitle?.trim() ?? "";
    if (isCreatingCalendar && !newCalendarTitle) {
      toast({
        title: t("Couldn't save event"),
        description: t("Calendar name is required."),
        variant: "destructive",
      });
      return;
    }
    if (
      values.repeatFrequency &&
      values.repeatFrequency !== "none" &&
      values.repeatEndMode === "on" &&
      !values.repeatUntil
    ) {
      toast({
        title: t("Couldn't save event"),
        description: t("Repeat end date is required."),
        variant: "destructive",
      });
      return;
    }
    const recurrence = buildRecurrenceRule(values);

    setIsSaving(true);
    try {
      await saveCalendarEvent({
        ...values,
        title: values.title.trim(),
        calendarId: values.calendarId ?? resolvedDefaultCalendarId,
        description: values.description?.trim() || undefined,
        location: values.location?.trim() || undefined,
        startAt,
        endAt,
        allDay: values.allDay,
        color: values.color || DEFAULT_EVENT_COLOR,
        recurrence,
        newCalendarTitle: isCreatingCalendar ? newCalendarTitle : undefined,
        newCalendarColor: isCreatingCalendar
          ? values.newCalendarColor || DEFAULT_CALENDAR_COLOR
          : undefined,
      });
      toast({
        title: event ? t("Event updated") : t("Event created"),
        description: event
          ? t("The event has been updated.")
          : t("The event has been added to your calendar."),
      });
      onSaved();
      onClose();
    } catch (error) {
      console.error("Failed to save calendar event", error);
      toast({
        title: t("Couldn't save event"),
        description: t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell
        title={event ? t("Edit Event") : t("Add Event")}
        description={t("Create a calendar event or repeating series.")}
        contentClassName="sm:max-w-2xl"
      >
        <div className="space-y-4">
          <Field>
            <FieldLabel>{t("Title")}</FieldLabel>
            <Input
              value={values.title}
              onChange={(inputEvent) =>
                updateValue("title", inputEvent.target.value)
              }
              placeholder={t("Event title")}
            />
          </Field>

          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <Field>
              <FieldLabel>{t("Calendar")}</FieldLabel>
              <Select
                value={values.calendarId ?? resolvedDefaultCalendarId}
                onValueChange={(value) =>
                  updateValue("calendarId", value as CalendarSourceId)
                }
                disabled={isCreatingCalendar}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {calendars.map((calendar) => (
                    <SelectItem key={calendar.id} value={calendar.id}>
                      {sourceTitle(calendar)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button
              type="button"
              variant={isCreatingCalendar ? "secondary" : "outline"}
              onClick={() => setIsCreatingCalendar((current) => !current)}
            >
              <CalendarGlyph className="h-4 w-4" />
              {t("New Calendar")}
            </Button>
          </div>

          {isCreatingCalendar ? (
            <div className="grid gap-4 rounded-md border border-border bg-secondary/25 p-3 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Calendar name")}</FieldLabel>
                <Input
                  value={values.newCalendarTitle ?? ""}
                  onChange={(inputEvent) =>
                    updateValue("newCalendarTitle", inputEvent.target.value)
                  }
                  placeholder={t("New Calendar")}
                />
              </Field>
              <Field>
                <FieldLabel>{t("Calendar color")}</FieldLabel>
                <div className="flex items-center gap-3">
                  <Input
                    type="color"
                    value={values.newCalendarColor ?? DEFAULT_CALENDAR_COLOR}
                    onChange={(inputEvent) =>
                      updateValue("newCalendarColor", inputEvent.target.value)
                    }
                    className="h-10 w-16 p-1"
                    aria-label={t("Calendar color")}
                  />
                  <Input
                    value={values.newCalendarColor ?? DEFAULT_CALENDAR_COLOR}
                    onChange={(inputEvent) =>
                      updateValue("newCalendarColor", inputEvent.target.value)
                    }
                  />
                </div>
              </Field>
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <Field>
              <FieldLabel>{t("Location")}</FieldLabel>
              <Input
                value={values.location ?? ""}
                onChange={(inputEvent) =>
                  updateValue("location", inputEvent.target.value)
                }
                placeholder={t("Location")}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Color")}</FieldLabel>
              <div className="flex items-center gap-3">
                <Input
                  type="color"
                  value={values.color ?? DEFAULT_EVENT_COLOR}
                  onChange={(inputEvent) =>
                    updateValue("color", inputEvent.target.value)
                  }
                  className="h-10 w-16 p-1"
                  aria-label={t("Color")}
                />
                <Input
                  value={values.color ?? DEFAULT_EVENT_COLOR}
                  onChange={(inputEvent) =>
                    updateValue("color", inputEvent.target.value)
                  }
                />
              </div>
            </Field>
          </div>

          <div className="flex items-center justify-between rounded-md border border-border bg-secondary/35 px-3 py-2">
            <Label htmlFor="calendar-all-day" className="text-sm font-medium">
              {t("All-day event")}
            </Label>
            <Switch
              id="calendar-all-day"
              checked={values.allDay}
              onCheckedChange={(checked) => {
                setValues((current) => {
                  if (checked) {
                    return {
                      ...current,
                      allDay: true,
                      startAt: toDateInputValue(current.startAt),
                      endAt: current.endAt
                        ? toDateInputValue(current.endAt)
                        : "",
                    };
                  }
                  const start = current.startAt
                    ? new Date(`${current.startAt}T09:00:00`)
                    : new Date();
                  const end = current.endAt
                    ? new Date(`${current.endAt}T10:00:00`)
                    : new Date(start.getTime() + 60 * 60 * 1000);
                  return {
                    ...current,
                    allDay: false,
                    startAt: start.toISOString(),
                    endAt: end.toISOString(),
                  };
                });
              }}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {values.allDay ? (
              <>
                <DatePickerField
                  label={t("Start")}
                  valueType="string"
                  value={values.startAt}
                  onChange={(date) => updateValue("startAt", date)}
                />
                <DatePickerField
                  label={t("End")}
                  valueType="string"
                  value={values.endAt ?? ""}
                  onChange={(date) => updateValue("endAt", date)}
                />
              </>
            ) : (
              <>
                <Field>
                  <FieldLabel>{t("Start")}</FieldLabel>
                  <Input
                    type="datetime-local"
                    value={startDate}
                    onChange={(inputEvent) =>
                      updateValue(
                        "startAt",
                        toIsoFromDateTimeInput(inputEvent.target.value),
                      )
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel>{t("End")}</FieldLabel>
                  <Input
                    type="datetime-local"
                    value={endDate}
                    onChange={(inputEvent) =>
                      updateValue(
                        "endAt",
                        inputEvent.target.value
                          ? toIsoFromDateTimeInput(inputEvent.target.value)
                          : "",
                      )
                    }
                  />
                </Field>
              </>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field>
              <FieldLabel>{t("Repeats")}</FieldLabel>
              <Select
                value={values.repeatFrequency ?? "none"}
                onValueChange={(value) =>
                  setValues((current) => ({
                    ...current,
                    repeatFrequency: value as CalendarRecurrenceFrequency | "none",
                    repeatInterval: current.repeatInterval ?? 1,
                    repeatEndMode: current.repeatEndMode ?? "never",
                    repeatUntil: current.repeatUntil ?? "",
                    repeatCount: current.repeatCount ?? 10,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPEAT_FREQUENCY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {values.repeatFrequency && values.repeatFrequency !== "none" ? (
              <Field>
                <FieldLabel>{t("Repeat every")}</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={values.repeatInterval ?? 1}
                  onChange={(inputEvent) =>
                    updateValue(
                      "repeatInterval",
                      Number(inputEvent.target.value) || 1,
                    )
                  }
                />
              </Field>
            ) : null}
          </div>

          {values.repeatFrequency && values.repeatFrequency !== "none" ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Ends")}</FieldLabel>
                <Select
                  value={values.repeatEndMode ?? "never"}
                  onValueChange={(value) =>
                    updateValue(
                      "repeatEndMode",
                      value as CalendarEventFormValues["repeatEndMode"],
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REPEAT_END_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {t(option.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {values.repeatEndMode === "on" ? (
                <DatePickerField
                  label={t("Repeat until")}
                  valueType="string"
                  value={values.repeatUntil ?? ""}
                  onChange={(date) => updateValue("repeatUntil", date)}
                />
              ) : values.repeatEndMode === "after" ? (
                <Field>
                  <FieldLabel>{t("Occurrences")}</FieldLabel>
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    value={values.repeatCount ?? 10}
                    onChange={(inputEvent) =>
                      updateValue(
                        "repeatCount",
                        Number(inputEvent.target.value) || 1,
                      )
                    }
                  />
                </Field>
              ) : null}
            </div>
          ) : null}

          <Field>
            <FieldLabel>{t("Description")}</FieldLabel>
            <Textarea
              value={values.description ?? ""}
              onChange={(inputEvent) =>
                updateValue("description", inputEvent.target.value)
              }
              rows={4}
              placeholder={t("Event details")}
            />
          </Field>
        </div>

        <FormDialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
          </DialogClose>
          <Button type="button" onClick={handleSubmit} disabled={isSaving}>
            {event ? (
              <Save className="h-4 w-4" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {isSaving
              ? t("Saving...")
              : event
                ? t("Update Event")
                : t("Add Event")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}

function CalendarEventDetailDialog({
  event,
  calendars,
  canEdit,
  onClose,
  onEdit,
  onDeleted,
}: {
  event: CalendarEventRecord | null;
  calendars: CalendarSourceRecord[];
  canEdit: boolean;
  onClose: () => void;
  onEdit: (event: CalendarEventRecord) => void;
  onDeleted: () => void;
}) {
  const { toast } = useToast();
  const [isDeleting, setIsDeleting] = useState(false);
  const calendar = calendars.find((source) => source.id === event?.calendarId);
  const canModifyCustomEvent = Boolean(event && event.source === "custom" && canEdit);

  const handleDelete = async () => {
    if (!event?.recordId || event.source !== "custom") {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteCalendarEvent(event.recordId);
      toast({
        title: t("Event deleted"),
        description: t("The event has been removed from your calendar."),
      });
      onDeleted();
      onClose();
    } catch (error) {
      console.error("Failed to delete calendar event", error);
      toast({
        title: t("Couldn't delete event"),
        description: t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={Boolean(event)} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell
        title={event?.title}
        description={calendar ? sourceTitle(calendar) : undefined}
        // 3xl: up to four footer buttons (Close / Open Source / Edit / Delete)
        // must fit their Greek labels side by side without crowding.
        contentClassName="sm:max-w-3xl"
      >
        {event ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{sourceTitle(calendar)}</Badge>
              {event.status ? <Badge variant="outline">{event.status}</Badge> : null}
              <Badge variant="outline">
                {event.allDay ? t("All-day") : t("Timed")}
              </Badge>
              {event.recurrence ? (
                <Badge variant="outline">{t("Repeating")}</Badge>
              ) : null}
            </div>
            <div className="grid gap-3 rounded-md border border-border bg-secondary/25 p-3 text-sm md:grid-cols-2">
              <div>
                <div className="text-xs font-medium text-muted-foreground">
                  {t("Start")}
                </div>
                <div className="font-medium">
                  {formatEventDate(event.start, event.allDay)}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-muted-foreground">
                  {t("End")}
                </div>
                <div className="font-medium">
                  {event.end ? formatEventDate(event.end, event.allDay) : "—"}
                </div>
              </div>
              {event.location ? (
                <div className="md:col-span-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    {t("Location")}
                  </div>
                  <div className="font-medium">{event.location}</div>
                </div>
              ) : null}
            </div>
            {event.description ? (
              <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                {event.description}
              </p>
            ) : null}
            {event.recordId ? (
              <div className="text-xs text-muted-foreground">
                {t("Record")}{" "}
                <span className="font-mono text-foreground">{event.recordId}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <FormDialogFooter className="gap-2">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <X className="h-4 w-4" />
              {t("Close")}
            </Button>
          </DialogClose>
          {event?.sourceRoute ? (
            <Button asChild variant="secondary">
              <Link to={event.sourceRoute}>
                <Link2 className="h-4 w-4" />
                {t("Open Source")}
              </Link>
            </Button>
          ) : null}
          {canModifyCustomEvent ? (
            <>
              <Button type="button" variant="outline" onClick={() => onEdit(event)}>
                <Edit className="h-4 w-4" />
                {t("Edit")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleDelete}
                disabled={isDeleting}
              >
                <Trash2 className="h-4 w-4" />
                {isDeleting ? t("Deleting...") : t("Delete")}
              </Button>
            </>
          ) : null}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}

function CalendarExportDialog({
  open,
  calendars,
  events,
  selectedCalendarIds,
  onClose,
}: {
  open: boolean;
  calendars: CalendarSourceRecord[];
  events: CalendarEventRecord[];
  selectedCalendarIds: Set<CalendarSourceId>;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [exportIds, setExportIds] = useState<CalendarSourceId[]>([]);
  const [separateFiles, setSeparateFiles] = useState(true);

  useEffect(() => {
    if (open) {
      setExportIds(
        calendars
          .filter((calendar) => selectedCalendarIds.has(calendar.id))
          .map((calendar) => calendar.id),
      );
      setSeparateFiles(true);
    }
  }, [calendars, open, selectedCalendarIds]);

  const exportIdSet = useMemo(() => new Set(exportIds), [exportIds]);

  const toggleExportId = (id: CalendarSourceId) => {
    setExportIds((current) =>
      current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id],
    );
  };

  const handleExport = () => {
    const count = downloadCalendarExport({
      calendars,
      events,
      selectedCalendarIds: exportIdSet,
      separateFiles,
    });
    if (count === 0) {
      toast({
        title: t("Couldn't export"),
        description: t("Select at least one calendar to export."),
        variant: "destructive",
      });
      return;
    }
    toast({
      title: t("Calendar export ready"),
      description: t("Your calendar export is ready to download."),
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell
        title={t("Export Calendar")}
        description={t("Choose calendars to export.")}
        contentClassName="sm:max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExportIds(calendars.map((calendar) => calendar.id))}
            >
              {t("Select All")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setExportIds([])}
            >
              {t("Clear")}
            </Button>
          </div>
          <div className="space-y-2">
            {calendars.map((calendar) => {
              const count = events.filter(
                (event) => event.calendarId === calendar.id,
              ).length;
              return (
                <label
                  key={calendar.id}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Checkbox
                      checked={exportIdSet.has(calendar.id)}
                      onCheckedChange={() => toggleExportId(calendar.id)}
                      aria-label={sourceTitle(calendar)}
                    />
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: calendar.color }}
                    />
                    <span className="truncate font-medium">
                      {sourceTitle(calendar)}
                    </span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {count}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="flex items-center justify-between rounded-md border border-border bg-secondary/35 px-3 py-2">
            <Label htmlFor="calendar-export-separate" className="text-sm font-medium">
              {t("Separate files")}
            </Label>
            <Switch
              id="calendar-export-separate"
              checked={separateFiles}
              onCheckedChange={setSeparateFiles}
            />
          </div>
        </div>

        <FormDialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
          </DialogClose>
          <Button type="button" onClick={handleExport}>
            <Download className="h-4 w-4" />
            {t("Export")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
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

  if (view.startsWith("resourceTimeline")) {
    const headerCells = Array.from(
      root.querySelectorAll<HTMLElement>(
        ".fc-timeline-header-row:last-of-type .fc-timeline-slot",
      ),
    );
    if (headerCells.length === 0) {
      return [];
    }
    const sections = collectColsAcrossSections(root, headerCells.length);

    return headerCells.map((cell, index) => {
      const date = readDateAttr(cell);
      const dateKey = date ? date.toISOString() : `slot-${index}`;
      return {
        key: `slot:${dateKey}`,
        index,
        headerEl: cell,
        colEls: sections.map((cols) => cols[index]).filter(Boolean),
        isTimeAxis: false,
        date,
      };
    });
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

  if (view.startsWith("resourceTimeline")) {
    const rows = Array.from(
      root.querySelectorAll<HTMLElement>(".fc-timeline-lane.fc-resource"),
    );
    return rows.map((rowEl, index) => {
      const resourceId = rowEl.getAttribute("data-resource-id") ?? `${index}`;
      return {
        key: `resource:${resourceId}`,
        index,
        rowEl,
        rowDate: null,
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
  if (view === "timeGridWeek" || view === "timeGridDay") {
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
  // Resource timeline: keep the slot's natural minimum width.
  return TIMELINE_SLOT_MIN_WIDTH[view] ?? CALENDAR_COLUMN_MIN_WIDTH;
}

// Max number of events landing on any single calendar day within the given set
// (drives month-view row height). A miscount only mis-sizes a row; it never
// throws — empty input yields 0.
function maxEventsInDay(events: CalendarEventRecord[]): number {
  const perDay = new Map<string, number>();
  for (const event of events) {
    const date = new Date(event.start);
    if (Number.isNaN(date.getTime())) continue;
    const key = date.toISOString().slice(0, 10);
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
  if (view === "timeGridWeek" || view === "timeGridDay") {
    return CALENDAR_BASE_SLOT_HEIGHT;
  }
  if (view.startsWith("resourceTimeline")) {
    return CALENDAR_BASE_TIMELINE_ROW_MIN_HEIGHT;
  }
  return CALENDAR_BASE_TIMELINE_ROW_MIN_HEIGHT;
}

function startOfWeekUtc(date: Date) {
  const d = new Date(date);
  // Match `firstDay={1}` (Monday) — go back to the most recent Monday.
  const day = d.getDay();
  const diff = (day + 6) % 7;
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

const HANDLE_DATA_ATTR = "data-korvin-handle";

function clearKorvinHandles(container: HTMLElement | null) {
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

const CalendarService = () => {
  const calendarRef = useRef<FullCalendar | null>(null);
  const calendarShellRef = useRef<HTMLDivElement | null>(null);
  const { toast } = useToast();
  const { activeOrganizationId, hasOrganization, user } = useAuth();
  const { canEdit } = useOrgRole();
  const [range, setRange] = useState(() => getCalendarRangeForDate());
  const [calendarTitle, setCalendarTitle] = useState("");
  const [currentView, setCurrentView] = useState<CalendarView>(
    getInitialCalendarView,
  );
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<
    CalendarSourceId[]
  >([]);
  const [showAllCalendars, setShowAllCalendars] = useState(false);
  const [hasInitializedCalendars, setHasInitializedCalendars] = useState(false);
  const [stableData, setStableData] = useState<CalendarPageData>();
  const [hasLoadedCalendarPageData, setHasLoadedCalendarPageData] =
    useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventRecord>();
  const [dialogPreset, setDialogPreset] = useState<EventDialogPreset>();
  const [selectedEvent, setSelectedEvent] =
    useState<CalendarEventRecord | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [layoutOverrides, setLayoutOverrides] = useState<CalendarLayoutOverrides>(
    EMPTY_CALENDAR_LAYOUT_OVERRIDES,
  );

  const calendarViewStorageKey = useMemo(
    () =>
      getCalendarViewStorageKey({
        organizationId: activeOrganizationId,
        userId: user?.baUserId,
      }),
    [activeOrganizationId, user?.baUserId],
  );

  const calendarLayoutStorageKey = useMemo(
    () =>
      getCalendarLayoutStorageKey({
        organizationId: activeOrganizationId,
        userId: user?.baUserId,
        view: currentView,
      }),
    [activeOrganizationId, currentView, user?.baUserId],
  );

  // Restore the saved per-column / per-row sizes whenever the current view
  // (or scope) changes so each view keeps its own custom layout.
  useEffect(() => {
    setLayoutOverrides(readStoredCalendarLayout(calendarLayoutStorageKey));
  }, [calendarLayoutStorageKey]);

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
        persistCalendarLayout(calendarLayoutStorageKey, next);
        return next;
      });
    },
    [calendarLayoutStorageKey],
  );

  const resetCalendarLayout = useCallback(() => {
    setLayoutOverrides((current) => {
      if (
        Object.keys(current.cols).length === 0 &&
        Object.keys(current.rows).length === 0
      ) {
        return current;
      }
      persistCalendarLayout(
        calendarLayoutStorageKey,
        EMPTY_CALENDAR_LAYOUT_OVERRIDES,
      );
      return EMPTY_CALENDAR_LAYOUT_OVERRIDES;
    });
  }, [calendarLayoutStorageKey]);

  const hasLayoutOverrides =
    Object.keys(layoutOverrides.cols).length > 0 ||
    Object.keys(layoutOverrides.rows).length > 0;

  // Bumped whenever FullCalendar re-renders (datesSet fires) so we can
  // re-inject handles and re-apply persisted sizes against the fresh DOM.
  const [calendarLayoutTick, setCalendarLayoutTick] = useState(0);

  useEffect(() => {
    document.title = `LM Korvin - ${t("Calendar")}`;
  }, []);

  useEffect(() => {
    const storedView = readStoredCalendarView(calendarViewStorageKey);
    if (!storedView) {
      persistCalendarView(currentView, calendarViewStorageKey);
      return;
    }

    setCurrentView((view) => {
      if (view === storedView) {
        return view;
      }
      calendarRef.current?.getApi().changeView(storedView);
      return storedView;
    });
  }, [calendarViewStorageKey, currentView]);

  const queryArgs = useMemo(() => range, [range]);

  const { data: calendarData, isPending: isInitialLoading } = useRpcQuery(
    api.calendar.listCalendarPageData,
    queryArgs,
    { enabled: hasOrganization },
  );

  useEffect(() => {
    if (calendarData !== undefined) {
      setStableData(calendarData as CalendarPageData);
      setHasLoadedCalendarPageData(true);
    }
  }, [calendarData]);

  const data = (calendarData as CalendarPageData | undefined) ?? stableData;
  const calendars = data?.calendars ?? [];
  const events = useMemo(() => data?.events ?? [], [data?.events]);
  const metrics = data?.metrics;
  const hasResolved =
    hasLoadedCalendarPageData || calendarData !== undefined;
  const allCalendarIds = useMemo(
    () => calendars.map((calendar) => calendar.id),
    [calendars],
  );

  useEffect(() => {
    if (!hasInitializedCalendars && calendars.length > 0) {
      setSelectedCalendarIds([...getDefaultVisibleCalendarIds(calendars)]);
      setHasInitializedCalendars(true);
    }
  }, [calendars, hasInitializedCalendars]);

  const activeCalendarIds = showAllCalendars
    ? allCalendarIds
    : selectedCalendarIds;
  const selectedCalendarSet = useMemo(
    () => new Set(activeCalendarIds),
    [activeCalendarIds],
  );
  const visibleEvents = useMemo(
    () => filterCalendarEvents(events, selectedCalendarSet, searchQuery),
    [events, searchQuery, selectedCalendarSet],
  );
  const fullCalendarEvents = useMemo(
    () => visibleEvents.map(toFullCalendarEvent),
    [visibleEvents],
  );
  const resources = useMemo(
    () =>
      calendars
        .filter((calendar) => selectedCalendarSet.has(calendar.id))
        .map((calendar) => ({
          id: calendar.id,
          title: sourceTitle(calendar),
          eventColor: calendar.color,
        })),
    [calendars, selectedCalendarSet],
  );
  const calendarSizing = useMemo(
    () => getCalendarSizing(currentView, visibleEvents, resources.length),
    [currentView, resources.length, visibleEvents],
  );
  const calendarShellStyle = useMemo(
    () =>
      ({
        "--korvin-calendar-min-width": `${calendarSizing.minWidth}px`,
        "--korvin-calendar-slot-height": `${calendarSizing.slotHeight}px`,
        "--korvin-calendar-day-row-min-height": `${calendarSizing.dayRowMinHeight}px`,
        "--korvin-calendar-timeline-row-min-height": `${calendarSizing.timelineRowMinHeight}px`,
      }) as CSSProperties,
    [calendarSizing],
  );

  // Capture latest values for use inside drag/double-click handlers without
  // having to re-bind every time events change.
  const visibleEventsRef = useRef<CalendarEventRecord[]>(visibleEvents);
  const currentViewRef = useRef<CalendarView>(currentView);
  const layoutOverridesRef = useRef<CalendarLayoutOverrides>(layoutOverrides);
  useEffect(() => {
    visibleEventsRef.current = visibleEvents;
  }, [visibleEvents]);
  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);
  useEffect(() => {
    layoutOverridesRef.current = layoutOverrides;
  }, [layoutOverrides]);

  // Inject draggable resize handles + apply persisted column widths /
  // row heights to the live FullCalendar DOM. Re-runs whenever the view
  // changes, FullCalendar re-renders (`calendarLayoutTick`), or the user's
  // overrides change.
  useEffect(() => {
    const shell = calendarShellRef.current;
    if (!shell || typeof window === "undefined") {
      return;
    }
    const view = currentView;
    if (view === "listWeek") {
      // Single-column list view — no columns or rows to resize.
      clearKorvinHandles(shell);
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

    // Always start clean so the handles map 1:1 to the freshly-rendered cells.
    clearKorvinHandles(shell);

    const cleanups: Array<() => void> = [];

    // Column handles
    for (const col of columns) {
      if (col.isTimeAxis) continue;
      ensureRelativePosition(col.headerEl);
      const handle = document.createElement("div");
      handle.className = "korvin-resize-handle korvin-resize-handle--col";
      handle.setAttribute(HANDLE_DATA_ATTR, "col");
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");
      handle.title = t(
        "Drag to resize this column. Double-click to auto-fit.",
      );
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
          currentViewRef.current,
          visibleEventsRef.current,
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
      handle.className = "korvin-resize-handle korvin-resize-handle--row";
      handle.setAttribute(HANDLE_DATA_ATTR, "row");
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "horizontal");
      handle.title = t(
        "Drag to resize this row. Double-click to auto-fit.",
      );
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
          currentViewRef.current,
          visibleEventsRef.current,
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
      clearKorvinHandles(shell);
    };
  }, [
    currentView,
    layoutOverrides,
    calendarLayoutTick,
    updateLayoutOverride,
  ]);

  const calendarEventCounts = useMemo(() => {
    const counts = new Map<CalendarSourceId, number>();
    for (const calendar of calendars) {
      counts.set(calendar.id, 0);
    }
    for (const event of events) {
      counts.set(event.calendarId, (counts.get(event.calendarId) ?? 0) + 1);
    }
    return counts;
  }, [calendars, events]);

  const calendarFilterValues = useMemo<FilterValues>(
    () => ({ calendars: activeCalendarIds }),
    [activeCalendarIds],
  );

  const calendarFilterSections = useMemo(
    () => [
      {
        key: "calendars",
        title: t("Calendars"),
        options: calendars.map((calendar) => ({
          value: calendar.id,
          label: sourceTitle(calendar),
          color: calendar.color,
          count: calendarEventCounts.get(calendar.id) ?? 0,
        })),
      },
    ],
    [calendarEventCounts, calendars, showAllCalendars],
  );

  const handleCalendarFiltersChange = useCallback(
    (next: FilterValues) => {
      setShowAllCalendars(false);
      const validIds = new Set(calendars.map((calendar) => calendar.id));
      setSelectedCalendarIds(
        (next.calendars ?? []).filter((id): id is CalendarSourceId =>
          validIds.has(id as CalendarSourceId),
        ),
      );
    },
    [calendars],
  );

  const handleShowAllCalendarsChange = useCallback((checked: boolean) => {
    setShowAllCalendars(checked);
  }, []);

  const openAddEvent = useCallback((preset?: EventDialogPreset) => {
    setEditingEvent(undefined);
    setDialogPreset(preset);
    setEventDialogOpen(true);
  }, []);

  const handleDatesSet = useCallback(
    (arg: DatesSetArg) => {
      const nextView = arg.view.type as CalendarView;
      setCalendarTitle(arg.view.title);
      setCurrentView(nextView);
      if (CALENDAR_VIEW_VALUES.has(nextView)) {
        persistCalendarView(nextView, calendarViewStorageKey);
      }
      setRange((current) => {
        const next = getCalendarRangeForDate(arg.start);
        if (current.from === next.from && current.to === next.to) {
          return current;
        }
        return next;
      });
      // Re-attach our resize handles against the freshly-rendered DOM.
      setCalendarLayoutTick((tick) => tick + 1);
    },
    [calendarViewStorageKey],
  );

  const changeView = (view: CalendarView) => {
    setCurrentView(view);
    persistCalendarView(view, calendarViewStorageKey);
    calendarRef.current?.getApi().changeView(view);
  };

  const navigateCalendar = (direction: "prev" | "next" | "today") => {
    const api = calendarRef.current?.getApi();
    if (!api) return;
    if (direction === "prev") api.prev();
    if (direction === "next") api.next();
    if (direction === "today") api.today();
  };

  const handleSelect = (selection: DateSelectArg) => {
    if (!canEdit) {
      return;
    }
    openAddEvent({
      start: selection.start,
      end: selection.end,
      allDay: selection.allDay,
    });
    selection.view.calendar.unselect();
  };

  const handleEventClick = (arg: EventClickArg) => {
    const rawEvent = arg.event.extendedProps.rawEvent as
      | CalendarEventRecord
      | undefined;
    if (rawEvent) {
      setSelectedEvent(rawEvent);
    }
  };

  const persistMovedEvent = async (
    rawEvent: CalendarEventRecord,
    start: Date | null,
    end: Date | null,
    allDay: boolean,
    revert: () => void,
  ) => {
    if (!canEdit || rawEvent.source !== "custom" || !rawEvent.recordId || !start) {
      revert();
      return;
    }
    if (rawEvent.recurrence) {
      revert();
      toast({
        title: t("Couldn't update event"),
        description: t("Edit repeating events from the event dialog."),
        variant: "destructive",
      });
      return;
    }
    try {
      await saveCalendarEvent({
        id: rawEvent.recordId,
        calendarId: rawEvent.calendarId,
        title: rawEvent.title,
        description: rawEvent.description,
        location: rawEvent.location,
        startAt: allDay ? toDateInputValue(start) : start.toISOString(),
        endAt: end ? (allDay ? toDateInputValue(end) : end.toISOString()) : undefined,
        allDay,
        color: rawEvent.color ?? DEFAULT_EVENT_COLOR,
      });
      toast({
        title: t("Event updated"),
        description: t("The event has been updated."),
      });
    } catch (error) {
      console.error("Failed to move calendar event", error);
      revert();
      toast({
        title: t("Couldn't save event"),
        description: t("Please try again."),
        variant: "destructive",
      });
    }
  };

  const handleEventDrop = (arg: EventDropArg) => {
    const rawEvent = arg.event.extendedProps.rawEvent as
      | CalendarEventRecord
      | undefined;
    if (!rawEvent) {
      arg.revert();
      return;
    }
    void persistMovedEvent(
      rawEvent,
      arg.event.start,
      arg.event.end,
      arg.event.allDay,
      arg.revert,
    );
  };

  const handleEventResize = (arg: EventResizeDoneArg) => {
    const rawEvent = arg.event.extendedProps.rawEvent as
      | CalendarEventRecord
      | undefined;
    if (!rawEvent) {
      arg.revert();
      return;
    }
    void persistMovedEvent(
      rawEvent,
      arg.event.start,
      arg.event.end,
      arg.event.allDay,
      arg.revert,
    );
  };

  useSetPageActions(
    hasOrganization ? (
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <Button onClick={() => openAddEvent()}>
            <AnimatedAddIcon />
            {t("Add Event")}
          </Button>
        ) : null}
      </div>
    ) : null,
  );

  const selectedCount = activeCalendarIds.length;
  const visibleCount = visibleEvents.length;

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.calendar}
        kicker={t("Operations schedule")}
        title={t("Calendar")}
        description={t("Plan and review operational dates across every module.")}
        showInitialSkeleton={isInitialLoading && !hasResolved}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            contentHeightClassName="h-[520px]"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t("Create your organization first to use the operations calendar.")}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Visible Events")}
              value={
                <span className="font-mono tabular-nums">
                  {visibleCount.toLocaleString()}
                </span>
              }
              icon={Eye}
            />
            <MetricTile
              title={t("All Events")}
              value={
                <span className="font-mono tabular-nums">
                  {(metrics?.totalEvents ?? events.length).toLocaleString()}
                </span>
              }
              icon={CalendarGlyph}
            />
            <MetricTile
              title={t("Upcoming Events")}
              value={
                <span className="font-mono tabular-nums">
                  {(metrics?.upcomingEvents ?? 0).toLocaleString()}
                </span>
              }
              icon={Clock}
            />
            <MetricTile
              title={t("Selected Calendars")}
              value={
                <span className="font-mono tabular-nums">
                  {selectedCount.toLocaleString()}
                </span>
              }
              icon={ListFilter}
            />
          </div>
        }
      >
        <div className="space-y-4 section-change">
          <SectionHeader title={t("All Events")} />
          <FilterToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("Search events")}
            filters={calendarFilterSections}
            filterValues={calendarFilterValues}
            onFiltersChange={handleCalendarFiltersChange}
            summary={`${t("Showing")} ${visibleCount.toLocaleString()} ${t("of")} ${events.length.toLocaleString()} ${t("events")}`}
            trailing={
              <>
                <DataTableDisplayPanel className="w-64">
                  <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-secondary/35 px-3 py-2">
                    <Label
                      htmlFor="calendar-show-all"
                      className="text-sm font-medium"
                    >
                      {t("Show all calendars")}
                    </Label>
                    <Switch
                      id="calendar-show-all"
                      checked={showAllCalendars}
                      onCheckedChange={handleShowAllCalendarsChange}
                    />
                  </div>
                </DataTableDisplayPanel>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("Export Calendar")}
                  onClick={() => setExportOpen(true)}
                >
                  <Download className="h-4 w-4" />
                </Button>
              </>
            }
          />

          <div className="space-y-3">
            <div className="space-y-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex min-w-0 flex-wrap items-center gap-2 max-[640px]:justify-between">
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={t("Previous")}
                      onClick={() => navigateCalendar("prev")}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => navigateCalendar("today")}
                    >
                      {t("Today")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={t("Next")}
                      onClick={() => navigateCalendar("next")}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                  <h2 className="min-w-0 flex-1 text-base font-semibold max-[640px]:text-right">
                    {calendarTitle || t("Calendar")}
                  </h2>

                  <Select
                    value={currentView}
                    onValueChange={(value) => changeView(value as CalendarView)}
                  >
                    <SelectTrigger className="w-[13rem] xl:hidden max-[640px]:basis-full max-[640px]:w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VIEW_OPTIONS.map((view) => (
                        <SelectItem key={view.value} value={view.value}>
                          {t(view.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={currentView}
                  onValueChange={(value) => {
                    if (value) changeView(value as CalendarView);
                  }}
                  className="hidden shrink-0 gap-0 rounded-md xl:flex xl:justify-end"
                  aria-label={t("Calendar views")}
                >
                  {VIEW_OPTIONS.map((view) => (
                    <ToggleGroupItem
                      key={view.value}
                      value={view.value}
                      className="h-[var(--control-h)] rounded-none border-l-0 shadow-none first:rounded-l-md first:border-l last:rounded-r-md"
                    >
                      {t(view.label)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              {hasLayoutOverrides ? (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {t(
                      "Drag any divider line to resize a column or row. Double-click a divider to auto-fit that column or row.",
                    )}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetCalendarLayout}
                    className="h-[var(--control-h)] gap-1.5 text-xs"
                    aria-label={t("Reset calendar layout")}
                    title={t("Reset calendar layout")}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("Reset layout")}
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Drag any divider line to resize a column or row. Double-click a divider to auto-fit that column or row.",
                  )}
                </p>
              )}
            </div>

            <div
              ref={calendarShellRef}
              className={`korvin-calendar-shell korvin-calendar-view-${currentView}`}
              style={calendarShellStyle}
            >
              <FullCalendar
                ref={calendarRef}
                plugins={[
                  dayGridPlugin,
                  timeGridPlugin,
                  listPlugin,
                  interactionPlugin,
                  resourceTimelinePlugin,
                ]}
                schedulerLicenseKey={
                  import.meta.env.VITE_FULLCALENDAR_SCHEDULER_LICENSE_KEY ||
                  "CC-Attribution-NonCommercial-NoDerivatives"
                }
                initialView={currentView}
                headerToolbar={false}
                height="auto"
                nowIndicator
                selectable={canEdit}
                editable={canEdit}
                eventStartEditable={canEdit}
                eventDurationEditable={canEdit}
                selectMirror
                firstDay={1}
                slotMinTime="06:00:00"
                slotMaxTime="22:00:00"
                eventMinHeight={26}
                eventShortHeight={26}
                resources={resources}
                events={fullCalendarEvents}
                datesSet={handleDatesSet}
                select={handleSelect}
                eventClick={handleEventClick}
                eventDrop={handleEventDrop}
                eventResize={handleEventResize}
                eventDisplay="block"
                displayEventTime
                slotEventOverlap={false}
                views={{
                  dayGridMonth: {
                    // Cap the visible event rows per day so a packed day stays
                    // scannable; remaining events surface in the "+N more"
                    // popover which gives them full breathing room.
                    dayMaxEventRows: 6,
                  },
                  timeGridWeek: {
                    dayMaxEvents: false,
                    dayMaxEventRows: false,
                  },
                  timeGridDay: {
                    dayMaxEvents: false,
                    dayMaxEventRows: false,
                  },
                  resourceTimelineDay: {
                    slotDuration: "01:00:00",
                    eventMinWidth: calendarSizing.eventMinWidth,
                    slotMinWidth: calendarSizing.slotMinWidth,
                    resourceAreaWidth: "180px",
                  },
                  resourceTimelineWeek: {
                    slotDuration: "12:00:00",
                    eventMinWidth: calendarSizing.eventMinWidth,
                    slotMinWidth: calendarSizing.slotMinWidth,
                    resourceAreaWidth: "180px",
                  },
                  resourceTimelineMonth: {
                    slotDuration: { days: 1 },
                    eventMinWidth: calendarSizing.eventMinWidth,
                    slotMinWidth: calendarSizing.slotMinWidth,
                    resourceAreaWidth: "180px",
                  },
                }}
              />
            </div>
          </div>

          {hasResolved && visibleEvents.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-secondary/25 p-6 text-center text-sm text-muted-foreground">
              {t("No events match the current calendar selection.")}
            </div>
          ) : null}
        </div>
      </ServicePageShell>

      {hasOrganization && canEdit ? (
        <CalendarEventDialog
          open={eventDialogOpen}
          event={editingEvent}
          preset={dialogPreset}
          calendars={calendars}
          defaultCalendarId={activeCalendarIds[0] ?? "custom"}
          onClose={() => {
            setEventDialogOpen(false);
            setEditingEvent(undefined);
            setDialogPreset(undefined);
          }}
          onSaved={() => {
            setEditingEvent(undefined);
            setDialogPreset(undefined);
          }}
        />
      ) : null}

      <CalendarEventDetailDialog
        event={selectedEvent}
        calendars={calendars}
        canEdit={canEdit}
        onClose={() => setSelectedEvent(null)}
        onEdit={(event) => {
          setSelectedEvent(null);
          setEditingEvent(event);
          setDialogPreset(undefined);
          setEventDialogOpen(true);
        }}
        onDeleted={() => setSelectedEvent(null)}
      />

      <CalendarExportDialog
        open={exportOpen}
        calendars={calendars}
        events={visibleEvents}
        selectedCalendarIds={selectedCalendarSet}
        onClose={() => setExportOpen(false)}
      />
    </>
  );
};

export default CalendarService;
