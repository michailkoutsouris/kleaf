// The calendar on the business file: custom events (with recurrence), local
// calendars and the read-only projection of records from other modules.
//
// The projection shows entries from modules already on the business file. Each
// later module port brings its own entries back into listCalendarPageData; the
// web-era projection of every module is service/src/routes/calendar.ts at commit
// 1a8d00c.
import { and, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { guardDelete } from "../local/deleteGuard";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { bookings, calendarEvents, calendarSources, customers, customerSales, registerClosures, rentalAgreements, serviceAppointments, vehicles, vehicleSalesListings } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler } from "./types";
import { dateInTimeZone } from "../../../src/shared/business-dates";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { DEFAULT_CALENDAR_COLOR } from "../../../src/shared/calendar";

type CalendarEvent = typeof calendarEvents.$inferSelect;
type CalendarSourceRow = typeof calendarSources.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RECURRENCE_INSTANCES = 500;

type CalendarRecurrenceFrequency = "daily" | "weekly" | "monthly" | "yearly";
type CalendarRecurrenceRule = { frequency: CalendarRecurrenceFrequency; interval: number; until?: string; count?: number };
type CalendarSource = { id: string; title: string; color: string; defaultVisible: boolean; route?: string; version?: number };
type CalendarEventProjection = {
  id: string; calendarId: string; title: string; start: string; end?: string; allDay: boolean;
  editable: boolean; source: "operation" | "custom"; recordId?: string; recordTable?: string;
  sourceRoute?: string; status?: string; description?: string; location?: string; color?: string;
  amount?: number; recurrence?: CalendarRecurrenceRule; recurrenceMasterStart?: string; recurrenceMasterEnd?: string;
  version?: number;
};

const CALENDAR_SOURCES: CalendarSource[] = [
  { id: "accommodation", title: "Accommodation", color: "#10b981", defaultVisible: true, route: "/operations/accommodation" },
  { id: "inventory", title: "Inventory", color: "#f59e0b", defaultVisible: true, route: "/operations/inventory" },
  { id: "products-services", title: "Products & Services", color: "#8b5cf6", defaultVisible: false, route: "/operations/products-services" },
  { id: "customers", title: "Customers", color: "#06b6d4", defaultVisible: false, route: "/operations/customers" },
  { id: "personnel", title: "Working Personnel", color: "#14b8a6", defaultVisible: true, route: "/operations/personnel" },
  { id: "sales", title: "Sales", color: "#f43f5e", defaultVisible: true, route: "/operations/sales" },
  { id: "invoicing", title: "Invoicing", color: "#0ea5e9", defaultVisible: true, route: "/operations/invoicing" },
  { id: "suppliers-orders", title: "Suppliers & Orders", color: "#f97316", defaultVisible: true, route: "/operations/suppliers-orders" },
  { id: "register-closure", title: "Register Closure", color: "#22c55e", defaultVisible: true, route: "/operations/register-closure" },
  { id: "vehicles", title: "Vehicles", color: "#6366f1", defaultVisible: true, route: "/operations/vehicles" },
  { id: "custom", title: "Custom Events", color: DEFAULT_CALENDAR_COLOR, defaultVisible: true },
];
const BUILT_IN_CALENDAR_SOURCE_IDS = new Set<string>(CALENDAR_SOURCES.map((s) => s.id));

function normalizeDateInput(value: string, fieldLabel: string) {
  const next = value.trim();
  if (!next || Number.isNaN(new Date(next).getTime())) throw new HttpError(400, `${fieldLabel} is invalid`);
  return next;
}
function normalizeColor(value: unknown) {
  const next = toOptionalString(value);
  if (!next) return undefined;
  if (!/^#[0-9A-Fa-f]{6}$/.test(next)) throw new HttpError(400, "Color is invalid");
  return next;
}
function normalizeCalendarTitle(value: unknown) {
  const next = toOptionalString(value);
  if (!next) throw new HttpError(400, "Calendar name is required");
  return next.slice(0, 80);
}
function buildCustomCalendarSource(row: CalendarSourceRow): CalendarSource {
  return { id: row.publicId, title: row.title, color: row.color, defaultVisible: row.defaultVisible ?? true, version: row.version };
}
function normalizeRecurrence(value: CalendarRecurrenceRule | undefined, startAt: string): CalendarRecurrenceRule | undefined {
  if (!value) return undefined;
  const interval = Math.min(365, Math.max(1, Math.floor(Number(value.interval) || 1)));
  const until = toOptionalString(value.until);
  if (until) {
    normalizeDateInput(until, "Repeat end date");
    if (new Date(until).getTime() < new Date(startAt).getTime()) throw new HttpError(400, "Repeat end date must be after start date");
  }
  const count = Number.isFinite(value.count) ? Math.min(MAX_RECURRENCE_INSTANCES, Math.max(1, Math.floor(value.count ?? 1))) : undefined;
  return { frequency: value.frequency, interval, until, count };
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
function addMonths(date: Date, months: number) {
  const next = new Date(date);
  const day = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(day, lastDay));
  return next;
}
function addRecurrenceInterval(date: Date, frequency: CalendarRecurrenceFrequency, interval: number) {
  const next = new Date(date);
  if (frequency === "daily") { next.setDate(next.getDate() + interval); return next; }
  if (frequency === "weekly") { next.setDate(next.getDate() + interval * 7); return next; }
  if (frequency === "monthly") return addMonths(next, interval);
  next.setFullYear(next.getFullYear() + interval);
  return next;
}
function occurrenceEndDate(occurrenceStart: Date, startAt: string, endAt: string | null | undefined, allDay: boolean) {
  const startMs = dateMs(startAt) ?? occurrenceStart.getTime();
  const endMs = allDay ? allDayEndMs(startAt, endAt) : dateMs(endAt) ?? startMs + 60 * 60 * 1000;
  const fallbackDuration = allDay ? DAY_MS : 60 * 60 * 1000;
  const duration = Math.max(fallbackDuration, (endMs ?? startMs) - startMs);
  return new Date(occurrenceStart.getTime() + duration);
}
function eventOverlapsRange(event: CalendarEventProjection, from?: string, to?: string) {
  const fromMs = dateMs(from);
  const toMs = dateMs(to);
  if (fromMs === null && toMs === null) return true;
  const startMs = dateMs(event.start);
  if (startMs === null) return false;
  const endMs = event.allDay ? allDayEndMs(event.start, event.end) : dateMs(event.end) ?? startMs + 60 * 60 * 1000;
  if (toMs !== null && startMs >= toMs) return false;
  if (fromMs !== null && endMs !== null && endMs < fromMs) return false;
  return true;
}
function sourceColor(calendarId: string, sources = CALENDAR_SOURCES) {
  return sources.find((source) => source.id === calendarId)?.color ?? DEFAULT_CALENDAR_COLOR;
}
function pushEvent(events: CalendarEventProjection[], event: Omit<CalendarEventProjection, "color"> & { color?: string }, calendars = CALENDAR_SOURCES) {
  if (!event.start || Number.isNaN(new Date(event.start).getTime())) return;
  events.push({ ...event, color: event.color ?? sourceColor(event.calendarId, calendars) });
}
function activeRow<T extends { deletedAt: number | null; isActive?: boolean | null }>(row: T) {
  return row.deletedAt == null && row.isActive !== false;
}
function getRecurrence(row: CalendarEvent): CalendarRecurrenceRule | undefined {
  return (row.recurrence as CalendarRecurrenceRule | null) ?? undefined;
}
function buildCustomEvent(row: CalendarEvent, calendars = CALENDAR_SOURCES, occurrence?: { start: Date; end: Date }): CalendarEventProjection {
  const recurrence = getRecurrence(row);
  const calendarId = row.calendarId || "custom";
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
function buildCustomEventInstances(row: CalendarEvent, calendars = CALENDAR_SOURCES, from?: string, to?: string) {
  const recurrence = getRecurrence(row);
  if (!recurrence) return [buildCustomEvent(row, calendars)];
  const startDate = new Date(row.startAt);
  if (Number.isNaN(startDate.getTime())) return [];
  const events: CalendarEventProjection[] = [];
  const toMs = dateMs(to);
  const untilMs = dateMs(recurrence.until);
  const interval = Math.min(365, Math.max(1, Math.floor(Number(recurrence.interval) || 1)));
  const maxOccurrences = Math.min(MAX_RECURRENCE_INSTANCES, Math.max(1, Math.floor(recurrence.count ?? MAX_RECURRENCE_INSTANCES)));
  let occurrenceStart = startDate;
  for (let i = 0; i < maxOccurrences; i += 1) {
    if (untilMs !== null && occurrenceStart.getTime() > untilMs) break;
    if (toMs !== null && occurrenceStart.getTime() >= toMs) break;
    const occurrenceEnd = occurrenceEndDate(occurrenceStart, row.startAt, row.endAt, Boolean(row.allDay));
    const event = buildCustomEvent(row, calendars, { start: occurrenceStart, end: occurrenceEnd });
    if (eventOverlapsRange(event, from, to)) events.push(event);
    const nextStart = addRecurrenceInterval(occurrenceStart, recurrence.frequency, interval);
    if (nextStart.getTime() <= occurrenceStart.getTime()) break;
    occurrenceStart = nextStart;
  }
  return events;
}

async function getEvent(db: Db, orgId: string, pid: string): Promise<CalendarEvent | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(calendarEvents)
    .where(and(eq(calendarEvents.organizationId, orgId), eq(calendarEvents.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getCalendar(db: Db, orgId: string, pid: string): Promise<CalendarSourceRow | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(calendarSources)
    .where(and(eq(calendarSources.organizationId, orgId), eq(calendarSources.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
const safeCalendar = (row: CalendarSourceRow) => ({ ...buildCustomCalendarSource(row), deletedAt: row.deletedAt });

const listCalendarPageData: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const [customerRows, saleRows, closureRows, bookingRows, appointmentRows, vehicleRows, rentalRows, listingRows, customCalendarRows, customEventRows] = await Promise.all([
    db.select().from(customers).where(eq(customers.organizationId, orgId)),
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    db.select().from(registerClosures).where(eq(registerClosures.organizationId, orgId)),
    db.select().from(bookings).where(eq(bookings.organizationId, orgId)),
    db.select().from(serviceAppointments).where(eq(serviceAppointments.organizationId, orgId)),
    db.select().from(vehicles).where(eq(vehicles.organizationId, orgId)),
    db.select().from(rentalAgreements).where(eq(rentalAgreements.organizationId, orgId)),
    db.select().from(vehicleSalesListings).where(eq(vehicleSalesListings.organizationId, orgId)),
    db.select().from(calendarSources).where(eq(calendarSources.organizationId, orgId)),
    db.select().from(calendarEvents).where(eq(calendarEvents.organizationId, orgId)),
  ]);

  const calendars = [...CALENDAR_SOURCES, ...customCalendarRows.filter(activeRow).map(buildCustomCalendarSource)];
  const from = args.from as string | undefined;
  const to = args.to as string | undefined;

  const events: CalendarEventProjection[] = [];

  for (const customer of customerRows.filter(activeRow)) {
    const route = `/operations/customers/customer/${customer.publicId}`;
    pushEvent(events, { id: `customer:${customer.publicId}:since`, calendarId: "customers", title: `Customer since · ${customerDisplayName(customer)}`, start: customer.customerSince ?? "", allDay: true, editable: false, source: "operation", recordId: customer.publicId, recordTable: "customers", sourceRoute: route, status: customer.customerSegment ?? undefined });
    pushEvent(events, { id: `customer:${customer.publicId}:last-purchase`, calendarId: "customers", title: `Last purchase · ${customerDisplayName(customer)}`, start: customer.lastPurchaseDate ?? "", allDay: true, editable: false, source: "operation", recordId: customer.publicId, recordTable: "customers", sourceRoute: route, status: customer.customerSegment ?? undefined, amount: customer.totalPurchases ?? undefined });
  }
  const customerByPublicId = new Map(customerRows.map((c) => [c.publicId, c] as const));
  for (const sale of saleRows.filter(activeRow)) {
    const customer = sale.customerPublicId ? customerByPublicId.get(sale.customerPublicId) : undefined;
    pushEvent(events, { id: `customer-sale:${sale.publicId}`, calendarId: "sales", title: `Sale: ${(customer && customerDisplayName(customer)) || sale.publicId}`, start: sale.saleDate ?? "", allDay: true, editable: false, source: "operation", recordId: sale.publicId, recordTable: "customerSales", sourceRoute: "/operations/sales", amount: sale.amount ?? undefined });
  }
  for (const closure of closureRows.filter(activeRow)) {
    pushEvent(events, { id: `register-closure:${closure.publicId}`, calendarId: "register-closure", title: "Register closure", start: closure.date, allDay: true, editable: false, source: "operation", recordId: closure.publicId, recordTable: "registerClosures", sourceRoute: "/operations/register-closure", amount: closure.totalSales });
  }
  for (const booking of bookingRows.filter(activeRow)) {
    pushEvent(events, { id: `booking:${booking.publicId}`, calendarId: "accommodation", title: ["Booking", booking.guestName].filter(Boolean).join(": "), start: booking.checkInDate ?? "", end: booking.checkOutDate ?? undefined, allDay: true, editable: false, source: "operation", recordId: booking.publicId, recordTable: "bookings", sourceRoute: "/operations/accommodation", status: booking.bookingStatus ?? undefined, description: booking.propertyName ?? booking.platformConfirmationCode ?? undefined, amount: booking.totalPrice ?? undefined });
  }
  const vehicleByPublicId = new Map(vehicleRows.filter(activeRow).map((v) => [v.publicId, v] as const));
  // A closure only blocks a staff member's time, so the calendar leaves it out.
  for (const appointment of appointmentRows.filter((row) => activeRow(row) && row.source !== "closure")) {
    const vehicle = appointment.vehiclePublicId ? vehicleByPublicId.get(appointment.vehiclePublicId) : undefined;
    const who = vehicle ? [vehicle.make, vehicle.model, vehicle.licensePlate].filter(Boolean).join(" ") : appointment.customerName;
    pushEvent(events, { id: `service-appointment:${appointment.publicId}`, calendarId: "vehicles", title: who ? `Appointment · ${who}` : "Appointment", start: appointment.scheduledStart, end: appointment.scheduledEnd ?? undefined, allDay: false, editable: false, source: "operation", recordId: appointment.publicId, recordTable: "serviceAppointments", sourceRoute: "/operations/appointments", status: appointment.status ?? undefined, location: appointment.bayLabel ?? undefined, description: appointment.notes ?? undefined });
  }
  const vehicleTitle = (publicId: string | null) => {
    const vehicle = publicId ? vehicleByPublicId.get(publicId) : undefined;
    return vehicle ? [vehicle.make, vehicle.model, vehicle.licensePlate].filter(Boolean).join(" ") : "Vehicle";
  };
  for (const rental of rentalRows.filter(activeRow)) {
    pushEvent(events, { id: `rental-agreement:${rental.publicId}`, calendarId: "vehicles", title: `Rental · ${vehicleTitle(rental.vehiclePublicId)}`, start: rental.pickupAt, end: rental.actualReturnAt ?? rental.expectedReturnAt, allDay: false, editable: false, source: "operation", recordId: rental.publicId, recordTable: "rentalAgreements", sourceRoute: "/operations/vehicles?tab=invoicing", status: rental.agreementStatus ?? undefined, location: rental.pickupLocation ?? undefined, amount: rental.totalAmount ?? undefined });
  }
  for (const listing of listingRows.filter(activeRow)) {
    const title = vehicleTitle(listing.vehiclePublicId);
    const entry = { allDay: true, editable: false, source: "operation" as const, recordId: listing.publicId, recordTable: "vehicleSalesListings", sourceRoute: "/operations/vehicles?tab=invoicing", status: listing.listingStatus ?? undefined };
    pushEvent(events, { ...entry, id: `vehicle-listing:${listing.publicId}:acquisition`, calendarId: "vehicles", title: `Acquired · ${title}`, start: listing.acquisitionDate ?? "", amount: listing.acquisitionCost ?? undefined });
    pushEvent(events, { ...entry, id: `vehicle-listing:${listing.publicId}:listed`, calendarId: "vehicles", title: `Listed · ${title}`, start: listing.listedAt ?? "", amount: listing.askingPrice ?? undefined });
    pushEvent(events, { ...entry, id: `vehicle-listing:${listing.publicId}:sold`, calendarId: "vehicles", title: `Sold · ${title}`, start: listing.soldAt ?? "", amount: listing.soldPrice ?? undefined });
  }
  const calendarIds = new Set(calendars.map((c) => c.id));
  for (const customEvent of customEventRows.filter(activeRow)) {
    // An event whose local calendar is gone (its deletion undone afterwards) shows on Custom Events.
    const row = calendarIds.has(customEvent.calendarId ?? "custom") ? customEvent : { ...customEvent, calendarId: "custom" };
    events.push(...buildCustomEventInstances(row, calendars, from, to));
  }

  const rangedEvents = events
    .filter((event) => eventOverlapsRange(event, from, to))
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
};

const upsertCalendarEvent: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const title = String(args.title ?? "").trim();
  if (!title) throw new HttpError(400, "Title is required");
  const startAt = normalizeDateInput(String(args.startAt ?? ""), "Start date");
  const endAt = args.endAt ? normalizeDateInput(String(args.endAt), "End date") : undefined;
  if (endAt && new Date(endAt).getTime() < new Date(startAt).getTime()) throw new HttpError(400, "End date must be after start date");
  const recurrence = normalizeRecurrence(args.recurrence as CalendarRecurrenceRule | undefined, startAt);

  const newCalendarTitle = toOptionalString(args.newCalendarTitle);
  return await runOrgMutation({
    pool, organizationId: orgId, operationName: "calendar.upsertCalendarEvent",
    clientMutationId: String(args.clientMutationId ?? ""), request: args,
    expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    await lockMutationResources(tx, [{
      table: "calendar_events",
      publicId: args.id
        ? normalizePublicId(String(args.id))
        : String(args.syncId ?? args.clientMutationId),
    }]);
    const existing = args.id ? await getEvent(tx, orgId, String(args.id)) : null;
    if (existing?.deletedAt != null) throw new HttpError(409, "Calendar event was deleted");
    const now = Date.now();
    let createdCalendar: CalendarSourceRow | null = null;
    let calendarId = toOptionalString(args.calendarId) ?? existing?.calendarId ?? "custom";
    if (newCalendarTitle) {
      const publicId = await allocatePublicId("calendarSources", async (candidate) => (await getCalendar(tx, orgId, candidate)) !== null);
      createdCalendar = (await tx.insert(calendarSources).values({
        organizationId: orgId, publicId, title: normalizeCalendarTitle(newCalendarTitle),
        color: normalizeColor(args.newCalendarColor) ?? normalizeColor(args.color) ?? DEFAULT_CALENDAR_COLOR,
        defaultVisible: true, isActive: true, createdByUserId: userId, createdAt: now,
        ...buildCreateSyncFields({ now, userId, syncId: args.syncId ? `${args.syncId}:calendar-source` : undefined }),
      }).returning())[0]!;
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "calendar_source", before: null, after: createdCalendar });
      calendarId = publicId;
    } else if (!BUILT_IN_CALENDAR_SOURCE_IDS.has(calendarId)) {
      const custom = await getCalendar(tx, orgId, calendarId);
      if (!custom || !activeRow(custom)) throw new HttpError(404, "Calendar not found");
    }
    const payload = {
      calendarId, title, description: toOptionalString(args.description), location: toOptionalString(args.location),
      startAt, endAt, allDay: Boolean(args.allDay), color: normalizeColor(args.color), notes: toOptionalString(args.notes),
      recurrence: recurrence ?? null, isActive: true as const,
    };
    let saved: CalendarEvent;
    if (existing) {
      const updated = await tx.update(calendarEvents).set({
        ...payload, version: atomicVersionIncrement(calendarEvents.version), updatedAt: now, updatedByUserId: userId,
      }).where(and(
        eq(calendarEvents.organizationId, orgId), eq(calendarEvents.publicId, existing.publicId), isNull(calendarEvents.deletedAt),
        ...(expectedVersion == null ? [] : [eq(calendarEvents.version, expectedVersion)]),
      )).returning();
      saved = expectedVersion == null ? updated[0]! : await resolveConditionalWrite({
        updated, expectedVersion, loadCurrent: () => getEvent(tx, orgId, existing.publicId),
        safeCurrent: (row) => ({ id: row.publicId, title: row.title, startAt: row.startAt, endAt: row.endAt, version: row.version, deletedAt: row.deletedAt }),
      });
    } else {
      const publicId = args.id ? normalizePublicId(String(args.id)) : await allocatePublicId("calendarEvents", async (candidate) => (await getEvent(tx, orgId, candidate)) !== null);
      saved = (await tx.insert(calendarEvents).values({
        organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
        ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
      }).returning())[0]!;
    }
    await logEntityActivity({ db: tx, session, args }, existing
      ? { action: "update", entityType: "calendar_event", before: existing, after: saved }
      : { action: "create", entityType: "calendar_event", before: null, after: saved });
    const resultCalendars = createdCalendar ? [...CALENDAR_SOURCES, buildCustomCalendarSource(createdCalendar)] : CALENDAR_SOURCES;
    return {
      result: buildCustomEvent(saved, resultCalendars),
      entityKinds: createdCalendar ? ["calendarEvents", "calendarSources"] : ["calendarEvents"],
      touchedSyncIds: [String(saved.syncId ?? saved.publicId), ...(createdCalendar ? [String(createdCalendar.syncId ?? createdCalendar.publicId)] : [])],
    };
  });
};

const deleteCalendarEvent: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return await runOrgMutation({
    pool, organizationId: orgId, operationName: "calendar.deleteCalendarEvent",
    clientMutationId: String(args.clientMutationId ?? ""), request: args,
    expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const publicId = normalizePublicId(String(args.id));
    await lockMutationResources(tx, [{ table: "calendar_events", publicId }]);
    const existing = await getEvent(tx, orgId, publicId);
    if (!existing) throw new HttpError(404, "Calendar event not found");
    if (existing.deletedAt != null) {
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: [],
          expectedVersion,
          loadCurrent: () => getEvent(tx, orgId, publicId),
          safeCurrent: (row) => ({
            id: row.publicId,
            title: row.title,
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
      }
      throw new HttpError(404, "Calendar event not found");
    }
    const now = Date.now();
    const updated = await tx.update(calendarEvents).set({
      isActive: false, deletedAt: now, deletedByUserId: userId,
      version: atomicVersionIncrement(calendarEvents.version), updatedAt: now, updatedByUserId: userId,
    }).where(and(
      eq(calendarEvents.organizationId, orgId), eq(calendarEvents.publicId, publicId), isNull(calendarEvents.deletedAt),
      ...(expectedVersion == null ? [] : [eq(calendarEvents.version, expectedVersion)]),
    )).returning();
    if (expectedVersion != null) await resolveConditionalWrite({
      updated, expectedVersion, loadCurrent: () => getEvent(tx, orgId, publicId),
      safeCurrent: (row) => ({ id: row.publicId, title: row.title, version: row.version, deletedAt: row.deletedAt }),
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "calendar_event", before: existing, after: null });
    return { result: { id: publicId }, entityKinds: ["calendarEvents"], touchedSyncIds: [String(existing.syncId ?? publicId)] };
  });
};

const upsertCalendar: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const title = normalizeCalendarTitle(args.title);
  const color = normalizeColor(args.color) ?? DEFAULT_CALENDAR_COLOR;
  return await runOrgMutation({
    pool, organizationId: orgId, operationName: "calendar.upsertCalendar",
    clientMutationId: String(args.clientMutationId ?? ""), request: args,
    expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const existing = args.id ? await getCalendar(tx, orgId, String(args.id)) : null;
    if (args.id && (!existing || !activeRow(existing))) throw new HttpError(404, "Calendar not found");
    const now = Date.now();
    const payload = { title, color, defaultVisible: args.defaultVisible ?? existing?.defaultVisible ?? true };
    let saved: CalendarSourceRow;
    if (existing) {
      const updated = await tx.update(calendarSources).set({
        ...payload, version: atomicVersionIncrement(calendarSources.version), updatedAt: now, updatedByUserId: userId,
      }).where(and(
        eq(calendarSources.organizationId, orgId), eq(calendarSources.publicId, existing.publicId), isNull(calendarSources.deletedAt),
        ...(expectedVersion == null ? [] : [eq(calendarSources.version, expectedVersion)]),
      )).returning();
      saved = expectedVersion == null ? updated[0]! : await resolveConditionalWrite({
        updated, expectedVersion, loadCurrent: () => getCalendar(tx, orgId, existing.publicId), safeCurrent: safeCalendar,
      });
    } else {
      const publicId = await allocatePublicId("calendarSources", async (candidate) => (await getCalendar(tx, orgId, candidate)) !== null);
      saved = (await tx.insert(calendarSources).values({
        organizationId: orgId, publicId, isActive: true, createdByUserId: userId, createdAt: now,
        ...buildCreateSyncFields({ now, userId }), ...payload,
      }).returning())[0]!;
    }
    await logEntityActivity({ db: tx, session, args }, existing
      ? { action: "update", entityType: "calendar_source", before: existing, after: saved }
      : { action: "create", entityType: "calendar_source", before: null, after: saved });
    return { result: buildCustomCalendarSource(saved), entityKinds: ["calendarSources"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
  });
};

/** Deletes a local calendar. Its live events block it (DELETE_BLOCKED): the owner moves or deletes them first. */
const deleteCalendar: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return await runOrgMutation({
    pool, organizationId: orgId, operationName: "calendar.deleteCalendar",
    clientMutationId: String(args.clientMutationId ?? ""), request: args,
    expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const publicId = normalizePublicId(String(args.id));
    const existing = await getCalendar(tx, orgId, publicId);
    if (!existing || !activeRow(existing)) throw new HttpError(404, "Calendar not found");
    const now = Date.now();
    guardDelete(tx, orgId, "calendar_source", publicId, false, { userId }, now);
    const updated = await tx.update(calendarSources).set({
      isActive: false, deletedAt: now, deletedByUserId: userId,
      version: atomicVersionIncrement(calendarSources.version), updatedAt: now, updatedByUserId: userId,
    }).where(and(
      eq(calendarSources.organizationId, orgId), eq(calendarSources.publicId, publicId), isNull(calendarSources.deletedAt),
      ...(expectedVersion == null ? [] : [eq(calendarSources.version, expectedVersion)]),
    )).returning();
    if (expectedVersion != null) await resolveConditionalWrite({
      updated, expectedVersion, loadCurrent: () => getCalendar(tx, orgId, publicId), safeCurrent: safeCalendar,
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "calendar_source", before: existing, after: null });
    return { result: { id: publicId }, entityKinds: ["calendarSources"], touchedSyncIds: [String(existing.syncId ?? publicId)] };
  });
};

export const calendarHandlers: Record<string, RpcHandler> = {
  "calendar.listCalendarPageData": listCalendarPageData,
  "calendar.upsertCalendarEvent": upsertCalendarEvent,
  "calendar.deleteCalendarEvent": deleteCalendarEvent,
  "calendar.upsertCalendar": upsertCalendar,
  "calendar.deleteCalendar": deleteCalendar,
};

export const calendarMutations = [
  "calendar.upsertCalendarEvent",
  "calendar.deleteCalendarEvent",
  "calendar.upsertCalendar",
  "calendar.deleteCalendar",
];
