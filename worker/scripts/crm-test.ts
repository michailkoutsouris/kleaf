// Direct handler test for CRM-lite (Tier 2 #4).
//   DATABASE_URL=... bun scripts/crm-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { crmHandlers, listDueFollowUps } from "../src/routes/crm";
import { buildFollowUpsEmail } from "../src/routes/schedules";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `crm-org-${Date.now()}`;
const session = { userId: "u-crm", organizationId: orgId, role: "owner", user: { id: "u-crm", email: "c@test" } };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  crmHandlers[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectErr = async (label: string, fn: () => Promise<unknown>, re: RegExp) => {
  try { await fn(); check(label, false, "no error"); }
  catch (e: any) { check(label, re.test(e.message), e.message); }
};

// ── create + pipeline ────────────────────────────────────────────────────────
const lead = await call("crm.upsertLead", {
  title: "Fleet service contract", contactName: "Kostas P.", companyName: "TransHellas",
  phone: "6912345678", email: "kostas@transhellas.example", source: "referral",
  valueEstimate: 4500, nextFollowUpAt: "2026-07-10", notes: "5 vans",
  clientMutationId: "l1",
});
check("lead LED- id, stage new", /^LED-/.test(lead.id) && lead.stage === "new" && lead.valueEstimate === 4500);
const replay = await call("crm.upsertLead", { title: "Fleet service contract", clientMutationId: "l1" });
check("idempotent replay", replay.id === lead.id);

const contacted = await call("crm.updateLeadStage", { id: lead.id, stage: "contacted", clientMutationId: "s1" });
check("stage → contacted", contacted.stage === "contacted");
await call("crm.updateLeadStage", { id: lead.id, stage: "offer", clientMutationId: "s2" });
let acts = await call("crm.listActivities", { leadId: lead.id });
check("stage changes auto-logged (2)", acts.filter((a: any) => a.kind === "stage_change").length === 2, String(acts.length));

// manual activities
await call("crm.addActivity", { leadId: lead.id, kind: "call", body: "Discussed pricing", clientMutationId: "a1" });
await call("crm.addActivity", { leadId: lead.id, kind: "meeting", body: "Site visit", clientMutationId: "a2" });
acts = await call("crm.listActivities", { leadId: lead.id });
check("timeline has 4 entries newest-first", acts.length === 4 && acts[0].happenedAt >= acts[3].happenedAt);
await expectErr("stage_change kind not addable manually", () => call("crm.addActivity", { leadId: lead.id, kind: "stage_change", body: "x", clientMutationId: "a-bad" }), /Invalid arguments|note, call/);

// follow-ups digest
const due = await listDueFollowUps(db, orgId, "2026-07-12");
check("open lead with past follow-up is due", due.length === 1 && due[0].id === lead.id);
check("follow-up email subject", buildFollowUpsEmail("2026-07-12", due).subject.includes("1 lead"));

// lost path
const lead2 = await call("crm.upsertLead", { title: "One-off detailing", clientMutationId: "l2" });
const lost = await call("crm.updateLeadStage", { id: lead2.id, stage: "lost", lostReason: "price", clientMutationId: "s3" });
check("lost stamps lostAt + reason", Boolean(lost.lostAt) && lost.lostReason === "price");
check("lost lead not in follow-up digest", (await listDueFollowUps(db, orgId, "2099-01-01")).every((l: any) => l.id !== lead2.id));

// convert
const converted = await call("crm.convertLead", { id: lead.id, clientMutationId: "cv1" });
check("convert wins the lead + creates CUS-", converted.stage === "won" && /^CUS-/.test(converted.customerId ?? ""), converted.customerId);
const custRows = await sql`SELECT full_name, company_name, notes FROM customers WHERE organization_id = ${orgId} AND public_id = ${converted.customerId}`;
check("customer carries lead contact", custRows[0]?.full_name === "Kostas P." && custRows[0]?.company_name === "TransHellas", JSON.stringify(custRows[0]));
const convertAgain = await call("crm.convertLead", { id: lead.id, clientMutationId: "cv2" });
check("re-convert idempotent (same customer)", convertAgain.customerId === converted.customerId);
check("won lead leaves the follow-up digest", (await listDueFollowUps(db, orgId, "2099-01-01")).length === 0);

// delete cascades activities
await call("crm.deleteLead", { id: lead2.id, clientMutationId: "d1" });
check("list has 1 lead after delete", (await call("crm.listLeads", {})).length === 1);
check("stage filter", (await call("crm.listLeads", { stage: "won" })).length === 1);

// ── cleanup ──
await sql`DELETE FROM lead_activities WHERE organization_id = ${orgId}`;
await sql`DELETE FROM leads WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
