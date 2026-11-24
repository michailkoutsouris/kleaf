// Online booking page (Tier 2 #6, LIVE SLOTS). A public tokenized page where
// customers pick a real free slot and book straight into the appointments
// module:
//
//  - Org config lives in settings.data.booking: slot rules, minimum lead time,
//    booking horizon, exceptions, and the page token (the capability — same
//    model as share-links). Working hours belong to each staff member.
//  - GET  /api/booking/:token?from&to → org name + per-day free slots. The
//    slot engine generates starts from the weekly hours and subtracts
//    existing appointments (an appointment blocks a slot when their time
//    ranges overlap and the count reaches capacity).
//  - POST /api/booking/:token → re-validates the staff slot server-side and
//    creates a scheduled service appointment through the existing handler.
//
// Both endpoints are rate-limited per IP (RL_EXTERNAL) and expose nothing
// beyond the org's display name and slot availability.
import { and, eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import type { Pool } from "@neondatabase/serverless";
import { getDb, getSql, type Db } from "../db/client";
import {
  locations,
  personnel,
  productsServices,
  serviceAppointments,
  settings,
} from "../db/schema";
import type { OrgSession } from "../session";
import type { Env } from "../types";
import { appointmentUtcRange } from "../lib/zonedDateTime";
import { serviceAppointmentHandlers } from "./serviceAppointments";

export interface BookingHoursDay {
  open: boolean;
  from: string; // HH:MM
  to: string; // HH:MM
}

export interface StaffClosureRule {
  id: string;
  staffIds: string[];
  dateFrom: string;
  dateTo: string;
  allDay: boolean;
  start: string;
  end: string;
  recurrence: "none" | "weekly" | "monthly";
  weekdays?: number[];
  label?: string;
}

export interface BookingSettings {
  enabled: boolean;
  token: string | null;
  slotMinutes: number;
  capacity: number;
  leadHours: number;
  cancelNoticeHours: number;
  horizonDays: number;
  locationId: string | null;
  customerSelfManage: boolean;
  backToBack: "off" | "on" | "only";
  bufferMinutes: number;
  durationMode: "exact" | "round";
  anchorMode: "clock" | "open";
  layout: "standard" | "compact";
  template: "classic" | "minimal" | "bold";
  radius: "sharp" | "small" | "large" | "round";
  accentColor: string;
  languages: Array<"el" | "en">;
  defaultLanguage: "el" | "en";
  currency: string;
  timezone: string;
  homeUrl: string;
  logoKey: string | null;
  staffClosures: StaffClosureRule[];
  closures: string[];
  recurringClosures: Array<{ monthDay: string; label?: string }>;
  specialHours: Record<string, BookingHoursDay>;
  /** ISO weekday 1 (Mon) … 7 (Sun). */
  hours: Record<string, BookingHoursDay>;
}

export const DEFAULT_BOOKING_HOURS: Record<string, BookingHoursDay> = {
  "1": { open: true, from: "09:00", to: "17:00" },
  "2": { open: true, from: "09:00", to: "17:00" },
  "3": { open: true, from: "09:00", to: "17:00" },
  "4": { open: true, from: "09:00", to: "17:00" },
  "5": { open: true, from: "09:00", to: "17:00" },
  "6": { open: false, from: "09:00", to: "14:00" },
  "7": { open: false, from: "09:00", to: "14:00" },
};

export function readBookingSettings(row: { data?: unknown } | null): BookingSettings {
  const data = (row?.data ?? {}) as { booking?: Partial<BookingSettings> };
  const b = data.booking ?? {};
  const languages = Array.isArray(b.languages)
    ? ([...new Set(b.languages)].filter(
        (language): language is "el" | "en" =>
          language === "el" || language === "en",
      ) as Array<"el" | "en">)
    : [];
  return {
    enabled: b.enabled === true,
    token: typeof b.token === "string" && b.token ? b.token : null,
    slotMinutes: Number(b.slotMinutes) >= 10 ? Number(b.slotMinutes) : 30,
    capacity: Number(b.capacity) >= 1 ? Math.trunc(Number(b.capacity)) : 1,
    leadHours: Number(b.leadHours) >= 0 ? Number(b.leadHours) : 2,
    cancelNoticeHours:
      Number(b.cancelNoticeHours) >= 0 ? Number(b.cancelNoticeHours) : 24,
    horizonDays: Number(b.horizonDays) >= 1 ? Math.trunc(Number(b.horizonDays)) : 21,
    locationId: typeof b.locationId === "string" && b.locationId ? b.locationId : null,
    customerSelfManage: b.customerSelfManage !== false,
    backToBack: ["off", "on", "only"].includes(String(b.backToBack))
      ? (b.backToBack as BookingSettings["backToBack"])
      : "on",
    bufferMinutes:
      Number(b.bufferMinutes) >= 0
        ? Math.min(120, Math.trunc(Number(b.bufferMinutes)))
        : 0,
    durationMode: b.durationMode === "round" ? "round" : "exact",
    anchorMode: b.anchorMode === "open" ? "open" : "clock",
    layout: b.layout === "compact" ? "compact" : "standard",
    template:
      b.template === "minimal" || b.template === "bold"
        ? b.template
        : "classic",
    radius:
      b.radius === "sharp" || b.radius === "large" || b.radius === "round"
        ? b.radius
        : "small",
    accentColor:
      typeof b.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(b.accentColor)
        ? b.accentColor.toLowerCase()
        : "#111114",
    languages: languages.length > 0 ? languages : ["el", "en"],
    defaultLanguage: languages.length
      ? languages.includes(b.defaultLanguage === "en" ? "en" : "el")
        ? b.defaultLanguage === "en"
          ? "en"
          : "el"
        : languages[0]
      : b.defaultLanguage === "en"
        ? "en"
        : "el",
    currency:
      typeof b.currency === "string" && /^[A-Z]{3}$/.test(b.currency)
        ? b.currency
        : "EUR",
    timezone:
      typeof b.timezone === "string" && b.timezone.trim()
        ? b.timezone.trim().slice(0, 100)
        : "Europe/Athens",
    homeUrl:
      typeof b.homeUrl === "string" ? b.homeUrl.trim().slice(0, 200) : "",
    logoKey:
      typeof b.logoKey === "string" && b.logoKey.trim()
        ? b.logoKey.trim()
        : null,
    staffClosures: Array.isArray(b.staffClosures)
      ? b.staffClosures.filter(
          (rule): rule is StaffClosureRule =>
            Boolean(rule) &&
            typeof rule === "object" &&
            typeof (rule as StaffClosureRule).id === "string" &&
            Array.isArray((rule as StaffClosureRule).staffIds) &&
            /^\d{4}-\d{2}-\d{2}$/.test((rule as StaffClosureRule).dateFrom) &&
            /^\d{4}-\d{2}-\d{2}$/.test((rule as StaffClosureRule).dateTo),
        )
      : [],
    closures: Array.isArray(b.closures)
      ? b.closures.filter((date): date is string => typeof date === "string")
      : [],
    recurringClosures: Array.isArray(b.recurringClosures)
      ? b.recurringClosures.filter(
          (item): item is { monthDay: string; label?: string } =>
            Boolean(item) &&
            typeof item === "object" &&
            /^\d{2}-\d{2}$/.test(String((item as { monthDay?: unknown }).monthDay)),
        )
      : [],
    specialHours:
      b.specialHours && typeof b.specialHours === "object"
        ? (b.specialHours as Record<string, BookingHoursDay>)
        : {},
    hours: { ...DEFAULT_BOOKING_HOURS, ...(b.hours ?? {}) },
  };
}

// ── slot engine (pure — exported for tests) ─────────────────────────────────

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (min: number): string =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export interface ExistingAppointment {
  /** "YYYY-MM-DDTHH:MM…" local naive datetime (how the app stores them). */
  scheduledStart: string;
  scheduledEnd: string | null;
}

/** ISO weekday (1=Mon … 7=Sun) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Free slot starts (HH:MM) for one day: generated from the day's opening
 *  hours every slotMinutes, minus slots where overlapping appointments reach
 *  capacity, minus anything before `notBefore` (lead time, same-day). */
export function computeDaySlots(args: {
  date: string;
  day: BookingHoursDay;
  slotMinutes: number;
  capacity: number;
  appointments: ExistingAppointment[];
  /** epoch-ms floor: slots starting before this are gone (now + lead). */
  notBeforeMs: number;
  durationMinutes?: number;
  bufferMinutes?: number;
  anchorMode?: "clock" | "open";
  backToBack?: "off" | "on" | "only";
}): string[] {
  if (!args.day.open) return [];
  const openMin = toMin(args.day.from);
  const closeMin = toMin(args.day.to);
  if (!(closeMin > openMin)) return [];

  // Existing appointments on this date as [startMin, endMin) intervals.
  const durationMinutes = Math.max(5, args.durationMinutes ?? args.slotMinutes);
  const bufferMinutes = Math.max(0, args.bufferMinutes ?? 0);
  const busy: Array<[number, number]> = [];
  for (const appt of args.appointments) {
    if (!appt.scheduledStart.startsWith(args.date)) continue;
    const startHHMM = appt.scheduledStart.slice(11, 16);
    if (!/^\d{2}:\d{2}$/.test(startHHMM)) continue;
    const start = toMin(startHHMM);
    let end = start + args.slotMinutes;
    if (appt.scheduledEnd && appt.scheduledEnd.startsWith(args.date)) {
      const endHHMM = appt.scheduledEnd.slice(11, 16);
      if (/^\d{2}:\d{2}$/.test(endHHMM) && toMin(endHHMM) > start) end = toMin(endHHMM);
    }
    busy.push([start - bufferMinutes, end + bufferMinutes]);
  }

  const slots: string[] = [];
  const firstStart =
    args.anchorMode === "clock"
      ? Math.ceil(openMin / args.slotMinutes) * args.slotMinutes
      : openMin;
  for (
    let start = firstStart;
    start + durationMinutes <= closeMin;
    start += args.slotMinutes
  ) {
    const end = start + durationMinutes;
    const slotStartMs = new Date(`${args.date}T${toHHMM(start)}:00`).getTime();
    if (slotStartMs < args.notBeforeMs) continue;
    const overlapping = busy.filter(([bStart, bEnd]) => bStart < end && bEnd > start).length;
    if (overlapping >= args.capacity) continue;
    if (
      args.backToBack === "only" &&
      busy.length > 0 &&
      !busy.some(([bStart, bEnd]) => bStart === end || bEnd === start)
    ) {
      continue;
    }
    slots.push(toHHMM(start));
  }
  return slots;
}

// ── data access ──────────────────────────────────────────────────────────────

// Token lives inside settings.data.booking.token (one settings row per org);
// the jsonb path probe uses raw SQL with values-only binding.
async function orgByToken(env: Env, token: string) {
  if (!token || token.length < 16 || token.length > 64) return null;
  const sql = getSql(env);
  const rows = (await sql(
    `SELECT organization_id, data FROM settings
     WHERE data->'booking'->>'token' = $1 AND deleted_at IS NULL LIMIT 1`,
    [token],
  )) as Array<{ organization_id: string; data: unknown }>;
  const row = rows[0];
  if (!row) return null;
  const booking = readBookingSettings({ data: row.data });
  if (!booking.enabled || booking.token !== token) return null;
  return { organizationId: row.organization_id, booking };
}

async function orgDisplayName(env: Env, organizationId: string): Promise<string> {
  const sql = getSql(env);
  const rows = (await sql(`SELECT "name" FROM "organization" WHERE "id" = $1 LIMIT 1`, [
    organizationId,
  ])) as Array<{ name: string }>;
  return rows[0]?.name ?? "";
}

async function appointmentsBetween(db: Db, orgId: string, from: string, to: string) {
  const rows = await db
    .select({
      publicId: serviceAppointments.publicId,
      scheduledStart: serviceAppointments.scheduledStart,
      scheduledEnd: serviceAppointments.scheduledEnd,
      status: serviceAppointments.status,
      deletedAt: serviceAppointments.deletedAt,
      isActive: serviceAppointments.isActive,
      personnelPublicId: serviceAppointments.personnelPublicId,
    })
    .from(serviceAppointments)
    .where(eq(serviceAppointments.organizationId, orgId));
  return rows.filter(
    (a) =>
      a.deletedAt == null &&
      a.isActive !== false &&
      !["cancelled", "no_show"].includes(a.status ?? "") &&
      a.scheduledStart >= from &&
      a.scheduledStart <= `${to}T23:59`,
  );
}

function staffDayHours(
  raw: unknown,
  fallback: BookingHoursDay,
): BookingHoursDay {
  const day = (raw ?? {}) as Record<string, unknown>;
  return {
    open: day.enabled === undefined ? fallback.open : day.enabled === true,
    from:
      typeof day.start === "string" && TIME_RE.test(day.start)
        ? day.start
        : fallback.from,
    to:
      typeof day.end === "string" && TIME_RE.test(day.end)
        ? day.end
        : fallback.to,
  };
}

function roundedServiceDuration(
  duration: number,
  booking: BookingSettings,
): number {
  const safe = Math.max(5, Math.trunc(duration || booking.slotMinutes));
  return booking.durationMode === "round"
    ? Math.ceil(safe / booking.slotMinutes) * booking.slotMinutes
    : safe;
}

async function publicBookingResources(db: Db, organizationId: string) {
  const [allLocations, allPersonnel, allServices] = await Promise.all([
    db.select().from(locations).where(eq(locations.organizationId, organizationId)),
    db.select().from(personnel).where(eq(personnel.organizationId, organizationId)),
    db
      .select()
      .from(productsServices)
      .where(eq(productsServices.organizationId, organizationId)),
  ]);
  const services = allServices
    .filter(
      (service) =>
        service.deletedAt == null &&
        service.isActive !== false &&
        service.bookableOnline === true,
    )
    .map((service) => ({
      id: service.publicId,
      name: service.customName,
      locationId: service.locationId ?? null,
      durationMinutes: Math.max(5, service.appointmentDurationMinutes ?? 30),
      price: Number(service.defaultPrice ?? 0),
    }));
  const serviceIds = new Set(services.map((service) => service.id));
  const staff = allPersonnel
    .filter(
      (person) =>
        person.deletedAt == null &&
        person.isActive !== false &&
        person.employmentStatus === "active",
    )
    .map((person) => ({
      id: person.publicId,
      name: person.preferredName || person.fullName,
      color: person.calendarColor ?? null,
      locationId: person.locationId ?? null,
      workingHours: person.workingHours ?? null,
      serviceIds: (person.bookableServiceIds ?? []).filter((id) => serviceIds.has(id)),
      serviceOverrides:
        person.bookableServiceOverrides &&
        typeof person.bookableServiceOverrides === "object"
          ? person.bookableServiceOverrides
          : {},
    }));
  return {
    locations: allLocations
      .filter(
        (location) =>
          location.deletedAt == null && location.isActive !== false,
      )
      .map((location) => ({
        id: location.publicId,
        name: location.name,
      })),
    services,
    staff,
  };
}

export function serviceForStaff<
  T extends { id: string; durationMinutes: number; price: number },
  S extends {
    serviceOverrides?: Record<
      string,
      { durationMinutes?: number | null; price?: number | null }
    >;
  },
>(service: T, staff: S): T {
  const override = staff.serviceOverrides?.[service.id];
  return {
    ...service,
    durationMinutes:
      Number(override?.durationMinutes) >= 5
        ? Math.min(1440, Math.trunc(Number(override?.durationMinutes)))
        : service.durationMinutes,
    price:
      Number(override?.price) >= 0 && override?.price != null
        ? Number(override.price)
        : service.price,
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function staffClosureApplies(
  rule: StaffClosureRule,
  date: string,
  staffId: string,
): boolean {
  if (!rule.staffIds.includes(staffId)) return false;
  if (date < rule.dateFrom || date > rule.dateTo) return false;
  if (rule.recurrence === "weekly") {
    return (rule.weekdays ?? []).includes(isoWeekday(date));
  }
  if (rule.recurrence === "monthly") {
    return date.slice(8) === rule.dateFrom.slice(8);
  }
  return true;
}

async function availabilityDays(args: {
  db: Db;
  organizationId: string;
  booking: BookingSettings;
  serviceId: string;
  staffId: string;
  locationId?: string;
  excludeAppointmentId?: string;
}) {
  const resources = await publicBookingResources(args.db, args.organizationId);
  const baseService = resources.services.find((item) => item.id === args.serviceId);
  const staff = resources.staff.find((item) => item.id === args.staffId);
  if (!baseService || !staff) return [];
  const locationId = args.booking.locationId ?? args.locationId ?? null;
  if (
    (locationId && !resources.locations.some((item) => item.id === locationId)) ||
    (locationId && baseService.locationId && baseService.locationId !== locationId) ||
    (locationId && staff.locationId && staff.locationId !== locationId) ||
    (!locationId &&
      baseService.locationId &&
      staff.locationId &&
      baseService.locationId !== staff.locationId)
  ) {
    return [];
  }
  const service = serviceForStaff(baseService, staff);
  if (staff.serviceIds.length > 0 && !staff.serviceIds.includes(service.id)) {
    return [];
  }
  const today = new Date();
  const horizonEnd = new Date(
    today.getTime() + args.booking.horizonDays * 86_400_000,
  );
  const from = isoDay(today);
  const to = isoDay(horizonEnd);
  const existing = (await appointmentsBetween(
    args.db,
    args.organizationId,
    from,
    to,
  )).filter(
    (appointment) =>
      appointment.personnelPublicId === staff.id &&
      appointment.publicId !== args.excludeAppointmentId,
  );
  const notBeforeMs = Date.now() + args.booking.leadHours * 3_600_000;
  const durationMinutes = roundedServiceDuration(
    service.durationMinutes,
    args.booking,
  );
  const staffHours = (staff.workingHours ?? {}) as Record<
    string,
    Record<string, unknown>
  >;
  const days: Array<{ date: string; slots: string[] }> = [];
  for (
    let ms = today.getTime();
    ms <= horizonEnd.getTime();
    ms += 86_400_000
  ) {
    const date = isoDay(new Date(ms));
    const staffClosures = args.booking.staffClosures.filter((rule) =>
      staffClosureApplies(rule, date, staff.id),
    );
    if (
      args.booking.closures.includes(date) ||
      args.booking.recurringClosures.some(
        (closure) => closure.monthDay === date.slice(5),
      ) ||
      staffClosures.some((closure) => closure.allDay)
    ) {
      continue;
    }
    const dayKey = String(isoWeekday(date));
    const fallback = args.booking.specialHours[date] ?? args.booking.hours[dayKey] ?? {
      open: false,
      from: "09:00",
      to: "17:00",
    };
    const rawDay = staffHours[`date:${date}`] ?? staffHours[dayKey];
    const day = staffDayHours(rawDay, fallback);
    const dayAppointments: ExistingAppointment[] = [...existing];
    for (const closure of staffClosures) {
      if (
        !closure.allDay &&
        TIME_RE.test(closure.start) &&
        TIME_RE.test(closure.end)
      ) {
        dayAppointments.push({
          scheduledStart: `${date}T${closure.start}`,
          scheduledEnd: `${date}T${closure.end}`,
        });
      }
    }
    if (
      rawDay &&
      typeof rawDay.breakStart === "string" &&
      typeof rawDay.breakEnd === "string" &&
      TIME_RE.test(rawDay.breakStart) &&
      TIME_RE.test(rawDay.breakEnd)
    ) {
      dayAppointments.push({
        scheduledStart: `${date}T${rawDay.breakStart}`,
        scheduledEnd: `${date}T${rawDay.breakEnd}`,
      });
    }
    const slots = computeDaySlots({
      date,
      day,
      slotMinutes: args.booking.slotMinutes,
      durationMinutes,
      bufferMinutes: args.booking.bufferMinutes,
      capacity: 1,
      appointments: dayAppointments,
      notBeforeMs,
      anchorMode: args.booking.anchorMode,
      backToBack: args.booking.backToBack,
    });
    if (slots.length > 0) days.push({ date, slots });
  }
  return days;
}

// ── public endpoints ─────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;

function isSlotConstraintConflict(error: unknown) {
  const candidate = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  return (
    candidate?.code === "23P01" ||
    candidate?.cause?.code === "23P01" ||
    candidate?.constraint === "service_appointments_no_staff_overlap" ||
    candidate?.cause?.constraint === "service_appointments_no_staff_overlap"
  );
}

type BookingContext = Context<{
  Bindings: Env;
  Variables: { pool: Pool };
}>;

const slotTaken = (c: BookingContext) =>
  c.json(
    {
      error: "That slot was just taken. Please choose another time.",
      code: "SLOT_TAKEN",
      retryable: false,
    },
    409,
  );

export function registerBookingRoutes(app: App) {
  app.get("/api/booking/manage/:manageToken", async (c) => {
    const db = getDb(c.env);
    const rows = await db
      .select()
      .from(serviceAppointments)
      .where(
        eq(
          serviceAppointments.publicManageToken,
          c.req.param("manageToken"),
        ),
      )
      .limit(1);
    const appointment = rows[0];
    if (!appointment || appointment.deletedAt != null) {
      return c.json({ error: "Booking not found" }, 404);
    }
    const settingsRows = await db
      .select()
      .from(settings)
      .where(eq(settings.organizationId, appointment.organizationId))
      .limit(1);
    const booking = readBookingSettings(settingsRows[0] ?? null);
    if (!booking.customerSelfManage) {
      return c.json({ error: "Customer booking changes are disabled" }, 403);
    }
    const resources = await publicBookingResources(
      db,
      appointment.organizationId,
    );
    const days =
      appointment.servicePublicId && appointment.personnelPublicId
        ? await availabilityDays({
            db,
            organizationId: appointment.organizationId,
            booking,
            serviceId: appointment.servicePublicId,
            staffId: appointment.personnelPublicId,
            locationId: appointment.locationId ?? undefined,
            excludeAppointmentId: appointment.publicId,
          })
        : [];
    return c.json({
      appointment: {
        reference: appointment.publicId,
        scheduledStart: appointment.scheduledStart,
        scheduledEnd: appointment.scheduledEnd,
        status: appointment.status,
        version: appointment.version,
        customerName: appointment.customerName,
        serviceId: appointment.servicePublicId,
        staffId: appointment.personnelPublicId,
      },
      orgName: await orgDisplayName(c.env, appointment.organizationId),
      cancelNoticeHours: booking.cancelNoticeHours,
      resources,
      days,
    });
  });

  app.patch("/api/booking/manage/:manageToken", async (c) => {
    const db = getDb(c.env);
    const rows = await db
      .select()
      .from(serviceAppointments)
      .where(
        eq(
          serviceAppointments.publicManageToken,
          c.req.param("manageToken"),
        ),
      )
      .limit(1);
    const appointment = rows[0];
    if (!appointment || appointment.deletedAt != null) {
      return c.json({ error: "Booking not found" }, 404);
    }
    const settingsRows = await db
      .select()
      .from(settings)
      .where(eq(settings.organizationId, appointment.organizationId))
      .limit(1);
    const booking = readBookingSettings(settingsRows[0] ?? null);
    if (!booking.customerSelfManage) {
      return c.json({ error: "Customer booking changes are disabled" }, 403);
    }
    const noticeFloor = Date.now() + booking.cancelNoticeHours * 3_600_000;
    if (new Date(appointment.scheduledStart).getTime() < noticeFloor) {
      return c.json({ error: "The change window for this booking has closed" }, 409);
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const expectedVersion = Number(body.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return c.json(
        {
          error: "Reload the booking before changing it.",
          code: "PRECONDITION_REQUIRED",
          retryable: true,
        },
        428,
      );
    }
    if (appointment.version !== expectedVersion) {
      return c.json(
        {
          error: "This booking changed elsewhere. Reload and try again.",
          code: "VERSION_CONFLICT",
          retryable: false,
          details: {
            expectedVersion,
            currentVersion: appointment.version,
            tombstone: false,
          },
        },
        409,
      );
    }
    if (body.action === "cancel") {
      const cancelled = await db
        .update(serviceAppointments)
        .set({
          status: "cancelled",
          version: appointment.version + 1,
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(serviceAppointments.id, appointment.id),
            eq(serviceAppointments.version, expectedVersion),
          ),
        )
        .returning({ id: serviceAppointments.id });
      if (cancelled.length === 0) {
        return c.json(
          { error: "This booking changed elsewhere.", code: "VERSION_CONFLICT" },
          409,
        );
      }
      return c.json({ updated: true, status: "cancelled" });
    }
    const date = String(body.date ?? "");
    const time = String(body.time ?? "");
    if (
      body.action !== "reschedule" ||
      !DATE_RE.test(date) ||
      !TIME_RE.test(time) ||
      !appointment.servicePublicId ||
      !appointment.personnelPublicId
    ) {
      return c.json({ error: "Pick a valid date and time" }, 400);
    }
    const days = await availabilityDays({
      db,
      organizationId: appointment.organizationId,
      booking,
      serviceId: appointment.servicePublicId,
      staffId: appointment.personnelPublicId,
      locationId: appointment.locationId ?? undefined,
      excludeAppointmentId: appointment.publicId,
    });
    if (!days.find((day) => day.date === date)?.slots.includes(time)) {
      return c.json({ error: "That slot is no longer available" }, 409);
    }
    const duration = Math.max(5, appointment.durationMinutes ?? booking.slotMinutes);
    const scheduledStart = `${date}T${time}`;
    const scheduledEnd = `${date}T${toHHMM(toMin(time) + duration)}`;
    const utcRange = appointmentUtcRange({
      scheduledStart,
      scheduledEnd,
      durationMinutes: duration,
      timeZone: booking.timezone,
    });
    if (!utcRange) return c.json({ error: "Pick a valid date and time" }, 400);
    try {
      const rescheduled = await db
        .update(serviceAppointments)
        .set({
          scheduledStart,
          scheduledEnd,
          scheduledStartUtc: utcRange.start,
          scheduledEndUtc: utcRange.end,
          status: "scheduled",
          version: (appointment.version ?? 1) + 1,
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(serviceAppointments.id, appointment.id),
            eq(serviceAppointments.version, expectedVersion),
          ),
        )
        .returning({ id: serviceAppointments.id });
      if (rescheduled.length === 0) {
        return c.json(
          { error: "This booking changed elsewhere.", code: "VERSION_CONFLICT" },
          409,
        );
      }
    } catch (error) {
      if (isSlotConstraintConflict(error)) return slotTaken(c);
      throw error;
    }
    return c.json({ updated: true, status: "scheduled", date, time });
  });

  app.get("/api/booking/:token/logo", async (c) => {
    const found = await orgByToken(c.env, c.req.param("token"));
    if (!found?.booking.logoKey) return c.notFound();
    const object = await c.env.FILES.get(found.booking.logoKey);
    if (!object) return c.notFound();
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("cache-control", "public, max-age=300");
    return new Response(object.body, { headers });
  });

  app.get("/api/booking/:token", async (c) => {
    const found = await orgByToken(c.env, c.req.param("token"));
    if (!found) return c.json({ error: "This booking page is not available" }, 404);
    const { organizationId, booking } = found;
    const db = getDb(c.env);

    const resources = await publicBookingResources(db, organizationId);
    const serviceId = c.req.query("serviceId") ?? "";
    const staffId = c.req.query("staffId") ?? "";
    const locationId = booking.locationId ?? c.req.query("locationId") ?? "";
    const days =
      serviceId && staffId
        ? await availabilityDays({
            db,
            organizationId,
            booking,
            serviceId,
            staffId,
            locationId,
          })
        : [];
    const publicResources = booking.locationId
      ? {
          locations: resources.locations.filter(
            (location) => location.id === booking.locationId,
          ),
          services: resources.services.filter(
            (service) =>
              !service.locationId || service.locationId === booking.locationId,
          ),
          staff: resources.staff.filter(
            (person) =>
              !person.locationId || person.locationId === booking.locationId,
          ),
        }
      : resources;

    return c.json({
      orgName: await orgDisplayName(c.env, organizationId),
      slotMinutes: booking.slotMinutes,
      layout: booking.layout,
      theme: {
        template: booking.template,
        radius: booking.radius,
        accentColor: booking.accentColor,
        languages: booking.languages,
        defaultLanguage: booking.defaultLanguage,
        currency: booking.currency,
        timezone: booking.timezone,
        homeUrl: booking.homeUrl,
        logoUrl: booking.logoKey
          ? `/api/booking/${encodeURIComponent(c.req.param("token"))}/logo`
          : null,
      },
      customerSelfManage: booking.customerSelfManage,
      locationId: locationId || null,
      resources: publicResources,
      days,
    });
  });

  app.post("/api/booking/:token", async (c) => {
    const found = await orgByToken(c.env, c.req.param("token"));
    if (!found) return c.json({ error: "This booking page is not available" }, 404);
    const { organizationId, booking } = found;
    const db = getDb(c.env);

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const date = String(body.date ?? "");
    const time = String(body.time ?? "");
    const serviceId = String(body.serviceId ?? "");
    const staffId = String(body.staffId ?? "");
    const locationId = booking.locationId ?? String(body.locationId ?? "");
    const name = String(body.name ?? "").trim().slice(0, 200);
    const phone = String(body.phone ?? "").trim().slice(0, 40);
    const email = String(body.email ?? "").trim().slice(0, 200);
    const notes = String(body.notes ?? "").trim().slice(0, 1000);
    if (!DATE_RE.test(date) || !TIME_RE.test(time)) return c.json({ error: "Pick a date and time" }, 400);
    if (!name || !phone) return c.json({ error: "Your name and phone are required" }, 400);
    const resources = await publicBookingResources(db, organizationId);
    const baseService = resources.services.find((item) => item.id === serviceId);
    const staff = resources.staff.find((item) => item.id === staffId);
    if (!baseService || !staff) {
      return c.json({ error: "Choose a service and staff member" }, 400);
    }
    if (
      !locationId ||
      !resources.locations.some((item) => item.id === locationId) ||
      (baseService.locationId && baseService.locationId !== locationId) ||
      (staff.locationId && staff.locationId !== locationId)
    ) {
      return c.json({ error: "Choose a valid location" }, 400);
    }
    const service = serviceForStaff(baseService, staff);

    // Synthetic org session — the booking token is the capability.
    const session: OrgSession = {
      userId: "booking-page",
      organizationId,
      role: "editor",
      user: { id: "booking-page", email: "booking-page", name: "Customer (booking page)" },
    };
    const durationMinutes = roundedServiceDuration(
      service.durationMinutes,
      booking,
    );
    const manageToken = crypto.randomUUID();
    const idempotencyKey =
      c.req.header("Idempotency-Key")?.trim() || `booking-appt-${crypto.randomUUID()}`;
    let appointment: { id?: string; publicId?: string };
    try {
      // This is a friendly freshness check only. The shared appointment mutation
      // owns the serializable transaction and the database reservation constraint
      // remains the final arbiter when concurrent requests both observe the slot.
      const days = await availabilityDays({
        db,
        organizationId,
        booking,
        serviceId,
        staffId,
        locationId,
      });
      if (!days.find((day) => day.date === date)?.slots.includes(time)) {
        throw Object.assign(new Error("SLOT_TAKEN"), { code: "SLOT_TAKEN" });
      }
      appointment = (await serviceAppointmentHandlers["serviceAppointments.upsertServiceAppointment"]({
        db,
        env: c.env,
        auth: null as never,
        headers: c.req.raw.headers,
        session,
        pool: c.get("pool"),
        args: {
          personnelId: staffId,
          serviceId,
          locationId,
          customerName: name,
          customerPhone: phone,
          ...(email ? { customerEmail: email } : {}),
          durationMinutes,
          totalPrice: service.price,
          source: "public_booking",
          publicManageToken: manageToken,
          scheduledStart: `${date}T${time}`,
          scheduledEnd: `${date}T${toHHMM(toMin(time) + durationMinutes)}`,
          timezone: booking.timezone,
          status: "scheduled",
          appointmentType: "service",
          ...(notes ? { notes } : {}),
          clientMutationId: idempotencyKey,
        },
      })) as { id?: string; publicId?: string };
    } catch (error) {
      if (
        isSlotConstraintConflict(error) ||
        (error as { code?: string })?.code === "SLOT_TAKEN"
      ) {
        return slotTaken(c);
      }
      throw error;
    }

    return c.json({
      booked: true,
      date,
      time,
      reference: appointment.publicId ?? appointment.id ?? null,
      manageToken: booking.customerSelfManage ? manageToken : null,
    });
  });
}
