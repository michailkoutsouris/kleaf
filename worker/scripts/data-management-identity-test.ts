// Tests duplicate detection by MANDATORY (NOT NULL) business fields — i.e. a
// record with the same required field (name) but a different publicId / changed
// optional fields is flagged as a duplicate, not silently added. Run:
//   DATABASE_URL=... bun scripts/data-management-identity-test.ts
import { neonConfig, Pool } from "@neondatabase/serverless";
import { analyzeImport, applyImport, exportOrganizationData } from "../src/lib/orgContext";
// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const now = Date.now();
const org = `dm-id-${now}`;
const CUS = `CUS-${String(now).slice(-8)}`;

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed++;
};
const customers = () =>
  pool
    .query(`SELECT * FROM "customers" WHERE "organization_id"=$1`, [org])
    .then((r) => r.rows as Array<Record<string, unknown>>);
const seed = () =>
  pool.query(
    `INSERT INTO "customers" ("id","public_id","organization_id","full_name","phone","created_at") VALUES ($1,$2,$3,$4,$5,$6)`,
    [crypto.randomUUID(), CUS, org, "ACME Corp", "111", now],
  );

try {
  await seed();
  // full row from a real export (so signatures compare like real backups)
  const snap = await exportOrganizationData(pool, org);
  const fullRow = snap.customers[0] as Record<string, unknown>;

  // ── user's case: SAME name, DIFFERENT publicId + DIFFERENT contact ────────
  const diff = { customers: [{ ...fullRow, id: crypto.randomUUID(), public_id: "CUS-DIFF0002", phone: "222" }] };
  const a1 = await analyzeImport(pool, org, diff);
  check("same name + diff id + diff contact → 1 conflict, 0 adds", a1.conflicts.length === 1 && a1.adds === 0, JSON.stringify({ c: a1.conflicts.length, a: a1.adds }));
  check("conflict labelled by name", a1.conflicts[0]?.label === "ACME Corp");

  // ── same name + same content, DIFFERENT publicId → identical (skip) ───────
  const same = { customers: [{ ...fullRow, id: crypto.randomUUID(), public_id: "CUS-SAME0003" }] };
  const a2 = await analyzeImport(pool, org, same);
  check("same name + same content, diff id → identical (no conflict)", a2.identical === 1 && a2.conflicts.length === 0, JSON.stringify({ i: a2.identical, c: a2.conflicts.length }));

  // ── different name → add ──────────────────────────────────────────────────
  const other = { customers: [{ ...fullRow, id: crypto.randomUUID(), public_id: "CUS-OTHR0004", full_name: "BETA Inc" }] };
  const a3 = await analyzeImport(pool, org, other);
  check("different name → 1 add, 0 conflicts", a3.adds === 1 && a3.conflicts.length === 0);

  // ── apply "use imported" on the conflict → replace ────────────────────────
  // The replacement KEEPS the matched existing row's publicId (CUS-IDEN0001):
  // other org rows reference that id, so adopting the backup's different
  // publicId would leave them dangling.
  await applyImport(pool, org, diff, { customers: { "CUS-DIFF0002": "imported" } });
  let c = await customers();
  check("imported: still 1 customer", c.length === 1, `count=${c.length}`);
  check(
    "imported: replaced in place (phone 222, existing publicId kept)",
    c[0]?.phone === "222" && c[0]?.public_id === String(fullRow.public_id),
    JSON.stringify({ phone: c[0]?.phone, pub: c[0]?.public_id }),
  );

  // reset, then "keep both"
  await pool.query(`DELETE FROM "customers" WHERE "organization_id"=$1`, [org]);
  await seed();
  await applyImport(pool, org, diff, { customers: { "CUS-DIFF0002": "both" } });
  c = await customers();
  check("both: 2 ACME customers", c.length === 2, `count=${c.length}`);
  check("both: original (111) + copy (222) kept", c.some((x) => x.phone === "111") && c.some((x) => x.phone === "222"));

  await pool.query(`DELETE FROM "customers" WHERE "organization_id"=$1`, [org]);
  check("cleanup", (await customers()).length === 0);
} catch (error) {
  console.error("ERROR", error);
  failed++;
} finally {
  await pool.end();
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
