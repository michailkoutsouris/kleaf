// Direct handler test for personnel hours capture (Tier 2 #5).
//   DATABASE_URL=... bun scripts/shifts-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { hoursCsv, computeExport } from "../src/routes/accountant";
import { locationHandlers } from "../src/routes/locations";
import { personnelHandlers } from "../src/routes/personnel";
import { computeShiftHours, shiftHandlers } from "../src/routes/shifts";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `wsh-org-${Date.now()}`;
const session = { userId: "u-wsh", organizationId: orgId, role: "owner", user: { id: "u-wsh", email: "w@test" } };
const all = { ...locationHandlers, ...personnelHandlers, ...shiftHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectErr = async (label: string, fn: () => Promise<unknown>, re: RegExp) => {
  try { await fn(); check(label, false, "no error"); }
  catch (e: any) { check(label, re.test(e.message), e.message); }
};

// ── computeShiftHours (pure) ─────────────────────────────────────────────────
check("9-17 minus 30' = 7.5h", computeShiftHours("09:00", "17:00", 30) === 7.5);
check("overnight 22:00-06:00 = 8h", computeShiftHours("22:00", "06:00", 0) === 8);
check("quarter hours round to 2dp", computeShiftHours("09:00", "17:20", 0) === 8.33);
try { computeShiftHours("09:00", "09:30", 60); check("break > shift rejected", false); }
catch (e: any) { check("break > shift rejected", /break/.test(e.message)); }

// ── seed a person ────────────────────────────────────────────────────────────
await call("locations.upsertLocation", { name: "Shop", type: "store", clientMutationId: "l1" });
const person = await call("personnel.upsertPersonnel", {
  firstName: "Nikos", lastName: "Mastoras",
  officialTitleUri: "http://esco/test", officialTitleCode: "7231",
  officialTitleLabelEn: "Mechanic", officialTitleLabelEl: "Μηχανικός",
  iscoCode: "7231", employmentType: "full_time", employmentStatus: "active",
  clientMutationId: "p1",
});
const personId = person.publicId ?? person.id;
check("person created", /^PER-/.test(personId ?? ""), personId);

// ── CRUD ─────────────────────────────────────────────────────────────────────
const s1 = await call("shifts.upsertShift", { personnelId: personId, date: "2026-07-06", startTime: "09:00", endTime: "17:00", breakMinutes: 30, clientMutationId: "s1" });
check("shift WSH- id + hours 7.5", /^WSH-/.test(s1.id) && s1.hours === 7.5 && s1.personName === "Nikos Mastoras", JSON.stringify(s1).slice(0, 120));
const replay = await call("shifts.upsertShift", { personnelId: personId, date: "2026-07-06", startTime: "09:00", endTime: "17:00", breakMinutes: 30, clientMutationId: "s1" });
check("idempotent replay", replay.id === s1.id);
await call("shifts.upsertShift", { personnelId: personId, date: "2026-07-07", startTime: "22:00", endTime: "06:00", clientMutationId: "s2" });

const list = await call("shifts.listShifts", { from: "2026-07-01", to: "2026-07-31" });
check("list 2 shifts sorted by date", list.length === 2 && list[0].date === "2026-07-06");
const edited = await call("shifts.upsertShift", { id: s1.id, personnelId: personId, date: "2026-07-06", startTime: "08:00", endTime: "16:00", breakMinutes: 0, clientMutationId: "s1-edit" });
check("edit recomputes hours (8)", edited.hours === 8);

await expectErr("bad time rejected", () => call("shifts.upsertShift", { personnelId: personId, date: "2026-07-08", startTime: "25:00", endTime: "17:00", clientMutationId: "s-bad" }), /Invalid arguments|HH:MM/);
await expectErr("unknown person rejected", () => call("shifts.upsertShift", { personnelId: "PER-NOPE0000", date: "2026-07-08", startTime: "09:00", endTime: "17:00", clientMutationId: "s-bad2" }), /not found/i);

// ── accountant hours export ──────────────────────────────────────────────────
const exp = await computeExport(db, orgId, "2026-07-01", "2026-07-31");
check("export carries shifts + per-person totals", exp.shifts.length === 2 && exp.hoursRows[0].hours === 16 && exp.hoursRows[0].personName === "Nikos Mastoras", JSON.stringify(exp.hoursRows));
check("hours csv renders", hoursCsv(exp.shifts).includes("Nikos Mastoras"));

// delete
check("delete shift", (await call("shifts.deleteShift", { id: s1.id, clientMutationId: "d1" })).success === true);
check("list back to 1", (await call("shifts.listShifts", { from: "2026-07-01", to: "2026-07-31" })).length === 1);

// ── cleanup ──
await sql`DELETE FROM work_shifts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM personnel WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
