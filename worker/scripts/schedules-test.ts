// Direct handler test for scheduled reports + threshold alerts (Tier 1).
//   DATABASE_URL=... bun scripts/schedules-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { inventoryHandlers } from "../src/routes/inventory";
import { locationHandlers } from "../src/routes/locations";
import { reportHandlers } from "../src/routes/reports";
import {
  businessClock,
  buildLowStockEmail,
  buildReportEmail,
  isDue,
  runDueSchedules,
  scheduleHandlers,
  toCsv,
} from "../src/routes/schedules";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env; // no RESEND key → sends skip
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `sch-org-${Date.now()}`;
const session = { userId: "u-sch", organizationId: orgId, role: "owner", user: { id: "u-sch", email: "s@test" } };
const all = { ...customerHandlers, ...customerSaleHandlers, ...inventoryHandlers, ...locationHandlers, ...reportHandlers, ...scheduleHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── isDue / businessClock (pure) ───────────────────────────────────────────────
const clock = { hour: 7, isoWeekday: 3, dayOfMonth: 15, dateKey: "2026-07-15" };
const base = { enabled: true, cadence: "daily", dayOfWeek: null, dayOfMonth: null, hourLocal: 7, lastRunAt: null };
check("daily due at matching hour", isDue(base as any, clock as any));
check("not due at other hour", !isDue({ ...base, hourLocal: 8 } as any, clock as any));
check("disabled never due", !isDue({ ...base, enabled: false } as any, clock as any));
check("weekly due on matching weekday", isDue({ ...base, cadence: "weekly", dayOfWeek: 3 } as any, clock as any));
check("weekly not due on other weekday", !isDue({ ...base, cadence: "weekly", dayOfWeek: 4 } as any, clock as any));
check("monthly due on matching day", isDue({ ...base, cadence: "monthly", dayOfMonth: 15 } as any, clock as any));
check("monthly not due on other day", !isDue({ ...base, cadence: "monthly", dayOfMonth: 16 } as any, clock as any));
// lastRunAt guard uses the business date of the run (the computer's zone: run with TZ=Europe/Athens)
const ranToday = new Date("2026-07-15T05:00:00+03:00").getTime();
const ranYesterday = new Date("2026-07-14T07:30:00+03:00").getTime();
check("not due twice same business day", !isDue({ ...base, lastRunAt: ranToday } as any, clock as any));
check("due again the next business day", isDue({ ...base, lastRunAt: ranYesterday } as any, clock as any));
// Athens is +2/+3 vs UTC: 22:30 UTC on the 14th is 01:30 on the 15th in July (EEST)
const late = businessClock(new Date("2026-07-14T22:30:00Z"), "Europe/Athens");
check("businessClock crosses midnight (DST-safe)", late.dateKey === "2026-07-15" && late.hour === 1, `${late.dateKey} ${late.hour}h`);

// ── email builders (pure) ────────────────────────────────────────────────────
const csv = toCsv(["A", "B"], [["x,y", 'he said "hi"']]);
check("csv quoting", csv === 'A,B\n"x,y","he said ""hi"""', csv);
const repEmail = buildReportEmail("Sales by month", "2026-07-12", {
  rows: [{ key: "2026-06", label: "2026-06", value: 1234.5, count: 3 }],
  meta: { source: "customer_sales", metricMoney: true, groupKind: "time", total: 1234.5, count: 1 },
});
check("report email has money total + csv attachment", repEmail.html.includes("1.234,50") && repEmail.attachments?.length === 1 && !repEmail.empty);
check("report email escapes html", buildReportEmail("<b>x</b>", "d", { rows: [], meta: { source: "s", metricMoney: false, groupKind: "text", total: 0, count: 0 } }).html.includes("&lt;b&gt;x&lt;/b&gt;"));
const emptyAlert = buildLowStockEmail("2026-07-12", []);
check("empty low-stock digest is marked empty", emptyAlert.empty);

// ── seed org data ────────────────────────────────────────────────────────────
const loc = await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
await call("inventory.upsertInventoryItem", { sku: "LOW-1", name: "Low widget", currentStock: 1, minimumStock: 5, costPrice: 2, locationId: loc.publicId, clientMutationId: "i1" });
await call("inventory.upsertInventoryItem", { sku: "OK-1", name: "Healthy widget", currentStock: 50, minimumStock: 5, costPrice: 2, locationId: loc.publicId, clientMutationId: "i2" });
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Slow Payer", email: "slow@pay.example", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
await sql`INSERT INTO customer_sales (id, organization_id, public_id, customer_public_id, sale_date, amount, payment_status, created_at)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'SAL-SCHT0001', ${cust.publicId}, '2026-05-01', 300, 'unpaid', ${Date.now()})`;
const saved = await call("reports.saveReport", { name: "Sales by month", config: { source: "customer_sales", metric: { field: "amount", agg: "sum" }, groupBy: "month" }, clientMutationId: "r1" });

// ── CRUD ─────────────────────────────────────────────────────────────────────
const schRep = await call("schedules.saveSchedule", {
  kind: "report", savedReportId: saved.publicId, cadence: "weekly", dayOfWeek: 1,
  hourLocal: 7, recipients: ["Boss@Example.com", "boss@example.com", "cfo@example.com"],
  clientMutationId: "sc1",
});
check("schedule SCH- id", /^SCH-/.test(schRep.id));
check("schedule name defaults to report name", schRep.name === "Sales by month");
check("recipients deduped + lowercased", schRep.recipients.length === 2 && schRep.recipients[0] === "boss@example.com");
check("enabled by default", schRep.enabled === true);

const replay = await call("schedules.saveSchedule", {
  kind: "report", savedReportId: saved.publicId, cadence: "weekly", dayOfWeek: 1,
  hourLocal: 7, recipients: ["boss@example.com"], clientMutationId: "sc1",
});
check("idempotent replay returns same schedule", replay.id === schRep.id);

const schLow = await call("schedules.saveSchedule", { kind: "low_stock", cadence: "daily", hourLocal: 6, recipients: ["ops@example.com"], clientMutationId: "sc2" });
check("alert gets default name", schLow.name === "Low stock alert");
const schRec = await call("schedules.saveSchedule", { kind: "receivables", cadence: "monthly", dayOfMonth: 1, hourLocal: 8, recipients: ["cfo@example.com"], clientMutationId: "sc3" });
check("list has 3 schedules", (await call("schedules.listSchedules", {})).length === 3);

const edited = await call("schedules.saveSchedule", { id: schRep.id, kind: "report", savedReportId: saved.publicId, cadence: "daily", hourLocal: 9, recipients: ["boss@example.com"], enabled: false, clientMutationId: "sc1-edit" });
check("edit updates cadence + disables", edited.cadence === "daily" && edited.enabled === false && edited.dayOfWeek == null);

let badReport = false;
try { await call("schedules.saveSchedule", { kind: "report", savedReportId: "RPT-NOPE0000", cadence: "daily", hourLocal: 7, recipients: ["a@b.co"], clientMutationId: "sc-bad" }); }
catch (e: any) { badReport = /not found/i.test(e.message); }
check("report schedule requires existing saved report", badReport);

let badEmail = false;
try { await call("schedules.saveSchedule", { kind: "low_stock", cadence: "daily", hourLocal: 7, recipients: ["not-an-email"], clientMutationId: "sc-bad2" }); }
catch (e: any) { badEmail = /Invalid recipient/.test(e.message); }
check("invalid recipient rejected", badEmail);

// ── runNow (no RESEND key → skipped, but content is computed) ───────────────
const runRep = await call("schedules.runNow", { id: schRep.id, clientMutationId: "rn1" });
check("report runNow skips gracefully (no email key)", runRep.status === "skipped" && runRep.emailConfigured === false, runRep.status);
check("report runNow computed a subject", typeof runRep.subject === "string" && runRep.subject.includes("Sales by month"));

const runLow = await call("schedules.runNow", { id: schLow.id, clientMutationId: "rn2" });
check("low-stock runNow skipped with digest subject", runLow.status === "skipped" && /Low stock alert — 1 item/.test(runLow.subject ?? ""), runLow.subject);

const runRec = await call("schedules.runNow", { id: schRec.id, clientMutationId: "rn3" });
check("receivables runNow skipped with outstanding", runRec.status === "skipped" && /300/.test(runRec.subject ?? ""), runRec.subject);

// empty alert → 'empty' (no send): clear the unpaid sale first
await sql`UPDATE customer_sales SET payment_status = 'paid' WHERE organization_id = ${orgId}`;
const runEmpty = await call("schedules.runNow", { id: schRec.id, clientMutationId: "rn4" });
check("empty receivables digest reports 'empty'", runEmpty.status === "empty", runEmpty.status);

check("lastStatus recorded on the row", (await call("schedules.listSchedules", {})).find((s: any) => s.id === schRec.id)?.lastStatus === "empty");

// ── cron sweep (runDueSchedules claims lastRunAt exactly once) ──────────────
// Point the low-stock schedule at the current business hour so it's due now.
const nowClock = businessClock();
await call("schedules.saveSchedule", { id: schLow.id, kind: "low_stock", cadence: "daily", hourLocal: nowClock.hour, recipients: ["ops@example.com"], clientMutationId: "sc2-now" });
const sweep1 = await runDueSchedules(env);
check("cron sweep runs the due schedule", sweep1.ran >= 1, JSON.stringify(sweep1));
const sweep2 = await runDueSchedules(env);
const lowAfter = (await call("schedules.listSchedules", {})).find((s: any) => s.id === schLow.id);
check("second sweep same day runs nothing for it", lowAfter.lastRunAt != null && sweep2.due === 0, JSON.stringify(sweep2));

// ── count_due kind (cycle counting) ─────────────────────────────────────────
// The seeded LOW-1 / OK-1 items were never counted → both are due.
const schCount = await call("schedules.saveSchedule", { kind: "count_due", cadence: "monthly", dayOfMonth: 1, hourLocal: 7, recipients: ["ops@example.com"], clientMutationId: "sc-count" });
check("count_due gets default name", schCount.name === "Cycle count reminder");
const runCount = await call("schedules.runNow", { id: schCount.id, clientMutationId: "rn-count" });
check("count_due digest lists the 2 uncounted items", runCount.status === "skipped" && /Cycle count due — 2 items/.test(runCount.subject ?? ""), runCount.subject);
await call("schedules.deleteSchedule", { id: schCount.id, clientMutationId: "del-count" });

// ── delete ───────────────────────────────────────────────────────────────────
check("delete schedule", (await call("schedules.deleteSchedule", { id: schRec.id, clientMutationId: "del1" })).success === true);
check("list back to 2", (await call("schedules.listSchedules", {})).length === 2);

// ── cleanup ──
await sql`DELETE FROM report_schedules WHERE organization_id = ${orgId}`;
await sql`DELETE FROM saved_reports WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sales WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_stock_movements WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
