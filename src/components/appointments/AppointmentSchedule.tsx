import { useEffect, useMemo, useRef, useState } from "react";

import AppointmentsTable from "@/components/appointments/AppointmentsTable";
import { DEFAULT_STAFF_COLOR } from "@/components/calendar/calendar-shared";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { CalendarCheckIcon, CalendarBlankIcon, CalendarIcon, CalendarXIcon, CaretLeftIcon, CaretRightIcon, ColumnsIcon, ListBulletsIcon, LockSimpleIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { EmptyState } from "@/components/ui/state";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  canMoveScheduleItem,
  isScheduleClosure,
  normalizeSlotMinutes,
  normalizeStaffWorkingHours,
  type ScheduleSettings,
  type ScheduleInteractionMode,
  staffClosureBlocks,
  timeToMinutes,
} from "@/lib/appointment-scheduling";
import { formatDate, weekStartsOn } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import type { LocationRecord } from "@/lib/locations-storage";
import type { Personnel, StoreCatalogItem } from "@/lib/storage";
import {
  saveServiceAppointment,
  type ServiceAppointmentRecord,
} from "@/lib/appointments-storage";
import { cn } from "@/lib/utils";

type ScheduleView = "day" | "week" | "list";

/** The schedule rules the grid generates start times from, the staff closure rules included. */
type SchedulePolicy = Pick<
  ScheduleSettings,
  "slotMinutes" | "backToBack" | "bufferMinutes" | "anchorMode" | "staffClosures"
>;

type Props = {
  appointments: ServiceAppointmentRecord[];
  personnel: Personnel[];
  services: StoreCatalogItem[];
  locations: LocationRecord[];
  onEdit: (appointment: ServiceAppointmentRecord) => void;
  onEditClosure: (closure: ServiceAppointmentRecord) => void;
  onCreate: (
    start: Date,
    end?: Date,
    personnelId?: string,
    locationId?: string,
  ) => void;
  onCreateClosure: (
    start: Date,
    end: Date,
    personnelId: string,
    locationId?: string,
  ) => void;
  bookingPolicy?: Partial<SchedulePolicy> | null;
};

type ScheduleColumn = {
  key: string;
  date: Date;
  person: Personnel;
  locationId?: string;
};

type ClosureDraft = {
  columnKey: string;
  startMinute: number;
  endMinute: number;
};

type ScheduleDropReason =
  | "invalid-column"
  | "outside-hours"
  | "slot-unavailable"
  | "conflict"
  | "past";

type ScheduleDragTarget = {
  columnKey: string;
  startMinute: number;
  endMinute: number;
  valid: boolean;
  reason?: ScheduleDropReason;
};

type ScheduleDragState = {
  appointment: ServiceAppointmentRecord;
  pointerId: number;
  startX: number;
  startY: number;
  grabOffsetMinutes: number;
  validColumnKeys: Set<string>;
  dragging: boolean;
  target: ScheduleDragTarget | null;
};

type QuickCreateTarget = {
  columnKey: string;
  startMinute: number;
  endMinute: number;
};

const STORAGE_KEY = "kleaf:appointments:orario-schedule";
// Two pixels a minute: an hour is 120px, so a working day fits about two screens.
const PIXELS_PER_MINUTE = 2;
const GRID_TOP_GAP = 12;
const GRID_BOTTOM_GAP = 12;
const EVENT_GAP = 1;
const MIN_EVENT_HEIGHT = 22;
/** Under this height an appointment shows its time and name on one line. */
const COMPACT_EVENT_HEIGHT = 40;
const DRAG_THRESHOLD_PX = 5;
const DEFAULT_START = 8 * 60;
const DEFAULT_END = 18 * 60;
const DEFAULT_BOOKING_POLICY: SchedulePolicy = {
  slotMinutes: 30,
  backToBack: "off",
  bufferMinutes: 0,
  anchorMode: "clock",
  staffClosures: [],
};

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return startOfDay(next);
}

function startOfWeek(date: Date): Date {
  const next = startOfDay(date);
  return addDays(next, -((next.getDay() - weekStartsOn() + 7) % 7));
}

function dateKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}`;
}

function dateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function daySchedule(person: Personnel, date: Date) {
  const hours = normalizeStaffWorkingHours(person.workingHours);
  const override = hours[`date:${dateKey(date)}`];
  const weekday = date.getDay() === 0 ? "7" : String(date.getDay());
  return override ?? hours[weekday];
}

function formatTime(minutes: number): string {
  const normalized = Math.max(0, Math.min(24 * 60, minutes));
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60,
  ).padStart(2, "0")}`;
}


function appointmentEnd(appointment: ServiceAppointmentRecord): Date {
  const start = new Date(appointment.scheduledStart);
  return appointment.scheduledEnd
    ? new Date(appointment.scheduledEnd)
    : new Date(
        start.getTime() + (appointment.durationMinutes ?? 30) * 60_000,
      );
}

function appointmentDuration(appointment: ServiceAppointmentRecord): number {
  const start = new Date(appointment.scheduledStart);
  return Math.max(
    5,
    (appointmentEnd(appointment).getTime() - start.getTime()) / 60_000,
  );
}

function appointmentFitsStaff(
  appointment: ServiceAppointmentRecord,
  person: Personnel,
): boolean {
  if (isScheduleClosure(appointment.source)) {
    return appointment.personnelPublicId === person.id;
  }
  if (!appointment.servicePublicId || !person.bookableServiceIds?.length) {
    return true;
  }
  return person.bookableServiceIds.includes(appointment.servicePublicId);
}

function overlaps(
  startMinute: number,
  endMinute: number,
  candidate: ServiceAppointmentRecord,
  bufferMinutes: number,
): boolean {
  const candidateStart = minutesOfDay(new Date(candidate.scheduledStart));
  const candidateEnd = minutesOfDay(appointmentEnd(candidate));
  return (
    startMinute < candidateEnd + bufferMinutes &&
    endMinute > candidateStart - bufferMinutes
  );
}

function overlapsScheduleBreak(
  startMinute: number,
  endMinute: number,
  schedule: ReturnType<typeof daySchedule>,
): boolean {
  if (!schedule?.breakStart || !schedule.breakEnd) return false;
  const breakStart = timeToMinutes(schedule.breakStart);
  const breakEnd = timeToMinutes(schedule.breakEnd);
  return startMinute < breakEnd && endMinute > breakStart;
}

function isSameDay(left: Date, right: Date): boolean {
  return dateKey(left) === dateKey(right);
}

function readPreferences() {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as {
      view?: ScheduleView;
      selectedStaffIds?: string[];
      weekStaffId?: string;
      dragLocked?: boolean;
      interactionMode?: ScheduleInteractionMode;
      locationId?: string;
    };
  } catch {
    return {};
  }
}

function AppointmentCard({
  appointment,
  person,
  service,
  rangeStart,
  interactionMode,
  onEdit,
  isDragging,
  isSaving,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  appointment: ServiceAppointmentRecord;
  person: Personnel;
  service?: StoreCatalogItem;
  rangeStart: number;
  interactionMode: ScheduleInteractionMode;
  onEdit: () => void;
  isDragging: boolean;
  isSaving: boolean;
  onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => void;
}) {
  const start = new Date(appointment.scheduledStart);
  const end = appointmentEnd(appointment);
  const duration = appointmentDuration(appointment);
  const top =
    GRID_TOP_GAP + (minutesOfDay(start) - rangeStart) * PIXELS_PER_MINUTE;
  const height = Math.max(
    MIN_EVENT_HEIGHT,
    duration * PIXELS_PER_MINUTE - EVENT_GAP * 2,
  );
  const color = person.calendarColor || DEFAULT_STAFF_COLOR;
  const { formatAmount } = useOrganizationCurrency();
  const price = Number.isFinite(appointment.totalPrice) ? formatAmount(appointment.totalPrice) : null;
  const isClosure = isScheduleClosure(appointment.source);
  const draggable =
    canMoveScheduleItem(appointment.source, interactionMode);

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={(event) => {
        event.stopPropagation();
        onEdit();
      }}
      className={cn(
        "kleaf-schedule-event",
        isClosure && "is-closure",
        draggable && "is-draggable",
        isDragging && "is-dragging",
        isSaving && "is-saving",
      )}
      style={{
        "--event-top": `${top}px`,
        "--event-height": `${height}px`,
        "--event-color": color,
        touchAction: isDragging ? "none" : "manipulation",
      } as React.CSSProperties}
      data-compact={height < COMPACT_EVENT_HEIGHT || undefined}
      aria-label={`${isClosure ? t("Closure") : appointment.customerName || t("Appointment")} ${formatTime(
        minutesOfDay(start),
      )}`}
    >
      <span className="kleaf-schedule-event__time">
        {formatTime(minutesOfDay(start))}–{formatTime(minutesOfDay(end))}
      </span>
      <span className="kleaf-schedule-event__customer">
        {isClosure
          ? appointment.notes || t("Closure")
          : appointment.customerName || t("Appointment")}
      </span>
      {isClosure ? (
        <span className="kleaf-schedule-event__service">
          {t("Unavailable")}
        </span>
      ) : (
        <>
          <span className="kleaf-schedule-event__service">
            {service?.customName || t("Service")}
            {appointment.durationMinutes
              ? ` · ${appointment.durationMinutes}'`
              : ""}
            {price ? ` · ${price}` : ""}
          </span>
          {appointment.bayLabel ? (
            <span className="kleaf-schedule-event__resource">
              {appointment.bayLabel}
            </span>
          ) : null}
        </>
      )}
    </button>
  );
}

function ScheduleGrid({
  columns,
  appointments,
  services,
  interactionMode,
  bookingPolicy,
  onEdit,
  onCreate,
  onCreateClosure,
}: {
  columns: ScheduleColumn[];
  appointments: ServiceAppointmentRecord[];
  services: StoreCatalogItem[];
  interactionMode: ScheduleInteractionMode;
  bookingPolicy: SchedulePolicy;
  onEdit: (appointment: ServiceAppointmentRecord) => void;
  onCreate: (
    start: Date,
    end?: Date,
    personnelId?: string,
    locationId?: string,
  ) => void;
  onCreateClosure: (
    start: Date,
    end: Date,
    personnelId: string,
    locationId?: string,
  ) => void;
}) {
  const { toast } = useToast();
  const [dragState, setDragState] = useState<ScheduleDragState | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [quickCreateTarget, setQuickCreateTarget] =
    useState<QuickCreateTarget | null>(null);
  const [closureDraft, setClosureDraft] = useState<ClosureDraft | null>(null);
  const suppressEventClickRef = useRef<string | null>(null);
  const columnRefs = useRef(new Map<string, HTMLDivElement>());
  const servicesById = useMemo(
    () => new Map(services.map((service) => [service.id, service])),
    [services],
  );
  const columnsWithEvents = useMemo(
    () =>
      columns.map((column) => ({
        ...column,
        events: appointments.filter((appointment) => {
          const start = new Date(appointment.scheduledStart);
          return (
            appointment.personnelPublicId === column.person.id &&
            isSameDay(start, column.date)
          );
        }),
      })),
    [appointments, columns],
  );

  const range = useMemo(() => {
    const starts: number[] = [];
    const ends: number[] = [];
    columnsWithEvents.forEach((column) => {
      const schedule = daySchedule(column.person, column.date);
      if (schedule?.enabled) {
        starts.push(timeToMinutes(schedule.start));
        ends.push(timeToMinutes(schedule.end));
      }
      column.events.forEach((appointment) => {
        const start = new Date(appointment.scheduledStart);
        const end = appointmentEnd(appointment);
        starts.push(minutesOfDay(start));
        ends.push(minutesOfDay(end));
      });
    });
    const start = Math.max(
      0,
      Math.floor((starts.length ? Math.min(...starts) : DEFAULT_START) / 30) *
        30,
    );
    const end = Math.min(
      24 * 60,
      Math.ceil((ends.length ? Math.max(...ends) : DEFAULT_END) / 30) * 30,
    );
    return { start, end: Math.max(start + 60, end) };
  }, [columnsWithEvents]);

  const marks = useMemo(() => {
    const result: number[] = [];
    for (let minute = range.start; minute <= range.end; minute += 30) {
      result.push(minute);
    }
    return result;
  }, [range.end, range.start]);
  const bodyHeight =
    GRID_TOP_GAP +
    (range.end - range.start) * PIXELS_PER_MINUTE +
    GRID_BOTTOM_GAP;

  const pointerMinute = (
    clientY: number,
    bounds: DOMRect,
    options: { allowEnd?: boolean } = {},
  ) => {
    const raw =
      range.start + (clientY - bounds.top - GRID_TOP_GAP) / PIXELS_PER_MINUTE;
    return Math.max(
      range.start,
      Math.min(
        options.allowEnd ? range.end : range.end - 15,
        Math.round(raw / 15) * 15,
      ),
    );
  };

  const registerColumn = (key: string, node: HTMLDivElement | null) => {
    if (node) columnRefs.current.set(key, node);
    else columnRefs.current.delete(key);
  };

  const columnForPointer = (clientX: number) =>
    columnsWithEvents.find((column) => {
      const node = columnRefs.current.get(column.key);
      if (!node) return false;
      const bounds = node.getBoundingClientRect();
      return clientX >= bounds.left && clientX <= bounds.right;
    }) ?? null;

  const startCandidates = (
    column: (typeof columnsWithEvents)[number],
    appointment: ServiceAppointmentRecord,
    duration: number,
  ) => {
    const schedule = daySchedule(column.person, column.date);
    if (!schedule?.enabled) return [];
    const scheduleStart = timeToMinutes(schedule.start);
    const scheduleEnd = timeToMinutes(schedule.end);
    const slotMinutes = normalizeSlotMinutes(bookingPolicy.slotMinutes);
    const first =
      bookingPolicy.anchorMode === "open"
        ? scheduleStart
        : Math.ceil(scheduleStart / slotMinutes) * slotMinutes;
    const busyAppointments = column.events.filter(
      (candidate) =>
        candidate.publicId !== appointment.publicId &&
        !isScheduleClosure(candidate.source),
    );
    const candidates: number[] = [];
    for (
      let minute = first;
      minute + duration <= scheduleEnd;
      minute += slotMinutes
    ) {
      candidates.push(minute);
    }
    if (bookingPolicy.backToBack !== "off") {
      busyAppointments.forEach((candidate) => {
        const minute = minutesOfDay(appointmentEnd(candidate));
        if (minute >= scheduleStart && minute + duration <= scheduleEnd) {
          candidates.push(minute);
        }
      });
    }
    const unique = [...new Set(candidates)]
      .filter(
        (minute) =>
          !staffClosureBlocks(
            bookingPolicy.staffClosures,
            column.person.id,
            dateKey(column.date),
            minute,
            minute + duration,
          ),
      )
      .sort((left, right) => left - right);
    if (bookingPolicy.backToBack !== "only" || busyAppointments.length === 0) {
      return unique;
    }
    return unique.filter((minute) => {
      const endMinute = minute + duration;
      return busyAppointments.some((candidate) => {
        const candidateStart = minutesOfDay(
          new Date(candidate.scheduledStart),
        );
        const candidateEnd = minutesOfDay(appointmentEnd(candidate));
        return candidateEnd === minute || candidateStart === endMinute;
      });
    });
  };

  const targetForPointer = (
    state: ScheduleDragState,
    clientX: number,
    clientY: number,
  ): ScheduleDragTarget | null => {
    const column = columnForPointer(clientX);
    if (!column) return null;
    const node = columnRefs.current.get(column.key);
    if (!node) return null;
    const bounds = node.getBoundingClientRect();
    const duration = appointmentDuration(state.appointment);
    const rawMinute =
      range.start +
      (clientY - bounds.top - GRID_TOP_GAP) / PIXELS_PER_MINUTE -
      state.grabOffsetMinutes;
    const validColumn = state.validColumnKeys.has(column.key);
    const candidates = isScheduleClosure(state.appointment.source)
      ? Array.from(
          { length: Math.max(0, Math.floor((range.end - range.start) / 15)) },
          (_, index) => range.start + index * 15,
        ).filter((minute) => minute + duration <= range.end)
      : startCandidates(column, state.appointment, duration);
    const startMinute =
      candidates
        .slice()
        .sort(
          (left, right) =>
            Math.abs(left - rawMinute) - Math.abs(right - rawMinute),
        )[0] ?? Math.round(rawMinute / 15) * 15;
    const endMinute = startMinute + duration;
    let reason: ScheduleDropReason | undefined;
    if (!validColumn) reason = "invalid-column";
    const schedule = daySchedule(column.person, column.date);
    const scheduleStart = schedule?.enabled
      ? timeToMinutes(schedule.start)
      : Number.POSITIVE_INFINITY;
    const scheduleEnd = schedule?.enabled
      ? timeToMinutes(schedule.end)
      : Number.NEGATIVE_INFINITY;
    if (
      !reason &&
      (!schedule?.enabled ||
        rawMinute < scheduleStart ||
        rawMinute + duration > scheduleEnd ||
        startMinute < scheduleStart ||
        endMinute > scheduleEnd ||
        overlapsScheduleBreak(startMinute, endMinute, schedule) ||
        (!isScheduleClosure(state.appointment.source) &&
          staffClosureBlocks(
            bookingPolicy.staffClosures,
            column.person.id,
            dateKey(column.date),
            startMinute,
            endMinute,
          )))
    ) {
      reason = "outside-hours";
    }
    if (
      !reason &&
      !isScheduleClosure(state.appointment.source) &&
      !candidates.includes(startMinute)
    ) {
      reason = "slot-unavailable";
    }
    const start = new Date(column.date);
    start.setHours(
      Math.floor(startMinute / 60),
      startMinute % 60,
      0,
      0,
    );
    if (!reason && start.getTime() < Date.now() - 60_000) reason = "past";
    const bufferMinutes = isScheduleClosure(state.appointment.source)
      ? 0
      : Math.max(0, bookingPolicy.bufferMinutes);
    if (
      !reason &&
      column.events.some(
        (candidate) =>
          candidate.publicId !== state.appointment.publicId &&
          overlaps(startMinute, endMinute, candidate, bufferMinutes),
      )
    ) {
      reason = "conflict";
    }
    return {
      columnKey: column.key,
      startMinute,
      endMinute,
      valid: !reason,
      reason,
    };
  };

  const moveScheduleItem = async (
    appointment: ServiceAppointmentRecord,
    target: ScheduleDragTarget,
  ) => {
    const column = columnsWithEvents.find(
      (candidate) => candidate.key === target.columnKey,
    );
    if (!column || !target.valid) return;
    const start = new Date(column.date);
    start.setHours(
      Math.floor(target.startMinute / 60),
      target.startMinute % 60,
      0,
      0,
    );
    const end = new Date(start.getTime() + appointmentDuration(appointment) * 60_000);
    setSavingId(appointment.publicId);
    try {
      await saveServiceAppointment(
        {
          customerId: appointment.customerPublicId ?? null,
          customerName: appointment.customerName,
          customerPhone: appointment.customerPhone,
          customerEmail: appointment.customerEmail,
          personnelId: column.person.id,
          serviceId: appointment.servicePublicId ?? null,
          durationMinutes: appointment.durationMinutes,
          totalPrice: appointment.totalPrice,
          source: appointment.source,
          locationId: column.locationId ?? appointment.locationId ?? null,
          scheduledStart: dateTime(start),
          scheduledEnd: dateTime(end),
          bayLabel: appointment.bayLabel,
          status: appointment.status,
          appointmentType: "service",
          notes: appointment.notes,
        },
        {
          id: appointment.publicId,
          expectedVersion: appointment.version,
        },
      );
      toast({
        title: isScheduleClosure(appointment.source)
          ? t("Closure moved")
          : t("Appointment moved"),
        description: t("The schedule was updated with the new time and staff member."),
        actions: [toastLinks.appointments()],
      });
    } catch (error) {
      toast({
        title: t("Couldn't move appointment"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSavingId(null);
    }
  };

  const showInvalidDrop = (reason?: ScheduleDropReason) => {
    toast({
      title: t("Couldn't move appointment"),
      description:
        reason === "invalid-column"
          ? t("This staff member cannot perform the appointment topic.")
          : reason === "outside-hours"
            ? t("The staff member is not working during that time.")
            : reason === "past"
              ? t("Appointments cannot be moved into the past.")
              : reason === "conflict"
                ? t("That time overlaps another appointment or closure.")
                : t("Choose one of the highlighted booking start times."),
      variant: "destructive",
    });
  };

  const beginDrag = (
    event: React.PointerEvent<HTMLButtonElement>,
    appointment: ServiceAppointmentRecord,
    sourceColumn: ScheduleColumn,
  ) => {
    if (
      event.button !== 0 ||
      savingId ||
      !canMoveScheduleItem(appointment.source, interactionMode)
    ) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const sourceLocation = sourceColumn.locationId ?? appointment.locationId;
    const validColumnKeys = new Set(
      columns
        .filter(
          (column) =>
            (column.locationId ?? appointment.locationId) === sourceLocation &&
            appointmentFitsStaff(appointment, column.person),
        )
        .map((column) => column.key),
    );
    setQuickCreateTarget(null);
    setDragState({
      appointment,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      grabOffsetMinutes: Math.max(
        0,
        (event.clientY - bounds.top) / PIXELS_PER_MINUTE,
      ),
      validColumnKeys,
      dragging: false,
      target: null,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const updateDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const moved =
      Math.hypot(
        event.clientX - dragState.startX,
        event.clientY - dragState.startY,
      ) >= DRAG_THRESHOLD_PX;
    if (!dragState.dragging && !moved) return;
    event.preventDefault();
    const target = targetForPointer(dragState, event.clientX, event.clientY);
    setDragState((current) =>
      current ? { ...current, dragging: true, target } : current,
    );
  };

  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const state = dragState;
    setDragState(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!state.dragging) return;
    event.preventDefault();
    suppressEventClickRef.current = state.appointment.publicId;
    if (!state.target?.valid) {
      showInvalidDrop(state.target?.reason);
      return;
    }
    const currentStart = new Date(state.appointment.scheduledStart);
    const currentColumnKey = `${state.appointment.personnelPublicId}:${dateKey(
      currentStart,
    )}`;
    if (
      state.target.columnKey === currentColumnKey &&
      state.target.startMinute === minutesOfDay(currentStart)
    ) {
      return;
    }
    void moveScheduleItem(state.appointment, state.target);
  };

  const updateQuickCreate = (
    event: React.PointerEvent<HTMLDivElement>,
    column: (typeof columnsWithEvents)[number],
  ) => {
    if (
      interactionMode !== "appointment" ||
      dragState?.dragging ||
      savingId ||
      (event.target as HTMLElement | null)?.closest(
        ".kleaf-schedule-event, .kleaf-schedule-quick-create",
      )
    ) {
      setQuickCreateTarget(null);
      return;
    }
    const schedule = daySchedule(column.person, column.date);
    if (!schedule?.enabled) {
      setQuickCreateTarget(null);
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const rawMinute =
      range.start +
      (event.clientY - bounds.top - GRID_TOP_GAP) / PIXELS_PER_MINUTE;
    const slotMinutes = normalizeSlotMinutes(bookingPolicy.slotMinutes);
    const bookableDurations = services
      .filter(
        (service) =>
          service.isActive !== false &&
          service.isPotentialSale !== false &&
          (!column.person.bookableServiceIds?.length ||
            column.person.bookableServiceIds.includes(service.id)),
      )
      .map(
        (service) =>
          column.person.bookableServiceOverrides?.[service.id]
            ?.durationMinutes ??
          service.appointmentDurationMinutes ??
          slotMinutes,
      )
      .filter((duration) => duration >= 5);
    const targetDuration = bookableDurations.length
      ? Math.min(...bookableDurations)
      : slotMinutes;
    const scheduleStart = timeToMinutes(schedule.start);
    const scheduleEnd = timeToMinutes(schedule.end);
    if (rawMinute < scheduleStart || rawMinute >= scheduleEnd) {
      setQuickCreateTarget(null);
      return;
    }
    const first =
      bookingPolicy.anchorMode === "open"
        ? scheduleStart
        : Math.ceil(scheduleStart / slotMinutes) * slotMinutes;
    const starts: number[] = [];
    for (
      let minute = first;
      minute + targetDuration <= scheduleEnd;
      minute += slotMinutes
    ) {
      starts.push(minute);
    }
    const busyAppointments = column.events.filter(
      (appointment) => !isScheduleClosure(appointment.source),
    );
    if (bookingPolicy.backToBack !== "off") {
      busyAppointments.forEach((appointment) => {
        const minute = minutesOfDay(appointmentEnd(appointment));
        if (minute >= scheduleStart && minute + targetDuration <= scheduleEnd) {
          starts.push(minute);
        }
      });
    }
    const candidates = [...new Set(starts)]
      .filter((minute) => {
        const endMinute = minute + targetDuration;
        if (
          rawMinute < minute ||
          rawMinute >= endMinute ||
          overlapsScheduleBreak(minute, endMinute, schedule) ||
          staffClosureBlocks(
            bookingPolicy.staffClosures,
            column.person.id,
            dateKey(column.date),
            minute,
            endMinute,
          )
        ) {
          return false;
        }
        if (
          bookingPolicy.backToBack === "only" &&
          busyAppointments.length > 0 &&
          !busyAppointments.some((appointment) => {
            const start = minutesOfDay(new Date(appointment.scheduledStart));
            const end = minutesOfDay(appointmentEnd(appointment));
            return end === minute || start === endMinute;
          })
        ) {
          return false;
        }
        return !column.events.some((appointment) =>
          overlaps(
            minute,
            endMinute,
            appointment,
            Math.max(0, bookingPolicy.bufferMinutes),
          ),
        );
      })
      .sort(
        (left, right) =>
          Math.abs(left - rawMinute) - Math.abs(right - rawMinute),
      );
    const startMinute = candidates[0];
    if (startMinute == null) {
      setQuickCreateTarget(null);
      return;
    }
    const start = new Date(column.date);
    start.setHours(
      Math.floor(startMinute / 60),
      startMinute % 60,
      0,
      0,
    );
    if (start.getTime() < Date.now() - 60_000) {
      setQuickCreateTarget(null);
      return;
    }
    setQuickCreateTarget({
      columnKey: column.key,
      startMinute,
      endMinute: startMinute + targetDuration,
    });
  };

  if (columns.length === 0) {
    return (
      <div className="kleaf-schedule-frame">
        <EmptyState
          icon={<CalendarIcon />}
          title={t("No staff selected")}
          description={t("Select at least one staff member to view the schedule.")}
        />
      </div>
    );
  }

  const today = new Date();
  const nowMinute = minutesOfDay(today);
  // In the week view the columns are days: today's is marked.
  const showsSeveralDays = columns.some((column) => !isSameDay(column.date, columns[0].date));

  return (
    <div className="kleaf-schedule-frame">
      {/* A tab stop of its own, so the keyboard can scroll the day. */}
      <div className="kleaf-schedule-scroll" tabIndex={0} role="region" aria-label={t("Schedule")}>
        <div
          className="kleaf-schedule-grid"
          style={{
            "--schedule-columns": columns.length,
            ...(showsSeveralDays ? { "--schedule-col-min": "6rem" } : {}),
          } as React.CSSProperties}
        >
          <div className="kleaf-schedule-corner" />
          {columns.map((column) => {
            const color = column.person.calendarColor || DEFAULT_STAFF_COLOR;
            return (
              <div
                key={column.key}
                className="kleaf-schedule-column-head"
                data-today={(showsSeveralDays && isSameDay(column.date, today)) || undefined}
              >
                {showsSeveralDays ? (
                  // The week view's columns are one person's days: the chip above says whose.
                  <strong>
                    {formatDate(column.date, {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                    })}
                  </strong>
                ) : (
                  <>
                    <span
                      className="kleaf-schedule-dot"
                      style={{ "--staff-color": color } as React.CSSProperties}
                      aria-hidden="true"
                    />
                    {/* A narrow column cuts the name: the tooltip gives it whole. */}
                    <span className="min-w-0" data-tip={column.person.preferredName || column.person.fullName}>
                      <strong>
                        {column.person.preferredName || column.person.fullName}
                      </strong>
                      <small>
                        {column.person.department ||
                          column.person.officialTitleLabelEn}
                      </small>
                    </span>
                  </>
                )}
              </div>
            );
          })}

          <div
            className="kleaf-schedule-time-axis"
            style={{ height: bodyHeight }}
          >
            {marks.map((minute) => (
              <span
                key={minute}
                style={{
                  top:
                    GRID_TOP_GAP +
                    (minute - range.start) * PIXELS_PER_MINUTE,
                }}
              >
                {formatTime(minute)}
              </span>
            ))}
          </div>

          {columnsWithEvents.map((column) => {
            const schedule = daySchedule(column.person, column.date);
            const regions: Array<{ start: number; end: number }> = [];
            if (!schedule?.enabled) {
              regions.push({ start: range.start, end: range.end });
            } else {
              const start = timeToMinutes(schedule.start);
              const end = timeToMinutes(schedule.end);
              if (start > range.start) {
                regions.push({ start: range.start, end: start });
              }
              if (end < range.end) regions.push({ start: end, end: range.end });
              if (schedule.breakStart && schedule.breakEnd) {
                regions.push({
                  start: timeToMinutes(schedule.breakStart),
                  end: timeToMinutes(schedule.breakEnd),
                });
              }
            }
            const showNow =
              isSameDay(column.date, today) &&
              nowMinute >= range.start &&
              nowMinute <= range.end;
            return (
              <div
                key={column.key}
                ref={(node) => registerColumn(column.key, node)}
                className={cn(
                  "kleaf-schedule-column-body",
                  dragState?.dragging &&
                    dragState.validColumnKeys.has(column.key) &&
                    "is-drop-supported",
                  dragState?.dragging &&
                    !dragState.validColumnKeys.has(column.key) &&
                    "is-drop-unsupported",
                  interactionMode === "closure" && "is-closure-mode",
                )}
                style={{ height: bodyHeight }}
                onPointerDown={(event) => {
                  if (
                    interactionMode !== "closure" ||
                    event.button !== 0 ||
                    event.target !== event.currentTarget
                  ) {
                    return;
                  }
                  const minute = pointerMinute(
                    event.clientY,
                    event.currentTarget.getBoundingClientRect(),
                  );
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setClosureDraft({
                    columnKey: column.key,
                    startMinute: minute,
                    endMinute: minute,
                  });
                }}
                onPointerMove={(event) => {
                  if (interactionMode !== "closure") {
                    updateQuickCreate(event, column);
                    return;
                  }
                  if (
                    closureDraft?.columnKey !== column.key ||
                    !event.currentTarget.hasPointerCapture(event.pointerId)
                  ) return;
                  const minute = pointerMinute(
                    event.clientY,
                    event.currentTarget.getBoundingClientRect(),
                    { allowEnd: true },
                  );
                  setClosureDraft((current) =>
                    current?.columnKey === column.key
                      ? { ...current, endMinute: minute }
                      : current,
                  );
                }}
                onPointerUp={(event) => {
                  if (
                    interactionMode !== "closure" ||
                    closureDraft?.columnKey !== column.key
                  ) {
                    return;
                  }
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                  const draft = closureDraft;
                  setClosureDraft(null);
                  const first = Math.min(draft.startMinute, draft.endMinute);
                  const last = Math.max(draft.startMinute, draft.endMinute);
                  const endMinute = Math.min(
                    range.end,
                    last === first ? first + 30 : last,
                  );
                  const start = new Date(column.date);
                  start.setHours(Math.floor(first / 60), first % 60, 0, 0);
                  const end = new Date(column.date);
                  end.setHours(
                    Math.floor(endMinute / 60),
                    endMinute % 60,
                    0,
                    0,
                  );
                  onCreateClosure(
                    start,
                    end,
                    column.person.id,
                    column.locationId,
                  );
                }}
                onPointerCancel={() => {
                  setClosureDraft(null);
                  setQuickCreateTarget(null);
                }}
                onPointerLeave={() =>
                  setQuickCreateTarget((current) =>
                    current?.columnKey === column.key ? null : current,
                  )
                }
              >
                {marks.map((minute) => (
                  <span
                    key={minute}
                    className="kleaf-schedule-grid-line"
                    data-half={minute % 60 !== 0 || undefined}
                    style={{
                      top:
                        GRID_TOP_GAP +
                        (minute - range.start) * PIXELS_PER_MINUTE,
                    }}
                    aria-hidden="true"
                  />
                ))}
                {regions.map((region, index) => (
                  <span
                    key={`${region.start}-${region.end}-${index}`}
                    className="kleaf-schedule-off-hours"
                    style={{
                      top:
                        GRID_TOP_GAP +
                        (region.start - range.start) * PIXELS_PER_MINUTE,
                      height: Math.max(
                        1,
                        (region.end - region.start) * PIXELS_PER_MINUTE,
                      ),
                    }}
                    aria-hidden="true"
                  />
                ))}
                {showNow ? (
                  <span
                    className="kleaf-schedule-now-line"
                    style={{
                      top:
                        GRID_TOP_GAP +
                        (nowMinute - range.start) * PIXELS_PER_MINUTE,
                    }}
                    aria-hidden="true"
                  />
                ) : null}
                {dragState?.dragging &&
                dragState.target?.columnKey === column.key &&
                dragState.validColumnKeys.has(column.key) ? (
                  <span
                    className={cn(
                      "kleaf-schedule-drag-preview",
                      !dragState.target.valid && "is-invalid",
                    )}
                    style={{
                      top:
                        GRID_TOP_GAP +
                        (dragState.target.startMinute - range.start) *
                          PIXELS_PER_MINUTE,
                      height: Math.max(
                        MIN_EVENT_HEIGHT,
                        (dragState.target.endMinute -
                          dragState.target.startMinute) *
                          PIXELS_PER_MINUTE -
                          EVENT_GAP * 2,
                      ),
                    }}
                    aria-hidden="true"
                  >
                    {formatTime(dragState.target.startMinute)}–
                    {formatTime(dragState.target.endMinute)}
                  </span>
                ) : null}
                {quickCreateTarget?.columnKey === column.key &&
                !dragState?.dragging &&
                interactionMode === "appointment" ? (
                  <button
                    type="button"
                    className="kleaf-schedule-quick-create"
                    style={{
                      top:
                        GRID_TOP_GAP +
                        (quickCreateTarget.startMinute - range.start) *
                          PIXELS_PER_MINUTE,
                      height: Math.max(
                        MIN_EVENT_HEIGHT,
                        (quickCreateTarget.endMinute -
                          quickCreateTarget.startMinute) *
                          PIXELS_PER_MINUTE -
                          EVENT_GAP * 2,
                      ),
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                    onPointerMove={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      const start = new Date(column.date);
                      start.setHours(
                        Math.floor(quickCreateTarget.startMinute / 60),
                        quickCreateTarget.startMinute % 60,
                        0,
                        0,
                      );
                      const end = new Date(column.date);
                      end.setHours(
                        Math.floor(quickCreateTarget.endMinute / 60),
                        quickCreateTarget.endMinute % 60,
                        0,
                        0,
                      );
                      setQuickCreateTarget(null);
                      onCreate(
                        start,
                        end,
                        column.person.id,
                        column.locationId,
                      );
                    }}
                    aria-label={`${t("New appointment")} ${formatTime(
                      quickCreateTarget.startMinute,
                    )}`}
                  >
                    <PlusIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {formatTime(quickCreateTarget.startMinute)}–
                      {formatTime(quickCreateTarget.endMinute)}
                    </span>
                  </button>
                ) : null}
                {closureDraft?.columnKey === column.key ? (
                  <span
                    className="kleaf-schedule-closure-draft"
                    style={{
                      top:
                        GRID_TOP_GAP +
                        (Math.min(
                          closureDraft.startMinute,
                          closureDraft.endMinute,
                        ) -
                          range.start) *
                          PIXELS_PER_MINUTE,
                      height: Math.max(
                        2,
                        Math.abs(
                          closureDraft.endMinute - closureDraft.startMinute,
                        ) * PIXELS_PER_MINUTE,
                      ),
                    }}
                    aria-hidden="true"
                  >
                    {formatTime(
                      Math.min(
                        closureDraft.startMinute,
                        closureDraft.endMinute,
                      ),
                    )}
                    –
                    {formatTime(
                      Math.max(
                        closureDraft.startMinute,
                        closureDraft.endMinute,
                      ),
                    )}
                  </span>
                ) : null}
                {column.events.map((appointment) => (
                  <AppointmentCard
                    key={appointment.publicId}
                    appointment={appointment}
                    person={column.person}
                    service={
                      appointment.servicePublicId
                        ? servicesById.get(appointment.servicePublicId)
                        : undefined
                    }
                    rangeStart={range.start}
                    interactionMode={interactionMode}
                    isDragging={
                      dragState?.dragging === true &&
                      dragState.appointment.publicId === appointment.publicId
                    }
                    isSaving={savingId === appointment.publicId}
                    onEdit={() => {
                      if (
                        suppressEventClickRef.current === appointment.publicId
                      ) {
                        suppressEventClickRef.current = null;
                        return;
                      }
                      onEdit(appointment);
                    }}
                    onPointerDown={(event) =>
                      beginDrag(event, appointment, column)
                    }
                    onPointerMove={updateDrag}
                    onPointerUp={finishDrag}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AppointmentSchedule({
  appointments,
  personnel,
  services,
  locations,
  bookingPolicy,
  onEdit,
  onEditClosure,
  onCreate,
  onCreateClosure,
}: Props) {
  useLanguage();
  const activePersonnel = useMemo(
    () => personnel.filter((person) => person.employmentStatus === "active"),
    [personnel],
  );
  const preferences = useMemo(readPreferences, []);
  const [view, setView] = useState<ScheduleView>(preferences.view ?? "day");
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const [locationId, setLocationId] = useState(preferences.locationId ?? "all");
  const activeLocations = useMemo(
    () => locations.filter((location) => location.isActive !== false),
    [locations],
  );
  const visiblePersonnel = useMemo(
    () =>
      locationId === "all"
        ? activePersonnel
        : activePersonnel.filter((person) => person.locationId === locationId),
    [activePersonnel, locationId],
  );
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>(
    preferences.selectedStaffIds?.length
      ? preferences.selectedStaffIds
      : visiblePersonnel.map((person) => person.id),
  );
  const [weekStaffId, setWeekStaffId] = useState(
    preferences.weekStaffId ?? visiblePersonnel[0]?.id ?? "",
  );
  const [interactionMode, setInteractionMode] = useState<ScheduleInteractionMode>(
    preferences.interactionMode ??
      (preferences.dragLocked ? "locked" : "appointment"),
  );
  const resolvedBookingPolicy = {
    ...DEFAULT_BOOKING_POLICY,
    ...bookingPolicy,
    slotMinutes: normalizeSlotMinutes(
      bookingPolicy?.slotMinutes ?? DEFAULT_BOOKING_POLICY.slotMinutes,
    ),
    bufferMinutes: Math.max(
      0,
      bookingPolicy?.bufferMinutes ?? DEFAULT_BOOKING_POLICY.bufferMinutes,
    ),
  };

  useEffect(() => {
    const known = new Set(visiblePersonnel.map((person) => person.id));
    setSelectedStaffIds((current) => {
      const valid = current.filter((id) => known.has(id));
      return valid.length || visiblePersonnel.length === 0
        ? valid
        : visiblePersonnel.map((person) => person.id);
    });
    if (!known.has(weekStaffId)) setWeekStaffId(visiblePersonnel[0]?.id ?? "");
  }, [visiblePersonnel, weekStaffId]);

  useEffect(() => {
    if (
      locationId !== "all" &&
      !activeLocations.some((location) => location.publicId === locationId)
    ) {
      setLocationId("all");
    }
  }, [activeLocations, locationId]);

  const persist = (patch: Record<string, unknown>) => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        view,
        selectedStaffIds,
        weekStaffId,
        interactionMode,
        locationId,
        ...patch,
      }),
    );
  };

  const selectedPeople = visiblePersonnel.filter((person) =>
    selectedStaffIds.includes(person.id),
  );
  const weekPerson =
    visiblePersonnel.find((person) => person.id === weekStaffId) ??
    selectedPeople[0];
  const columns: ScheduleColumn[] =
    view === "week" && weekPerson
      ? Array.from({ length: 7 }, (_, index) => {
          const columnDate = addDays(startOfWeek(date), index);
          return {
            key: `${weekPerson.id}:${dateKey(columnDate)}`,
            date: columnDate,
            person: weekPerson,
            locationId:
              locationId === "all" ? weekPerson.locationId ?? undefined : locationId,
          };
        })
      : selectedPeople.map((person) => ({
          key: `${person.id}:${dateKey(date)}`,
          date,
          person,
          locationId:
            locationId === "all" ? person.locationId ?? undefined : locationId,
        }));
  const visibleAppointments =
    locationId === "all"
      ? appointments
      : appointments.filter(
          (appointment) => appointment.locationId === locationId,
        );
  const selectedAppointmentStaffIds =
    view === "week"
      ? weekPerson
        ? [weekPerson.id]
        : []
      : selectedStaffIds;
  const scheduleAppointments = visibleAppointments.filter(
    (appointment) =>
      typeof appointment.personnelPublicId === "string" &&
      selectedAppointmentStaffIds.includes(appointment.personnelPublicId),
  );

  const navigate = (direction: -1 | 0 | 1) => {
    if (direction === 0) {
      setDate(startOfDay(new Date()));
      return;
    }
    setDate((current) => addDays(current, direction * (view === "week" ? 7 : 1)));
  };

  const dateLabel =
    view === "week"
      ? `${formatDate(startOfWeek(date), { day: "numeric", month: "short" })} – ${formatDate(
          addDays(startOfWeek(date), 6),
          { day: "numeric", month: "short", year: "numeric" },
        )}`
      : formatDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="space-y-3">
      <div className="kleaf-schedule-toolbar">
        <div className="kleaf-schedule-datebar">
          <div className="kleaf-schedule-navigation">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate(-1)}
              aria-label={t("Previous")}
            >
              <CaretLeftIcon />
            </Button>
            <Button variant="outline" onClick={() => navigate(0)}>
              {t("Today")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate(1)}
              aria-label={t("Next")}
            >
              <CaretRightIcon />
            </Button>
          </div>
          <DatePickerField
            value={date}
            onChange={(next) => next && setDate(startOfDay(next))}
            className="w-auto min-w-0"
            buttonVariant="ghost"
            triggerContent={dateLabel}
            triggerClassName="w-auto max-w-full justify-start px-2 font-semibold"
            displayFormat={{ dateStyle: "medium" }}
            align="start"
          />
        </div>

        <div
          className="kleaf-schedule-toolbar-actions"
          data-has-mode={view !== "list" || undefined}
        >
          <div className="kleaf-schedule-location-control">
            <Select
              value={locationId}
              onValueChange={(value) => {
                setLocationId(value);
                persist({ locationId: value });
              }}
            >
              <SelectTrigger className="w-full" aria-label={t("Location")}>
                <SelectValue placeholder={t("Location")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All locations")}</SelectItem>
                {activeLocations.map((location) => (
                  <SelectItem key={location.publicId} value={location.publicId}>
                    {location.name}
                    {location.code ? ` · ${location.code}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {view !== "list" ? (
            <SegmentedControl
              square
              value={interactionMode}
              onValueChange={(value) => {
                setInteractionMode(value);
                persist({ interactionMode: value });
              }}
              className="kleaf-schedule-mode-toggle"
              ariaLabel={t("Schedule interaction mode")}
              items={[
                {
                  value: "locked",
                  label: t("Locked mode"),
                  content: <LockSimpleIcon className="h-4 w-4" />,
                },
                {
                  value: "appointment",
                  label: t("Appointment mode"),
                  content: <CalendarCheckIcon className="h-4 w-4" />,
                },
                {
                  value: "closure",
                  label: t("Closure mode"),
                  content: <CalendarXIcon className="h-4 w-4" />,
                },
              ]}
            />
          ) : null}
          <SegmentedControl
            square
            value={view}
            onValueChange={(value) => {
              setView(value);
              persist({ view: value });
            }}
            className="kleaf-schedule-view-toggle"
            ariaLabel={t("Schedule views")}
            items={[
                {
                  value: "day",
                  label: t("Day view"),
                  content: <CalendarBlankIcon className="h-4 w-4" />,
                },
                {
                  value: "week",
                  label: t("Week view"),
                  content: <ColumnsIcon className="h-4 w-4" />,
                },
                {
                  value: "list",
                  label: t("List view"),
                  content: <ListBulletsIcon className="h-4 w-4" />,
                },
            ]}
          />
        </div>
      </div>

      <div className="kleaf-schedule-staff" role="group" aria-label={t("Staff members")}>
        {visiblePersonnel.map((person) => {
          const selected =
            view === "week"
              ? weekPerson?.id === person.id
              : selectedStaffIds.includes(person.id);
          return (
            <Toggle
              key={person.id}
              variant="outline"
              className="kleaf-schedule-staff-chip"
              pressed={selected}
              onClick={() => {
                if (view === "week") {
                  setWeekStaffId(person.id);
                  persist({ weekStaffId: person.id });
                  return;
                }
                const ids = selected
                  ? selectedStaffIds.filter((id) => id !== person.id)
                  : [...selectedStaffIds, person.id];
                setSelectedStaffIds(ids);
                persist({ selectedStaffIds: ids });
              }}
            >
              <span
                className="kleaf-schedule-dot"
                style={{ "--staff-color": person.calendarColor || DEFAULT_STAFF_COLOR } as React.CSSProperties}
                aria-hidden="true"
              />
              <span>{person.preferredName || person.fullName}</span>
            </Toggle>
          );
        })}
      </div>

      {view === "list" ? (
        <AppointmentsTable
          appointments={scheduleAppointments}
          personnel={personnel}
          services={services}
          onEdit={(appointment) =>
            isScheduleClosure(appointment.source)
              ? onEditClosure(appointment)
              : onEdit(appointment)
          }
        />
      ) : (
        <ScheduleGrid
          columns={columns}
          appointments={scheduleAppointments}
          services={services}
          interactionMode={interactionMode}
          bookingPolicy={resolvedBookingPolicy}
          onEdit={(appointment) =>
            isScheduleClosure(appointment.source)
              ? onEditClosure(appointment)
              : onEdit(appointment)
          }
          onCreate={onCreate}
          onCreateClosure={onCreateClosure}
        />
      )}
    </div>
  );
}
