// The calendar on the business file: custom events (with recurrence), local
// calendars and the read-only projection of records from other modules.

import { expandRecurrence, normalizeRecurrence, type RecurrenceRule } from "../../../src/shared/recurrence";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import { logEntityActivity } from "../local/activity";
import { runMutation } from "../local/mutations";
import { bookings, calendarEvents, calendarSources, customers, customerSales, registerClosures, rentalAgreements, serviceAppointments, vehicles, vehicleSalesListings, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { DAY_MS, addDays, dateInTimeZone, isCalendarDate, startOfDayInTimeZone, wallClockInTimeZone, zonedDateTimeToUtc } from "../../../src/shared/business-dates";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { FREEING_APPOINTMENT_STATUSES, FREEING_BOOKING_STATUSES, FREEING_RENTAL_STATUSES } from "../../../src/shared/vocabularies";
import { hasStatus } from "../../../src/shared/vocabulary";
import type { Link } from "../../../src/shared/links";
import { BUILT_IN_CALENDARS, DEFAULT_CALENDAR_COLOR, DEFAULT_EVENT_MS, type CalendarId, type CalendarRecordTable } from "../../../src/shared/calendar";
import { findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, recordNotFound } from "../local/entity-store";

type CalendarEvent = typeof calendarEvents.$inferSelect;
type CalendarSourceRow = typeof calendarSources.$inferSelect;

/** A calendar: a built-in one is its id alone; a local one (CLS-) carries its title, colour and version. */
type CalendarSource = { id: string; title?: string; color?: string; defaultVisible: boolean; version?: number };
/** What an operation event is, as an English key the window words (service/tests/blocker-labels.test.ts checks each is translated). */
export const CALENDAR_EVENT_LABELS = ["Last purchase", "Sale", "Register closure", "Booking", "Appointment", "Rental", "Acquired", "Listed", "Sold"] as const;

type CalendarEventProjection = {
  id: string; calendarId: CalendarId; title: string; start: string; end?: string; allDay: boolean;
  editable: boolean; source: "operation" | "custom"; recordId?: string; recordTable?: CalendarRecordTable;
  /** An operation event's kind, an English key the window words before `title` (the record's name). */
  label?: (typeof CALENDAR_EVENT_LABELS)[number];
  /** Where the event's record opens. */
  link?: Link;
  status?: string; description?: string; location?: string; color?: string;
  amount?: number; recurrence?: RecurrenceRule; recurrenceMasterStart?: string; recurrenceMasterEnd?: string;
  version?: number;
};

// Built-in calendars go out as ids: the window words and colours them.
const CALENDAR_SOURCES: CalendarSource[] = BUILT_IN_CALENDARS.map(({ id, defaultVisible }) => ({ id, defaultVisible }));
const BUILT_IN_CALENDAR_SOURCE_IDS = new Set<string>(CALENDAR_SOURCES.map((s) => s.id));

/** An event's start or end as it is kept: a date, or a moment (a time with no zone is on the business's clock). */
function normalizeDateInput(value: string, which: "start" | "end", allDay: boolean, timeZone: string) {
  const next = value.trim();
  const at = isCalendarDate(value.trim()) ? new Date(startOfDayInTimeZone(next, timeZone)) : zonedDateTimeToUtc(next, timeZone);
  if (!at) throw new HttpError(400, which === "start" ? "Start date is invalid" : "End date is invalid");
  return allDay ? next.slice(0, 10) : at.toISOString();
}
function normalizeColor(value: unknown) {
  const next = toOptionalString(value);
  if (!next) return null;
  if (!/^#[0-9A-Fa-f]{6}$/.test(next)) throw new HttpError(400, "Color is invalid");
  return next;
}
/** A local calendar (CLS-): the owner names and colours it. */
function buildCustomCalendarSource(row: CalendarSourceRow) {
  return { id: row.publicId, title: row.title, color: row.color, defaultVisible: row.defaultVisible ?? true, version: row.version };
}
/** The event's repeat within the shared limits; its end date may not come before the event. */
function eventRecurrence(value: unknown, startAt: string, allDay: boolean, timeZone: string): RecurrenceRule | undefined {
  const rule = normalizeRecurrence(value);
  if (!rule) return undefined;
  const firstDay = allDay && isCalendarDate(startAt.slice(0, 10))
    ? startAt.slice(0, 10)
    : dateInTimeZone(allDay ? "UTC" : timeZone, new Date(startAt));
  if (rule.until && rule.until < firstDay) {
    throw new HttpError(400, "Repeat end date must be after start date");
  }
  return rule;
}
function dateMs(value: string | null | undefined) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}
function allDayEndMs(start: string, end: string | null | undefined) {
  const startMs = dateMs(start);
  if (startMs === null) return null;
  const endMs = dateMs(end);
  if (endMs !== null && endMs > startMs) return endMs;
  return startMs + DAY_MS;
}
function formatOccurrenceDate(date: Date, allDay: boolean) {
  return allDay ? dateInTimeZone("UTC", date) : date.toISOString(); // an all-day occurrence is a UTC-midnight calendar date
}
/** Each repeat lasts as long as the first: a quarter of an hour stays one. */
function occurrenceEndDate(occurrenceStart: Date, startAt: string, endAt: string | null | undefined, allDay: boolean) {
  const startMs = dateMs(startAt) ?? occurrenceStart.getTime();
  const endMs = allDay ? allDayEndMs(startAt, endAt) : dateMs(endAt);
  const duration = endMs !== null && endMs > startMs ? endMs - startMs : allDay ? DAY_MS : DEFAULT_EVENT_MS;
  return new Date(occurrenceStart.getTime() + duration);
}
/**
 * The period a read asks for. A moment is itself (the window's month); a calendar date is that
 * whole day on the business's clock, the last one included (an agent's "from the 21st to the 27th").
 */
interface Period { timeZone: string; fromMs: number | null; toMs: number | null; fromDay?: string; toDay?: string }
function periodOf(from: string | null | undefined, to: string | null | undefined, timeZone: string): Period {
  const fromDay = isCalendarDate(from) ? from : undefined;
  const toDay = isCalendarDate(to) ? to : undefined;
  return {
    timeZone, fromDay, toDay,
    fromMs: fromDay ? startOfDayInTimeZone(fromDay, timeZone) : dateMs(from),
    toMs: toDay ? startOfDayInTimeZone(addDays(toDay, 1), timeZone) : dateMs(to),
  };
}
/** The first and last day an event is on, by the business's clock. */
function eventDays(event: CalendarEventProjection, timeZone: string): { first: string; last: string } {
  const dayOf = (value: string, msBefore = 0) =>
    event.allDay || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(value) ? value.slice(0, 10) : dateInTimeZone(timeZone, new Date(new Date(value).getTime() - msBefore));
  const first = dayOf(event.start);
  // A timed event that ends at midnight is not on the day that starts then.
  const end = event.end ? dayOf(event.end, 1) : first;
  if (end <= first) return { first, last: first };
  // An all-day event ends on the day after its last; a guest still leaves on the day a stay ends.
  return { first, last: event.allDay && event.recordTable !== "bookings" ? addDays(end, -1) : end };
}
function isInPeriod(event: CalendarEventProjection, { timeZone, fromMs, toMs, fromDay, toDay }: Period) {
  const startMs = dateMs(event.start);
  if (startMs === null) return false;
  const { first, last } = eventDays(event, timeZone);
  if (toDay ? first > toDay : toMs !== null && startMs >= toMs) return false;
  if (fromDay) return last >= fromDay;
  const endMs = event.allDay ? allDayEndMs(event.start, event.end) : dateMs(event.end) ?? startMs + DEFAULT_EVENT_MS;
  return fromMs === null || endMs === null || endMs >= fromMs;
}
/** A local calendar's colour; none for a built-in one, which the window colours. */
function sourceColor(calendarId: string, sources = CALENDAR_SOURCES) {
  return sources.find((source) => source.id === calendarId)?.color;
}
function pushEvent(events: CalendarEventProjection[], event: Omit<CalendarEventProjection, "color"> & { color?: string }, calendars = CALENDAR_SOURCES) {
  if (!event.start || Number.isNaN(new Date(event.start).getTime())) return;
  events.push({ ...event, color: event.color ?? sourceColor(event.calendarId, calendars) });
}
function activeRow<T extends { deletedAt: number | null }>(row: T) {
  return row.deletedAt == null;
}
function getRecurrence(row: CalendarEvent): RecurrenceRule | undefined {
  return normalizeRecurrence(row.recurrence);
}
function buildCustomEvent(row: CalendarEvent, calendars = CALENDAR_SOURCES, occurrence?: { start: Date; end: Date }): CalendarEventProjection {
  const recurrence = getRecurrence(row);
  // A stored calendar id is a local calendar's CLS- id or a built-in one's.
  const calendarId = (row.calendarId || "custom") as CalendarId;
  const allDay = Boolean(row.allDay);
  const start = occurrence ? formatOccurrenceDate(occurrence.start, allDay) : row.startAt;
  const end = occurrence ? formatOccurrenceDate(occurrence.end, allDay) : row.endAt ?? undefined;
  const instanceSuffix = occurrence ? `:${occurrence.start.toISOString()}` : "";
  return {
    id: `custom:${row.publicId}${instanceSuffix}`,
    calendarId, title: row.title, start, end, allDay,
    editable: !recurrence, source: "custom", recordId: row.publicId, recordTable: "calendarEvents",
    description: row.description ?? undefined, location: row.location ?? undefined,
    color: row.color ?? sourceColor(calendarId, calendars),
    recurrence, recurrenceMasterStart: recurrence ? row.startAt : undefined,
    recurrenceMasterEnd: recurrence ? row.endAt ?? undefined : undefined,
    version: row.version,
  };
}
function buildCustomEventInstances(
  row: CalendarEvent,
  calendars = CALENDAR_SOURCES,
  period: Period,
) {
  const { timeZone, toMs } = period;
  const recurrence = getRecurrence(row);
  if (!recurrence) return [buildCustomEvent(row, calendars)];
  const startDate = new Date(row.startAt);
  if (Number.isNaN(startDate.getTime())) return [];
  const allDay = Boolean(row.allDay);
  // An all-day event is a UTC-midnight calendar date; a timed one repeats at its business-zone wall-clock time.
  const firstDate = allDay && isCalendarDate(row.startAt)
    ? row.startAt
    : dateInTimeZone(allDay ? "UTC" : timeZone, startDate);
  const clock = wallClockInTimeZone(timeZone, startDate.getTime());
  const ms = startDate.getUTCMilliseconds();
  const hhmmss = (hour: number) =>
    `${String(hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}:${String(clock.second).padStart(2, "0")}`;
  const startOn = (date: string): Date => {
    if (allDay) return new Date(`${date}T00:00:00Z`);
    // If a DST spring-forward skips the wall-clock hour, step forward an hour to the first valid moment.
    const nextDate = clock.hour === 23 ? addDays(date, 1) : date;
    const instant =
      zonedDateTimeToUtc(`${date}T${hhmmss(clock.hour)}`, timeZone) ??
      zonedDateTimeToUtc(`${nextDate}T${hhmmss((clock.hour + 1) % 24)}`, timeZone);
    return new Date((instant?.getTime() ?? startDate.getTime()) + ms);
  };
  const through = toMs !== null ? addDays(dateInTimeZone(allDay ? "UTC" : timeZone, toMs), 1) : undefined;
  const events: CalendarEventProjection[] = [];
  for (const date of expandRecurrence(recurrence, firstDate, { through })) {
    const occurrenceStart = startOn(date);
    if (toMs !== null && occurrenceStart.getTime() >= toMs) break;
    const occurrenceEnd = occurrenceEndDate(occurrenceStart, row.startAt, row.endAt, allDay);
    const event = buildCustomEvent(row, calendars, { start: occurrenceStart, end: occurrenceEnd });
    if (isInPeriod(event, period)) events.push(event);
  }
  return events;
}

const listCalendarPageData = defineHandler("calendar.listCalendarPageData", async ({ db, session, args }) => {
  const [customerRows, saleRows, closureRows, bookingRows, appointmentRows, vehicleRows, rentalRows, listingRows, customCalendarRows, customEventRows] = await Promise.all([
    db.select().from(customers),
    db.select().from(customerSales),
    db.select().from(registerClosures),
    db.select().from(bookings),
    db.select().from(serviceAppointments),
    db.select().from(vehicles),
    db.select().from(rentalAgreements),
    db.select().from(vehicleSalesListings),
    db.select().from(calendarSources),
    db.select().from(calendarEvents),
  ]);

  const calendars = [...CALENDAR_SOURCES, ...customCalendarRows.filter(activeRow).map(buildCustomCalendarSource)];
  const period = periodOf(args.from, args.to, session.timeZone);

  const events: CalendarEventProjection[] = [];

  for (const customer of customerRows.filter(activeRow)) {
    const link: Link = { to: "customer", id: customer.publicId };
    pushEvent(events, { id: `customer:${customer.publicId}:last-purchase`, calendarId: "customers", label: "Last purchase", title: customerDisplayName(customer), start: customer.lastPurchaseDate ?? "", allDay: true, editable: false, source: "operation", recordId: customer.publicId, recordTable: "customers", link, status: customer.customerSegment ?? undefined, amount: customer.totalPurchases ?? undefined });
  }
  const customerByPublicId = new Map(customerRows.map((c) => [c.publicId, c] as const));
  for (const sale of saleRows.filter(activeRow)) {
    const customer = sale.customerId ? customerByPublicId.get(sale.customerId) : undefined;
    pushEvent(events, { id: `customer-sale:${sale.publicId}`, calendarId: "sales", label: "Sale", title: (customer && customerDisplayName(customer)) || sale.publicId, start: sale.saleDate ?? "", allDay: true, editable: false, source: "operation", recordId: sale.publicId, recordTable: "customerSales", link: { to: "sales" }, amount: sale.amount ?? undefined });
  }
  for (const closure of closureRows.filter(activeRow)) {
    pushEvent(events, { id: `register-closure:${closure.publicId}`, calendarId: "register-closure", label: "Register closure", title: "", start: closure.date, allDay: true, editable: false, source: "operation", recordId: closure.publicId, recordTable: "registerClosures", link: { to: "registerClosures" }, amount: closure.totalSales });
  }
  // A cancelled booking no longer holds its dates.
  for (const booking of bookingRows.filter((row) => activeRow(row) && !hasStatus(FREEING_BOOKING_STATUSES, row.bookingStatus))) {
    pushEvent(events, { id: `booking:${booking.publicId}`, calendarId: "accommodation", label: "Booking", title: booking.guestName ?? "", start: booking.checkInDate ?? "", end: booking.checkOutDate ?? undefined, allDay: true, editable: false, source: "operation", recordId: booking.publicId, recordTable: "bookings", link: { to: "bookings" }, status: booking.bookingStatus ?? undefined, description: booking.propertyName ?? undefined, amount: booking.totalPrice ?? undefined });
  }
  const vehicleByPublicId = new Map(vehicleRows.filter(activeRow).map((v) => [v.publicId, v] as const));
  // Cancelled and no-show appointments no longer hold their slots.
  for (const appointment of appointmentRows.filter((row) => activeRow(row) && !hasStatus(FREEING_APPOINTMENT_STATUSES, row.status))) {
    const vehicle = appointment.vehicleId ? vehicleByPublicId.get(appointment.vehicleId) : undefined;
    const who = vehicle ? vehicleHeadline(vehicle) || vehicle.licensePlate : appointment.customerName;
    pushEvent(events, { id: `service-appointment:${appointment.publicId}`, calendarId: "appointments", label: "Appointment", title: who ?? "", start: appointment.scheduledStart, end: appointment.scheduledEnd ?? undefined, allDay: false, editable: false, source: "operation", recordId: appointment.publicId, recordTable: "serviceAppointments", link: { to: "appointments" }, status: appointment.status ?? undefined, location: appointment.bayLabel ?? undefined, description: appointment.notes ?? undefined });
  }
  const vehicleTitle = (publicId: string | null) => {
    const vehicle = publicId ? vehicleByPublicId.get(publicId) : undefined;
    return vehicle ? vehicleHeadline(vehicle) || vehicle.licensePlate || "" : "";
  };
  // A cancelled rental no longer holds its vehicle's dates.
  for (const rental of rentalRows.filter((row) => activeRow(row) && !hasStatus(FREEING_RENTAL_STATUSES, row.agreementStatus))) {
    pushEvent(events, { id: `rental-agreement:${rental.publicId}`, calendarId: "vehicles", label: "Rental", title: vehicleTitle(rental.vehicleId), start: rental.pickupAt, end: rental.actualReturnAt ?? rental.expectedReturnAt, allDay: false, editable: false, source: "operation", recordId: rental.publicId, recordTable: "rentalAgreements", link: { to: "rentals" }, status: rental.agreementStatus ?? undefined, location: rental.pickupLocation ?? undefined, amount: rental.totalAmount ?? undefined });
  }
  for (const listing of listingRows.filter(activeRow)) {
    const title = vehicleTitle(listing.vehicleId);
    const entry = { allDay: true, editable: false, source: "operation" as const, recordId: listing.publicId, recordTable: "vehicleSalesListings" as const, link: { to: "listings" } satisfies Link, status: listing.listingStatus ?? undefined };
    pushEvent(events, { ...entry, id: `vehicle-listing:${listing.publicId}:acquisition`, calendarId: "vehicles", label: "Acquired", title, start: listing.acquisitionDate ?? "", amount: listing.acquisitionCost ?? undefined });
    pushEvent(events, { ...entry, id: `vehicle-listing:${listing.publicId}:listed`, calendarId: "vehicles", label: "Listed", title, start: listing.listedAt ?? "", amount: listing.askingPrice ?? undefined });
    pushEvent(events, { ...entry, id: `vehicle-listing:${listing.publicId}:sold`, calendarId: "vehicles", label: "Sold", title, start: listing.soldAt ?? "", amount: listing.soldPrice ?? undefined });
  }
  const calendarIds = new Set(calendars.map((c) => c.id));
  for (const customEvent of customEventRows.filter(activeRow)) {
    // An event whose local calendar is gone (its deletion undone afterwards) shows on Custom Events.
    const row = calendarIds.has(customEvent.calendarId ?? "custom") ? customEvent : { ...customEvent, calendarId: "custom" };
    events.push(...buildCustomEventInstances(row, calendars, period));
  }

  const rangedEvents = events
    .filter((event) => isInPeriod(event, period))
    .sort((l, r) => l.start.localeCompare(r.start));
  const now = Date.now();
  const upcomingEvents = rangedEvents.filter((event) => { const s = dateMs(event.start); return s !== null && s >= now; }).length;
  return {
    calendars, events: rangedEvents,
    metrics: {
      totalEvents: rangedEvents.length,
      customEvents: rangedEvents.filter((e) => e.source === "custom").length,
      operationEvents: rangedEvents.filter((e) => e.source === "operation").length,
      upcomingEvents,
    },
  };
});

/** One of the business's own events as it is saved: its own colour, and the first of its repeats. */
const eventRecord = (row: CalendarEvent) => ({
  id: row.publicId, version: row.version, calendarId: row.calendarId ?? "custom", title: row.title, description: row.description, location: row.location,
  startAt: row.startAt, endAt: row.endAt, allDay: Boolean(row.allDay), color: row.color, recurrence: getRecurrence(row) ?? null,
});

const getCalendarEvent = defineHandler("calendar.getCalendarEvent", async ({ db, args }) => {
  const row = await findLive(db, calendarEvents, args.id);
  return row && eventRecord(row);
});

const upsertCalendarEvent = defineHandler("calendar.upsertCalendarEvent", async ({ pool, session, args }) => {
  const title: string = args.title;
  const allDay = Boolean(args.allDay);
  const startAt = normalizeDateInput(args.startAt, "start", allDay, session.timeZone);
  const endAt = args.endAt ? normalizeDateInput(args.endAt, "end", allDay, session.timeZone) : null;
  if (endAt && new Date(endAt).getTime() < new Date(startAt).getTime()) throw new HttpError(400, "End date must be after start date");
  const recurrence = eventRecurrence(args.recurrence, startAt, allDay, session.timeZone);

  const newCalendarTitle: string | undefined = args.newCalendarTitle || undefined;
  return await runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = args.id ? await findForUpsert(tx, calendarEvents, args.id, expectedVersion) : null;
    const now = Date.now();
    let calendarId = toOptionalString(args.calendarId) ?? existing?.calendarId ?? "custom";
    if (newCalendarTitle) {
      const publicId = allocatePublicId(tx, "calendarSources");
      const createdCalendar = (await tx.insert(calendarSources).values({
publicId, title: newCalendarTitle,
        color: normalizeColor(args.newCalendarColor) ?? normalizeColor(args.color) ?? DEFAULT_CALENDAR_COLOR,
        defaultVisible: true, ...createStamp(now),
      }).returning())[0]!;
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "calendar_source", before: null, after: createdCalendar });
      calendarId = publicId;
    } else if (!BUILT_IN_CALENDAR_SOURCE_IDS.has(calendarId)) {
      const custom = await findByPublicId(tx, calendarSources, calendarId);
      if (!custom || !activeRow(custom)) throw recordNotFound("calendar_source");
    }
    const payload = {
      calendarId, title, description: toOptionalString(args.description), location: toOptionalString(args.location),
      startAt, endAt, allDay, color: normalizeColor(args.color),
      recurrence: recurrence ?? null,
    };
    let saved: CalendarEvent;
    if (existing) {
      saved = await updateVersioned(tx, calendarEvents, existing, expectedVersion, payload);
    } else {
      const publicId = args.id ? normalizePublicId(args.id) : allocatePublicId(tx, "calendarEvents");
      saved = (await tx.insert(calendarEvents).values({
publicId, ...createStamp(now), ...payload,
      }).returning())[0]!;
    }
    await logEntityActivity({ db: tx, session, args }, existing
      ? { action: "update", entityType: "calendar_event", before: existing, after: saved }
      : { action: "create", entityType: "calendar_event", before: null, after: saved });
    return { result: eventRecord(saved) };
  });
});

const deleteCalendarEvent = defineHandler("calendar.deleteCalendarEvent", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const { row } = await softDelete({ db: tx, session, args }, calendarEvents, {
      id: args.id,
      expectedVersion,
      entityType: "calendar_event",
    });
    return { result: { id: row.publicId } };
  }));

const upsertCalendar = defineHandler("calendar.upsertCalendar", async ({ pool, session, args }) => {
  const title: string = args.title;
  const color = normalizeColor(args.color) ?? DEFAULT_CALENDAR_COLOR;
  return await runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    // Calendars get their ids here, so an id names one that must exist.
    const existing = args.id ? await requireRecord(tx, calendarSources, args.id, "calendar_source", expectedVersion) : null;
    const now = Date.now();
    const payload = { title, color, defaultVisible: args.defaultVisible ?? existing?.defaultVisible ?? true };
    let saved: CalendarSourceRow;
    if (existing) {
      saved = await updateVersioned(tx, calendarSources, existing, expectedVersion, payload);
    } else {
      const publicId = allocatePublicId(tx, "calendarSources");
      saved = (await tx.insert(calendarSources).values({
publicId, ...createStamp(now), ...payload,
      }).returning())[0]!;
    }
    await logEntityActivity({ db: tx, session, args }, existing
      ? { action: "update", entityType: "calendar_source", before: existing, after: saved }
      : { action: "create", entityType: "calendar_source", before: null, after: saved });
    return { result: buildCustomCalendarSource(saved)};
  });
});

/** Deletes a local calendar. Its live events block it (DELETE_BLOCKED): the owner moves or deletes them first. */
const deleteCalendar = defineHandler("calendar.deleteCalendar", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const { row } = await softDelete({ db: tx, session, args }, calendarSources, {
      id: args.id,
      expectedVersion,
      entityType: "calendar_source",
    });
    return { result: { id: row.publicId } };
  }));

export const calendarHandlers = {
  "calendar.listCalendarPageData": listCalendarPageData,
  "calendar.getCalendarEvent": getCalendarEvent,
  "calendar.upsertCalendarEvent": upsertCalendarEvent,
  "calendar.deleteCalendarEvent": deleteCalendarEvent,
  "calendar.upsertCalendar": upsertCalendar,
  "calendar.deleteCalendar": deleteCalendar,
} satisfies RpcTable<RpcHandler>;
