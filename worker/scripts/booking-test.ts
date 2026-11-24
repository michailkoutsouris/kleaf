// Direct handler + endpoint test for the online booking page (Tier 2 #6).
//   DATABASE_URL=... bun scripts/booking-test.ts
import { Hono } from "hono";
import { getDb, getSql, createPool } from "../src/db/client";
import { computeDaySlots, isoWeekday, registerBookingRoutes } from "../src/routes/booking";
import { locationHandlers } from "../src/routes/locations";
import { serviceAppointmentHandlers } from "../src/routes/serviceAppointments";
import { settingsHandlers } from "../src/routes/settings";
import { personnelHandlers } from "../src/routes/personnel";
import { vehicleHandlers } from "../src/routes/vehicles";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `bkg-org-${Date.now()}`;
const session = { userId: "u-bkg", organizationId: orgId, role: "owner", user: { id: "u-bkg", email: "b@test" } };
const all = { ...locationHandlers, ...personnelHandlers, ...serviceAppointmentHandlers, ...settingsHandlers, ...vehicleHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = new Hono<any>();
app.use("*", async (c, next) => { c.set("pool", pool); await next(); });
registerBookingRoutes(app as never);
const publicFetch = async (path: string, init?: RequestInit) => {
  const res = await app.fetch(new Request(`http://x${path}`, init), env, {
    waitUntil: () => undefined, passThroughOnException: () => undefined,
  } as never);
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── slot engine (pure) ───────────────────────────────────────────────────────
const day = { open: true, from: "09:00", to: "12:00" };
const base = { date: "2026-07-20", day, slotMinutes: 60, capacity: 1, notBeforeMs: 0 };
check("empty day → 3 hourly slots", computeDaySlots({ ...base, appointments: [] }).join(",") === "09:00,10:00,11:00");
check("booked slot removed", computeDaySlots({ ...base, appointments: [{ scheduledStart: "2026-07-20T10:00", scheduledEnd: null }] }).join(",") === "09:00,11:00");
check("capacity 2 keeps a half-booked slot", computeDaySlots({ ...base, capacity: 2, appointments: [{ scheduledStart: "2026-07-20T10:00", scheduledEnd: null }] }).length === 3);
check("long appointment blocks its whole range", computeDaySlots({ ...base, appointments: [{ scheduledStart: "2026-07-20T09:00", scheduledEnd: "2026-07-20T11:00" }] }).join(",") === "11:00");
check("closed day → no slots", computeDaySlots({ ...base, day: { ...day, open: false }, appointments: [] }).length === 0);
check("lead time trims early slots", computeDaySlots({ ...base, appointments: [], notBeforeMs: new Date("2026-07-20T09:30:00").getTime() }).join(",") === "10:00,11:00");
check("other-day appointments ignored", computeDaySlots({ ...base, appointments: [{ scheduledStart: "2026-07-21T10:00", scheduledEnd: null }] }).length === 3);
check("service duration spans multiple grid slots", computeDaySlots({ ...base, slotMinutes: 30, durationMinutes: 60, appointments: [] }).join(",") === "09:00,09:30,10:00,10:30,11:00");
check("buffer blocks time around a booking", !computeDaySlots({ ...base, slotMinutes: 30, durationMinutes: 30, bufferMinutes: 15, appointments: [{ scheduledStart: "2026-07-20T10:00", scheduledEnd: "2026-07-20T10:30" }] }).includes("09:30"));
check("isoWeekday Monday=1 Sunday=7", isoWeekday("2026-07-20") === 1 && isoWeekday("2026-07-26") === 7);

// ── settings + endpoints ─────────────────────────────────────────────────────
const loc = await call("locations.upsertLocation", { name: "Consultation Studio", type: "office", clientMutationId: "l1" });
const saved = await call("settings.updateBookingSettings", {
  enabled: true, slotMinutes: 60, capacity: 1, leadHours: 0, horizonDays: 10,
  cancelNoticeHours: 0,
  clientMutationId: "bs1",
});
const token = saved.booking.token;
check("enabling mints a token", typeof token === "string" && token.length >= 24, token);
const settingsOut = await call("settings.getSettings", {});
check("getSettings exposes booking config", settingsOut.booking?.enabled === true && settingsOut.booking?.token === token);

const serviceId = `PSV-${Date.now().toString(36).slice(-8).toUpperCase().padStart(8, "0")}`;
await sql`INSERT INTO products_services (id, organization_id, public_id, template_public_id, custom_name, default_price, item_type, unit_label, location_id, is_active, bookable_online, appointment_duration_minutes, created_at) VALUES (${crypto.randomUUID()}, ${orgId}, ${serviceId}, 'PST-BOOKING', 'Consultation', 50, 'service', 'τεμ.', ${loc.publicId}, true, true, 60, ${Date.now()})`;
const staff = await call("personnel.upsertPersonnel", {
  firstName: "Maria", lastName: "Staff", officialTitleUri: "urn:test", officialTitleCode: "test",
  officialTitleLabelEn: "Specialist", officialTitleLabelEl: "Ειδικός", iscoCode: "0000",
  employmentType: "full_time", employmentStatus: "active", locationId: loc.publicId,
  workingHours: Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((key) => [key, { enabled: true, start: "09:00", end: "12:00" }])),
  bookableServiceIds: [serviceId], clientMutationId: "personnel-booking-1",
});

const page = await publicFetch(`/api/booking/${token}`);
check("public page exposes canonical services and staff", page.status === 200 && page.body.resources.services.length === 1 && page.body.resources.staff.length === 1);
check("public page exposes canonical locations", page.body.resources.locations.some((location: any) => location.id === loc.publicId));
const available = await publicFetch(`/api/booking/${token}?locationId=${loc.publicId}&serviceId=${serviceId}&staffId=${staff.publicId}`);
check("selected service and staff expose live slots", available.status === 200 && available.body.days.length > 0, String(available.body?.days?.length));
const firstDay = available.body.days[0];
check("first open day has hourly slots", firstDay.slots.includes("09:00") || firstDay.slots.length > 0, JSON.stringify(firstDay));

// Book a universal appointment without any vehicle data.
const slotDate = firstDay.date;
const slotTime = firstDay.slots[0];
const bookRes = await publicFetch(`/api/booking/${token}`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ date: slotDate, time: slotTime, locationId: loc.publicId, serviceId, staffId: staff.publicId, name: "Maria", phone: "6900000000", email: "maria@example.test", notes: "First consultation" }),
});
check("booking 200 with reference", bookRes.status === 200 && bookRes.body.booked === true && /^APT-/.test(bookRes.body.reference ?? ""), JSON.stringify(bookRes.body));

// slot now gone; double-book rejected
const page2 = await publicFetch(`/api/booking/${token}?locationId=${loc.publicId}&serviceId=${serviceId}&staffId=${staff.publicId}`);
const day2 = page2.body.days.find((d: any) => d.date === slotDate);
check("booked slot removed from availability", !(day2?.slots ?? []).includes(slotTime));
const dbl = await publicFetch(`/api/booking/${token}`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ date: slotDate, time: slotTime, locationId: loc.publicId, serviceId, staffId: staff.publicId, name: "Nikos", phone: "6911111111" }),
});
check("double booking 409", dbl.status === 409);

// Appointment carries contact + staff/service data and does not create or
// require any unrelated domain entity.
const appt = await sql`SELECT customer_name, customer_phone, customer_email, personnel_public_id, service_public_id, vehicle_id, location_id, status, appointment_type FROM service_appointments WHERE organization_id = ${orgId} ORDER BY created_at LIMIT 1`;
check("appointment carries structured customer and staff/service data", appt[0].customer_name === "Maria" && appt[0].customer_phone === "6900000000" && appt[0].personnel_public_id === staff.publicId && appt[0].service_public_id === serviceId);
check("appointment carries optional customer email", appt[0].customer_email === "maria@example.test");
check("universal appointment has no unrelated link", appt[0].vehicle_id == null);
const vehicleRows = await sql`SELECT count(*)::int AS c FROM vehicles WHERE organization_id = ${orgId} AND deleted_at IS NULL`;
check("universal booking creates no unrelated rows", vehicleRows[0].c === 0, String(vehicleRows[0].c));
check("appointment inherits the assigned staff routing", appt[0].location_id === loc.publicId);
check("scheduled service appointment", appt[0].status === "scheduled" && appt[0].appointment_type === "service");

// Customer self-management uses the private token, not an authenticated org session.
const manageToken = bookRes.body.manageToken;
const manage = await publicFetch(`/api/booking/manage/${manageToken}`);
check("private management link loads the booking", manage.status === 200 && manage.body.appointment.reference === bookRes.body.reference);
const alternative = manage.body.days
  .flatMap((entry: any) => entry.slots.map((time: string) => ({ date: entry.date, time })))
  .find((slot: { date: string; time: string }) => slot.date !== slotDate || slot.time !== slotTime);
check("management page exposes an alternative staff slot", Boolean(alternative));
if (alternative) {
  const rescheduled = await publicFetch(`/api/booking/manage/${manageToken}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reschedule", ...alternative }),
  });
  check("customer can reschedule from the private link", rescheduled.status === 200 && rescheduled.body.status === "scheduled", JSON.stringify(rescheduled.body));
}
const cancelled = await publicFetch(`/api/booking/manage/${manageToken}`, {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "cancel" }),
});
check("customer can cancel from the private link", cancelled.status === 200 && cancelled.body.status === "cancelled", JSON.stringify(cancelled.body));

// bad requests
check("missing service/staff 400", (await publicFetch(`/api/booking/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: slotDate, time: "11:00", name: "X", phone: "69" }) })).status === 400);
check("unknown token 404", (await publicFetch(`/api/booking/AAAAAAAAAAAAAAAAAAAAAAAA`)).status === 404);

// disable keeps the token but kills the page
await call("settings.updateBookingSettings", { enabled: false, clientMutationId: "bs2" });
check("disabled page 404", (await publicFetch(`/api/booking/${token}`)).status === 404);
const reEnabled = await call("settings.updateBookingSettings", { enabled: true, clientMutationId: "bs3" });
check("re-enable keeps the same token/URL", reEnabled.booking.token === token);

// ── cleanup ──
await sql`DELETE FROM service_appointments WHERE organization_id = ${orgId}`;
await sql`DELETE FROM personnel WHERE organization_id = ${orgId}`;
await sql`DELETE FROM products_services WHERE organization_id = ${orgId}`;
await sql`DELETE FROM vehicles WHERE organization_id = ${orgId}`;
await sql`DELETE FROM settings WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
