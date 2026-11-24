// Direct test of the reversal engine's invoice strategy against dev Neon.
//   DATABASE_URL=... bun scripts/activity-reverse-test.ts
// Its customer steps (recording, blockers, undoing a create, edit and delete)
// moved to tests/local/history-undo.test.ts; this step follows with "Invoices
// and credit notes on SQLite".
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { recordActivity } from "../src/lib/activity";
import { analyzeReverse, applyReverse } from "../src/lib/activityReverse";
// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });
const now = Date.now();
const org = `act-${now}`;
const actor = { userId: "user-1", name: "Tester" };

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed++;
};

try {
  // ── 9. invoice reversal = CANCELLATION (numbered series never breaks) ─────
  await pool.query(
    `INSERT INTO "invoices" ("id","organization_id","public_id","source_type","source_public_id",
       "document_kind","template","language","issue_date","currency","issuer_snapshot",
       "customer_snapshot","line_items","totals","labels","created_at","series","sequence_number","document_number")
     VALUES ($1,$2,'INV-AAAA0001','customer_sale','SAL-X','retail_receipt','vercel_light','el','2026-07-04','EUR',
       '{}'::jsonb,'{}'::jsonb,'[]'::jsonb,'{}'::jsonb,'{}'::jsonb,$3,'A',990001,'A-990001')`,
    [crypto.randomUUID(), org, now],
  );
  await recordActivity(db, {
    organizationId: org, actor, action: "create", entityType: "invoice",
    entityPublicId: "INV-AAAA0001", entityLabel: "INV-1", before: null,
    after: { public_id: "INV-AAAA0001" }, clientMutationId: "cmid-inv-1", now,
  });
  const entryInv = (await pool.query(`SELECT id FROM "activity_log" WHERE organization_id=$1 AND entity_public_id='INV-AAAA0001'`, [org])).rows[0].id as string;
  const aInv = await analyzeReverse(pool, org, entryInv);
  check("invoice reversible (analyze)", aInv.reversible === true && aInv.canReverse === true);
  const rInv = await applyReverse(pool, org, entryInv, actor, now + 5);
  check("invoice reversal applied", rInv.reversed === true);
  const invRow = (await pool.query(`SELECT cancelled_at, deleted_at FROM "invoices" WHERE organization_id=$1 AND public_id='INV-AAAA0001'`, [org])).rows[0];
  check("invoice CANCELLED, not deleted", invRow.cancelled_at != null && invRow.deleted_at == null);

  // ── cleanup ───────────────────────────────────────────────────────────────
  for (const t of ["activity_log", "invoices"]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]);
  }
  check("cleanup", true);
} catch (error) {
  console.error("ERROR", error);
  failed++;
} finally {
  await pool.end();
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
