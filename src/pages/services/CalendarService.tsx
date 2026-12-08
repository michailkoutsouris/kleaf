import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import type {
  DateSelectArg,
  DatesSetArg,
  EventClickArg,
  EventDropArg,
  EventMountArg,
} from "@fullcalendar/core";
import type { EventResizeDoneArg } from "@fullcalendar/interaction";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";

import { CalendarEventDetailDialog } from "@/components/calendar/CalendarEventDetailDialog";
import { CalendarEventDialog } from "@/components/calendar/CalendarEventDialog";
import { CalendarExportDialog } from "@/components/calendar/CalendarExportDialog";
import { useCalendarLayoutResize } from "@/components/calendar/calendar-layout";
import {
  CALENDAR_VIEW_STORAGE_KEY,
  CALENDAR_VIEW_VALUES,
  VIEW_OPTIONS,
  getInitialCalendarView,
  persistCalendarView,
  readStoredCalendarView,
  sourceTitle,
  toDateInputValue,
  type CalendarView,
  type EventDialogPreset,
} from "@/components/calendar/calendar-shared";
import { LocalCalendarsDialog } from "@/components/calendar/LocalCalendarsDialog";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  DataTableDisplayPanel,
  FilterToolbar,
  type FilterValues,
} from "@/components/ui/data-table/data-table-toolbar";
import { FieldToggle } from "@/components/ui/field";
import { CalendarIcon, CaretLeftIcon, CaretRightIcon, DownloadIcon, ArrowCounterClockwiseIcon } from "@/components/ui/phosphor-icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StaleDataNotice } from "@/components/ui/state";
import { Switch } from "@/components/ui/switch";
import { useSetPageActions } from "@/context/PageActionsContext";
import { formatLocale, formatNumber, weekStartsOn } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  CalendarEventRecord,
  CalendarPageData,
  CalendarSourceId,
  CUSTOM_CALENDAR_COLOR,
  filterCalendarEvents,
  getCalendarRangeForDate,
  getDefaultVisibleCalendarIds,
  toFullCalendarEvent,
} from "@/lib/calendar-events";
import { saveCalendarEvent } from "@/lib/calendar-storage";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";

/** An event chip takes its calendar's colour as a quiet tint and edge (index.css), and names itself in full on hover. */
function dressEvent(arg: EventMountArg) {
  arg.el.style.setProperty("--kleaf-event-color", arg.backgroundColor || CUSTOM_CALENDAR_COLOR);
  arg.el.setAttribute("data-tip", arg.event.title);
}

const CalendarService = () => {
  const calendarRef = useRef<FullCalendar | null>(null);
  const calendarShellRef = useRef<HTMLDivElement | null>(null);
  const { toast } = useToast();
  const [range, setRange] = useState(() => getCalendarRangeForDate());
  const [calendarTitle, setCalendarTitle] = useState("");
  // The date FullCalendar is showing, for the title's jump-to-date picker.
  const [calendarDate, setCalendarDate] = useState<Date | undefined>();
  const [currentView, setCurrentView] = useState<CalendarView>(
    getInitialCalendarView,
  );
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<
    CalendarSourceId[]
  >([]);
  const [showAllCalendars, setShowAllCalendars] = useState(false);
  const seenCalendarIds = useRef(new Set<CalendarSourceId>());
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
  const [localCalendarsOpen, setLocalCalendarsOpen] = useState(false);

  const calendarViewStorageKey = CALENDAR_VIEW_STORAGE_KEY;

  // Bumped whenever FullCalendar re-renders (datesSet fires), so the resize
  // handles are attached to the fresh DOM.
  const [calendarLayoutTick, setCalendarLayoutTick] = useState(0);

  useEffect(() => {
    document.title = `kleaf - ${t("Calendar")}`;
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

  const {
    data: calendarData,
    isPending: isInitialLoading,
    error: calendarError,
    refetch: reloadCalendar,
  } = useRpcQuery(api.calendar.listCalendarPageData, queryArgs);

  useEffect(() => {
    if (calendarData !== undefined) {
      setStableData(calendarData as CalendarPageData);
      setHasLoadedCalendarPageData(true);
    }
  }, [calendarData]);

  const data = (calendarData as CalendarPageData | undefined) ?? stableData;
  const calendars = data?.calendars ?? [];
  const events = useMemo(() => data?.events ?? [], [data?.events]);
  const hasResolved =
    hasLoadedCalendarPageData || calendarData !== undefined;
  const allCalendarIds = useMemo(
    () => calendars.map((calendar) => calendar.id),
    [calendars],
  );

  // Calendars that show by default are selected when they first appear: on the
  // first load, and when the owner adds a local calendar.
  useEffect(() => {
    const fresh = calendars.filter((calendar) => !seenCalendarIds.current.has(calendar.id));
    if (fresh.length === 0) return;
    fresh.forEach((calendar) => seenCalendarIds.current.add(calendar.id));
    const shown = [...getDefaultVisibleCalendarIds(fresh)];
    if (shown.length > 0) {
      setSelectedCalendarIds((current) => [...new Set([...current, ...shown])]);
    }
  }, [calendars]);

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

  const { hasLayoutOverrides, resetLayout } = useCalendarLayoutResize({
    shellRef: calendarShellRef,
    view: currentView,
    events: visibleEvents,
    renderTick: calendarLayoutTick,
  });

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
      setCalendarDate(arg.view.calendar.getDate());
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
    if (rawEvent.source !== "custom" || !rawEvent.recordId || !start) {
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
        color: rawEvent.color ?? CUSTOM_CALENDAR_COLOR,
      });
      toast({
        title: t("Event updated"),
        description: t("The event has been updated."),
        actions: [toastLinks.calendar()],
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
    <div className="flex items-center gap-2">
      <Button type="button" variant="ghost" onClick={() => setLocalCalendarsOpen(true)}>
        <CalendarIcon />
        {t("Local calendars")}
      </Button>
      <Button type="button" variant="ghost" onClick={() => setExportOpen(true)}>
        <DownloadIcon />
        {t("Export Calendar")}
      </Button>
      <Button onClick={() => openAddEvent()}>
        <AnimatedAddIcon />
        {t("Add Event")}
      </Button>
    </div>,
  );

  const visibleCount = visibleEvents.length;

  // The time views' recipe (DESIGN.md): title and actions in the page head, one
  // toolbar (search, which calendars, display), then the calendar in its own
  // frame with the date and the view switch as its header. Drag across empty
  // time to add an event; the page head's Add Event does the same from the keyboard.
  return (
    <>
      <ServicePageShell
        title={t("Calendar")}
        showInitialSkeleton={isInitialLoading && !hasResolved}
        showFatalError={Boolean(calendarError) && !hasResolved}
        onRetry={() => void reloadCalendar?.()}
      >
        {calendarError && hasResolved ? <StaleDataNotice /> : null}
        <FilterToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("Search events")}
          filters={calendarFilterSections}
          filterValues={calendarFilterValues}
          onFiltersChange={handleCalendarFiltersChange}
          summary={`${t("Showing")} ${formatNumber(visibleCount)} ${t("of")} ${formatNumber(events.length)} ${t("events")} · ${t("Upcoming")}: ${formatNumber(data?.metrics?.upcomingEvents ?? 0)}`}
          trailing={
            <DataTableDisplayPanel className="w-72">
              <div className="grid gap-3">
                <FieldToggle label={t("Show all calendars")} htmlFor="calendar-show-all">
                  <Switch
                    id="calendar-show-all"
                    checked={showAllCalendars}
                    onCheckedChange={handleShowAllCalendarsChange}
                  />
                </FieldToggle>
                {hasLayoutOverrides ? (
                  <Button type="button" variant="outline" size="sm" onClick={resetLayout}>
                    <ArrowCounterClockwiseIcon />
                    {t("Reset layout")}
                  </Button>
                ) : null}
              </div>
            </DataTableDisplayPanel>
          }
        />

        <section className="kleaf-calendar-frame" aria-label={t("Calendar")}>
          <header className="kleaf-calendar-bar">
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("Previous")}
                onClick={() => navigateCalendar("prev")}
              >
                <CaretLeftIcon />
              </Button>
              <Button type="button" variant="outline" onClick={() => navigateCalendar("today")}>
                {t("Today")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("Next")}
                onClick={() => navigateCalendar("next")}
              >
                <CaretRightIcon />
              </Button>
            </div>
            {/* The period's title opens a calendar: pick any day to go to it. */}
            <div className="kleaf-calendar-title" aria-live="polite">
              <DatePickerField
                value={calendarDate}
                onChange={(next) => next && calendarRef.current?.getApi().gotoDate(next)}
                className="w-auto min-w-0"
                buttonVariant="ghost"
                triggerContent={<span className="truncate">{calendarTitle || t("Calendar")}</span>}
                triggerClassName="w-auto max-w-full justify-start px-2 text-[0.9375rem] font-semibold"
              />
            </div>
            <SegmentedControl
              value={currentView}
              onValueChange={changeView}
              ariaLabel={t("Calendar views")}
              className="shrink-0"
              itemClassName="h-[calc(var(--control-h)-0.25rem)]"
              items={VIEW_OPTIONS.map((view) => ({
                value: view.value,
                label: t(view.label),
                content: t(view.label),
              }))}
            />
          </header>

          {hasResolved && events.length > 0 && visibleCount === 0 ? (
            <p className="kleaf-calendar-note" role="status">
              {t("No events match the current calendar selection.")}
            </p>
          ) : null}

          <div
            ref={calendarShellRef}
            className={`kleaf-calendar-shell kleaf-calendar-view-${currentView}`}
          >
            <FullCalendar
              ref={calendarRef}
              plugins={[
                dayGridPlugin,
                timeGridPlugin,
                listPlugin,
                interactionPlugin,
              ]}
              initialView={currentView}
              headerToolbar={false}
              height="100%"
              expandRows
              nowIndicator
              selectable
              editable
              eventStartEditable
              eventDurationEditable
              selectMirror
              eventInteractive
              firstDay={weekStartsOn()}
              locale={formatLocale()}
              slotMinTime="06:00:00"
              slotMaxTime="22:00:00"
              scrollTime="08:00:00"
              eventMinHeight={22}
              eventShortHeight={30}
              allDayText={t("All-day")}
              noEventsText={t("Nothing scheduled this week.")}
              moreLinkText={(count) => `+${formatNumber(count)}`}
              events={fullCalendarEvents}
              datesSet={handleDatesSet}
              select={handleSelect}
              eventClick={handleEventClick}
              eventDrop={handleEventDrop}
              eventResize={handleEventResize}
              eventDidMount={dressEvent}
              eventDisplay="block"
              displayEventTime
              slotEventOverlap={false}
              views={{
                // A packed day keeps what fits and puts the rest behind its "+N" link.
                dayGridMonth: { dayMaxEvents: true },
                timeGridWeek: { dayMaxEvents: false, dayMaxEventRows: false },
                timeGridDay: { dayMaxEvents: false, dayMaxEventRows: false },
              }}
            />
          </div>
        </section>
      </ServicePageShell>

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

      <CalendarEventDetailDialog
        event={selectedEvent}
        calendars={calendars}
        onClose={() => setSelectedEvent(null)}
        onEdit={(event) => {
          setSelectedEvent(null);
          setEditingEvent(event);
          setDialogPreset(undefined);
          setEventDialogOpen(true);
        }}
        onDeleted={() => setSelectedEvent(null)}
      />

      <LocalCalendarsDialog
        open={localCalendarsOpen}
        calendars={calendars}
        onClose={() => setLocalCalendarsOpen(false)}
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
