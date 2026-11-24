// Direct test of org data export + additive cross-org import (merge) against
// Neon. Run:  DATABASE_URL=... bun scripts/data-management-test.ts
import { neonConfig, Pool } from "@neondatabase/serverless";
import {
  exportOrganizationData,
  clearOrganizationData,
  analyzeImport,
  applyImport,
} from "../src/lib/orgContext";

// @ts-expect-error Bun provides a global WebSocket.
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const now = Date.now();
const orgA = `dm-A-${now}`;
const orgB = `dm-B-${now}`;

// Real UUID ids so the UUID-masking in the identity check applies.
const cuId = crypto.randomUUID();
const saId = crypto.randomUUID();
const itId = crypto.randomUUID();
const CUS = `CUS-${String(now).slice(-8)}`;
const SAL = `SAL-${String(now).slice(-8)}`;
const CSI = `CSI-${String(now).slice(-8)}`;

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const one = async (sql: string, params: unknown[]) =>
  (await pool.query(sql, params)).rows[0] as Record<string, unknown> | undefined;
const custB = () =>
  pool
    .query(`SELECT * FROM "customers" WHERE "organization_id"=$1`, [orgB])
    .then((r) => r.rows as Array<Record<string, unknown>>);

try {
  // ── seed orgA: customer ← sale ← sale_item, with internal-id + publicId refs ──
  await pool.query(
    `INSERT INTO "customers" ("id","public_id","organization_id","full_name","created_at") VALUES ($1,$2,$3,$4,$5)`,
    [cuId, CUS, orgA, "Alpha", now],
  );
  await pool.query(
    `INSERT INTO "customer_sales" ("id","public_id","organization_id","customer_id","customer_public_id","created_at") VALUES ($1,$2,$3,$4,$5,$6)`,
    [saId, SAL, orgA, cuId, CUS, now],
  );
  await pool.query(
    `INSERT INTO "customer_sale_items" ("id","public_id","organization_id","customer_sale_id","name","created_at") VALUES ($1,$2,$3,$4,$5,$6)`,
    [itId, CSI, orgA, saId, "Line A", now],
  );

  const snap = await exportOrganizationData(pool, orgA);

  // ── T1: cross-org additive import into fresh orgB ─────────────────────────
  const a1 = await analyzeImport(pool, orgB, snap);
  check("analyze fresh org: adds≥3", a1.adds >= 3, `adds=${a1.adds}`);
  check("analyze fresh org: 0 conflicts", a1.conflicts.length === 0);
  const r1 = await applyImport(pool, orgB, snap, {});
  check("apply added 3", r1.added === 3, JSON.stringify(r1));

  const bCust = await one(`SELECT * FROM "customers" WHERE "organization_id"=$1 AND "public_id"=$2`, [orgB, CUS]);
  const bSale = await one(`SELECT * FROM "customer_sales" WHERE "organization_id"=$1 AND "public_id"=$2`, [orgB, SAL]);
  const bItem = await one(`SELECT * FROM "customer_sale_items" WHERE "organization_id"=$1 AND "public_id"=$2`, [orgB, CSI]);
  check("publicId preserved (customer)", bCust?.public_id === CUS);
  check("internal id regenerated", bCust?.id !== cuId && typeof bCust?.id === "string");
  check("publicId ref preserved (sale→customer_public_id)", bSale?.customer_public_id === CUS);
  check("internal ref remapped (sale.customer_id → new customer id)", bSale?.customer_id === bCust?.id);
  check("internal ref remapped (item.customer_sale_id → new sale id)", bItem?.customer_sale_id === bSale?.id);
  check("new ids actually differ from source", bSale?.id !== saId && bItem?.id !== itId);

  // ── T2: re-import same snapshot into orgB → all identical (auto-skip) ──────
  const a2 = await analyzeImport(pool, orgB, snap);
  check("re-import: 0 adds", a2.adds === 0, `adds=${a2.adds}`);
  check("re-import: 3 identical", a2.identical === 3, `identical=${a2.identical}`);
  check("re-import: 0 conflicts (uuid refs masked)", a2.conflicts.length === 0, `conflicts=${a2.conflicts.length}`);

  // ── T3: conflict → keep existing ──────────────────────────────────────────
  await pool.query(`UPDATE "customers" SET "full_name"=$1 WHERE "organization_id"=$2 AND "public_id"=$3`, ["Beta", orgB, CUS]);
  const a3 = await analyzeImport(pool, orgB, snap);
  check("modified row → 1 conflict", a3.conflicts.filter((c) => c.table === "customers").length === 1);
  const r3 = await applyImport(pool, orgB, snap, { customers: { [CUS]: "existing" } });
  check("keep-existing: skipped", r3.skipped >= 1, JSON.stringify(r3));
  check("keep-existing: name stays Beta", (await custB()).find((c) => c.public_id === CUS)?.full_name === "Beta");
  check("keep-existing: still 1 customer", (await custB()).length === 1);

  // ── T4: conflict → use imported (replace) ─────────────────────────────────
  const r4 = await applyImport(pool, orgB, snap, { customers: { [CUS]: "imported" } });
  check("use-imported: replaced", r4.replaced >= 1, JSON.stringify(r4));
  check("use-imported: name now Alpha", (await custB()).find((c) => c.public_id === CUS)?.full_name === "Alpha");
  check("use-imported: still 1 customer", (await custB()).length === 1);

  // ── T5: conflict → keep both (import as copy with new publicId) ───────────
  await pool.query(`UPDATE "customers" SET "full_name"=$1 WHERE "organization_id"=$2 AND "public_id"=$3`, ["Gamma", orgB, CUS]);
  const r5 = await applyImport(pool, orgB, snap, { customers: { [CUS]: "both" } });
  check("keep-both: copied", r5.copied >= 1, JSON.stringify(r5));
  const after5 = await custB();
  check("keep-both: now 2 customers", after5.length === 2, `count=${after5.length}`);
  check("keep-both: original kept (Gamma/CUS-T1)", after5.some((c) => c.public_id === CUS && c.full_name === "Gamma"));
  const copy = after5.find((c) => c.public_id !== CUS);
  check("keep-both: copy has Alpha + new CUS- publicId", copy?.full_name === "Alpha" && /^CUS-[A-Z0-9]{8}$/.test(String(copy?.public_id)));

  // ── cleanup ──────────────────────────────────────────────────────────────
  await clearOrganizationData(pool, orgA);
  await clearOrganizationData(pool, orgB);
  check("cleanup empty", (await custB()).length === 0);
} catch (error) {
  console.error("ERROR", error);
  failed++;
} finally {
  await pool.end();
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
