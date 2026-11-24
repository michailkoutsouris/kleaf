// Direct test of the activity recording + reversal engine against dev Neon.
//   DATABASE_URL=... bun scripts/activity-reverse-test.ts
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

const seedCustomer = async (publicId: string, fullName: string, phone: string, deleted = false) => {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO "customers" ("id","public_id","organization_id","full_name","phone","is_active","created_at","deleted_at")
     VALUES ($1,$2,$3,$4,$5,true,$6,$7)`,
    [id, publicId, org, fullName, phone, now, deleted ? now : null],
  );
  return id;
};
const customerRow = async (publicId: string) =>
  (await pool.query(`SELECT * FROM "customers" WHERE organization_id=$1 AND public_id=$2`, [org, publicId])).rows[0] as any;
const activityCount = async (entityPublicId: string, action: string) =>
  Number(
    (
      await pool.query(
        `SELECT count(*)::int n FROM "activity_log" WHERE organization_id=$1 AND entity_public_id=$2 AND action=$3`,
        [org, entityPublicId, action],
      )
    ).rows[0].n,
  );

try {
  // ── 1. recording is idempotent on clientMutationId ────────────────────────
  const CUS1 = "CUS-AAAA0001";
  const id1 = await seedCustomer(CUS1, "ACME Corp", "111");
  const snap1 = { id: id1, public_id: CUS1, organization_id: org, full_name: "ACME Corp", phone: "111" };
  for (let i = 0; i < 3; i++) {
    await recordActivity(db, {
      organizationId: org, actor, action: "create", entityType: "customer",
      entityPublicId: CUS1, entityLabel: "ACME Corp", before: null, after: snap1,
      clientMutationId: "cmid-create-1", now,
    });
  }
  check("recording idempotent (3 calls, same cmid → 1 row)", (await activityCount(CUS1, "create")) === 1, `count=${await activityCount(CUS1, "create")}`);

  // ── 2. analyze create with no dependents → reversible ─────────────────────
  const entry1 = (await pool.query(`SELECT id FROM "activity_log" WHERE organization_id=$1 AND entity_public_id=$2 AND action='create'`, [org, CUS1])).rows[0].id as string;
  let a = await analyzeReverse(pool, org, entry1);
  check("create with no deps → canReverse", a.canReverse && a.reversible && a.blockers.length === 0);

  // ── 3. a live sale referencing the customer BLOCKS reverse-of-create ───────
  const saleId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO "customer_sales" ("id","public_id","organization_id","created_at","customer_id","customer_public_id")
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [saleId, "SAL-AAAA0001", org, now, id1, CUS1],
  );
  a = await analyzeReverse(pool, org, entry1);
  check("live sale blocks reverse-of-create", !a.canReverse && a.blockers.some((b) => b.label === "sale" && b.count === 1), JSON.stringify(a.blockers));

  // ── 4. tombstoning the sale clears the block ──────────────────────────────
  await pool.query(`UPDATE "customer_sales" SET deleted_at=$1 WHERE id=$2`, [now, saleId]);
  a = await analyzeReverse(pool, org, entry1);
  check("tombstoned sale no longer blocks", a.canReverse && a.blockers.length === 0);

  // ── 5. apply reverse-of-create → customer soft-deleted + entry reversed ───
  const r1 = await applyReverse(pool, org, entry1, actor, now + 1);
  check("reverse-of-create applied", r1.reversed === true);
  check("customer soft-deleted by reversal", (await customerRow(CUS1)).deleted_at != null);
  const reversedFlag = (await pool.query(`SELECT reversed_at FROM "activity_log" WHERE id=$1`, [entry1])).rows[0].reversed_at;
  check("original entry marked reversed", reversedFlag != null);
  check("a 'reverse' activity row was logged", (await activityCount(CUS1, "reverse")) === 1);

  // ── 6. re-applying is an idempotent no-op ─────────────────────────────────
  const r1b = await applyReverse(pool, org, entry1, actor, now + 2);
  check("re-reverse is no-op (alreadyReversed)", r1b.reversed === false && r1b.alreadyReversed === true);
  check("still exactly one 'reverse' row", (await activityCount(CUS1, "reverse")) === 1);

  // ── 7. reverse an UPDATE restores changed fields only ─────────────────────
  const CUS2 = "CUS-BBBB0002";
  const id2 = await seedCustomer(CUS2, "Beta Inc", "222"); // current phone 222
  const before2 = { id: id2, public_id: CUS2, organization_id: org, full_name: "Beta Inc", phone: "111" };
  const after2 = { id: id2, public_id: CUS2, organization_id: org, full_name: "Beta Inc", phone: "222" };
  await recordActivity(db, {
    organizationId: org, actor, action: "update", entityType: "customer",
    entityPublicId: CUS2, entityLabel: "Beta Inc", before: before2, after: after2,
    clientMutationId: "cmid-update-2", now,
  });
  const entry2 = (await pool.query(`SELECT id FROM "activity_log" WHERE organization_id=$1 AND entity_public_id=$2 AND action='update'`, [org, CUS2])).rows[0].id as string;
  const r2 = await applyReverse(pool, org, entry2, actor, now + 3);
  check("reverse-of-update applied", r2.reversed === true);
  check("update reversal restored phone 222→111", (await customerRow(CUS2)).phone === "111");

  // ── 8. reverse a DELETE un-tombstones the row ─────────────────────────────
  const CUS3 = "CUS-CCCC0003";
  const id3 = await seedCustomer(CUS3, "Gamma Ltd", "333", true); // seeded already deleted
  const before3 = { id: id3, public_id: CUS3, organization_id: org, full_name: "Gamma Ltd", phone: "333", is_active: true };
  await recordActivity(db, {
    organizationId: org, actor, action: "delete", entityType: "customer",
    entityPublicId: CUS3, entityLabel: "Gamma Ltd", before: before3, after: null,
    clientMutationId: "cmid-delete-3", now,
  });
  const entry3 = (await pool.query(`SELECT id FROM "activity_log" WHERE organization_id=$1 AND entity_public_id=$2 AND action='delete'`, [org, CUS3])).rows[0].id as string;
  const r3 = await applyReverse(pool, org, entry3, actor, now + 4);
  check("reverse-of-delete applied", r3.reversed === true);
  check("delete reversal cleared the tombstone", (await customerRow(CUS3)).deleted_at == null);
  check("delete reversal restored is_active", (await customerRow(CUS3)).is_active === true);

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
  for (const t of ["activity_log", "invoices", "customer_sales", "customers"]) {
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
