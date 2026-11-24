// Direct handler test for calendar (custom events + projection).
//   DATABASE_URL=... bun scripts/calendar-test.ts
import { getDb } from "../src/db/client";
import { calendarHandlers } from "../src/routes/calendar";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-cal", organizationId: `cal-org-${Date.now()}`, role: "owner",
  user: { id: "u-cal", email: "cal@test" },
};
const all = { ...calendarHandlers, ...catalogHandlers, ...customerHandlers, ...customerSaleHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const page = (a: Record<string, unknown> = {}) => call("calendar.listCalendarPageData", a);

// ── custom event CRUD ─────────────────────────────────────────────────────
const ev = await call("calendar.upsertCalendarEvent", {
  title: "Team meeting", startAt: "2026-07-01T09:00:00.000Z", endAt: "2026-07-01T10:00:00.000Z",
  calendarId: "custom", color: "#112233", clientMutationId: "e1",
});
check("event id custom:", /^custom:CAL-/.test(ev.id));
check("event source custom", ev.source === "custom");
check("event color", ev.color === "#112233");
check("event editable", ev.editable === true);
const recordId = ev.recordId;

let pd = await page();
check("projection has built-in calendars", pd.calendars.some((c: any) => c.id === "sales") && pd.calendars.some((c: any) => c.id === "vehicles"));
check("projection includes custom event", pd.events.some((e: any) => e.recordId === recordId && e.source === "custom"));

// update
const ev2 = await call("calendar.upsertCalendarEvent", { id: recordId, title: "Team sync", startAt: "2026-07-01T09:00:00.000Z", calendarId: "custom", clientMutationId: "e2" });
check("event updated title", ev2.title === "Team sync");

// new calendar source
const ev3 = await call("calendar.upsertCalendarEvent", { title: "Holiday", startAt: "2026-07-04", allDay: true, newCalendarTitle: "Company", newCalendarColor: "#445566", clientMutationId: "e3" });
check("new-calendar event uses new source id", /^CLS-/.test(ev3.calendarId));
pd = await page();
check("projection includes new custom calendar", pd.calendars.some((c: any) => c.id === ev3.calendarId && c.title === "Company"));

// recurrence
const rec = await call("calendar.upsertCalendarEvent", {
  title: "Standup", startAt: "2026-07-06T08:00:00.000Z",
  recurrence: { frequency: "weekly", interval: 1, count: 3 }, clientMutationId: "e4",
});
check("recurring master not editable", rec.editable === false);
pd = await page({ from: "2026-06-01", to: "2026-09-01" });
const standups = pd.events.filter((e: any) => e.recordId === rec.recordId);
check("recurrence expands to 3 instances", standups.length === 3, String(standups.length));

// ── operational projection (customer sale) ────────────────────────────────
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Jane", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Consulting", defaultPrice: 250, vatRate: 24, manualTemplate: { categoryCode: "62", categoryLabel: "Service", templateName: "Consulting" }, clientMutationId: "p1" });
await call("customerSales.upsertCustomerSale", { id: "SAL-CAL00001", customerId: cust.publicId, date: "2026-07-10", paymentMethod: "cash", items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 250 }], clientMutationId: "s1", syncId: "SAL-CAL00001" });
pd = await page();
const saleEvent = pd.events.find((e: any) => e.recordId === "SAL-CAL00001" && e.calendarId === "sales");
check("projection includes customer sale", !!saleEvent, saleEvent?.title);
check("sale event amount", saleEvent?.amount === 250);
check("metrics operationEvents >= 1", pd.metrics.operationEvents >= 1);

// delete custom event
const del = await call("calendar.deleteCalendarEvent", { id: recordId, clientMutationId: "e-del" });
check("delete returns id", del.id === recordId);
pd = await page();
check("deleted event gone from projection", !pd.events.some((e: any) => e.recordId === recordId));

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
