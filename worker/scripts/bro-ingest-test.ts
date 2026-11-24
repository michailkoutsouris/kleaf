// Bulk-ingestion pipeline against dev Neon WITHOUT the LLM: seeds fake
// extractions into a job, then exercises buildPlan (supplier dedupe across docs
// + against DB, bill duplicate flag, item create-vs-restock) and applyIngestJob
// (dependency order, decisions, idempotent re-apply, declined-supplier bills).
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { eq } from "drizzle-orm";
import * as schema from "../src/db/schema";
import { rpcHandlers } from "../src/routes/registry";
import { buildPlan, applyIngestJob, type JobFile, type IngestPlan } from "../src/bro/ingest";
import { agentJobs } from "../src/db/schema";

// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });

const org = `broingest-${Date.now()}`;
// Mandatory-location rule: seed the test org's default location before any
// entity-creating tool/handler runs.
{
  const { getSql } = await import("../src/db/client");
  const seedSql = getSql({ DATABASE_URL: process.env.DATABASE_URL } as never);
  await seedSql`
    INSERT INTO locations (id, organization_id, public_id, created_at, name, type, is_default, is_active)
    VALUES (${crypto.randomUUID()}, ${org}, 'LOC-TESTSEED', ${Date.now()}, 'Test HQ', 'warehouse', true, true)
  `;
}
const session = {
  organizationId: org,
  userId: "u-ing",
  user: { id: "u-ing", email: "op@t.gr", name: "Mike" },
  role: "owner",
};
const ctx = (args: Record<string, any>) => ({ db, pool, env: {} as any, session, args } as any);

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};

const file = (name: string, extraction: any): JobFile => ({
  key: `bro/${org}/${name}`,
  name,
  mime: "application/pdf",
  size: 100,
  status: "extracted",
  extraction,
});

try {
  // ── seed: one existing supplier + one existing item ───────────────────────
  const sup: any = await (rpcHandlers as any)["inventory.upsertInventorySupplier"](
    ctx({ name: "Existing Supplies SA", taxId: "111222333", clientMutationId: "ing-sup-0" }),
  );
  const existingSupId = sup.id;
  const item: any = await (rpcHandlers as any)["inventory.upsertInventoryItem"](
    ctx({ sku: "EXIST-1", name: "Existing Bolt", currentStock: 50, trackStock: true, clientMutationId: "ing-item-0" }),
  );
  const existingItemId = item.id;

  // ── fake extractions: 4 docs, 2 distinct new suppliers + 1 existing ──────
  const files: JobFile[] = [
    file("a1.pdf", {
      supplier: { name: "Alpha Parts", taxId: "900000001" },
      document: { date: "2026-07-01", total: 100, paymentStatus: "unpaid" },
      items: [{ description: "Widget W1", sku: "W-1", quantity: 2, unitPrice: 10 }],
    }),
    file("a2.pdf", {
      // same supplier as a1 by taxId, name spelled differently
      supplier: { name: "ALPHA PARTS LTD", taxId: "900-000-001" },
      document: { date: "2026-07-02", total: 200, paymentStatus: "paid" },
      items: [{ description: "Widget W1", sku: "W-1", quantity: 3, unitPrice: 11 }],
    }),
    file("b1.pdf", {
      // matches the EXISTING supplier by taxId
      supplier: { name: "Existing Supplies", taxId: "111222333" },
      document: { date: "2026-07-03", total: 300 },
      items: [{ description: "Existing Bolt", quantity: 5, unitPrice: 1 }],
    }),
    file("c1.pdf", {
      // new supplier without taxId → deduped by name
      supplier: { name: "Gamma Trade" },
      document: { date: "2026-07-04", total: 50 },
      items: [],
    }),
  ];

  // ── plan ──────────────────────────────────────────────────────────────────
  const plan: IngestPlan = await buildPlan(db as any, org, files);
  check("3 unique suppliers", plan.suppliers.length === 3, JSON.stringify(plan.suppliers.map((s) => s.name)));
  const alpha = plan.suppliers.find((s) => s.name.toLowerCase().startsWith("alpha"))!;
  check("alpha deduped across spellings (create)", alpha.action === "create");
  const exist = plan.suppliers.find((s) => s.taxId === "111222333")!;
  check("existing supplier matched by taxId (reuse)", exist.action === "reuse" && exist.existingId === existingSupId);
  check("4 bills", plan.bills.length === 4);
  check("no duplicate flags on fresh org", plan.bills.every((b) => !b.duplicate));
  check("2 item rows (W-1 aggregated, bolt matched)", plan.items.length === 2, JSON.stringify(plan.items.map((i) => `${i.name}:${i.action}:${i.quantity}`)));
  const w1 = plan.items.find((i) => i.sku === "W-1")!;
  check("W-1 aggregated qty 5, action create", w1.action === "create" && w1.quantity === 5);
  const bolt = plan.items.find((i) => i.name === "Existing Bolt")!;
  check("bolt → restock existing", bolt.action === "restock" && bolt.existingId === existingItemId);

  // ── job row + apply (decline Gamma; decline its bill implicitly) ─────────
  const jobId = crypto.randomUUID();
  await db.insert(agentJobs).values({
    id: jobId, organizationId: org, userId: "u-ing", conversationId: null,
    status: "ready", instruction: null, files, plan, createdAt: Date.now(), updatedAt: Date.now(),
  });
  const gamma = plan.suppliers.find((s) => s.name === "Gamma Trade")!;
  const gammaBill = plan.bills.find((b) => b.supplierRef === gamma.ref)!;
  const res = await applyIngestJob({ db: db as any, env: {} as any, pool, session }, jobId, {
    suppliers: { [gamma.ref]: false },
  });
  check("apply ok", res.ok === true, res.error);
  const outcome: any = res.job?.result;
  check("alpha created", outcome.suppliers.find((s: any) => s.name.toLowerCase().startsWith("alpha"))?.ok === true);
  check("existing supplier skipped-but-resolved", outcome.suppliers.find((s: any) => s.ref === exist.ref)?.skipped === true);
  check("gamma skipped", outcome.suppliers.find((s: any) => s.ref === gamma.ref)?.skipped === true);
  check("gamma's bill failed dependency", outcome.bills.find((b: any) => b.idx === gammaBill.idx)?.error === "Supplier was not created.");
  check("3 bills created", outcome.bills.filter((b: any) => b.ok).length === 3);
  const stock = await pool.query(`SELECT current_stock FROM inventory_items WHERE organization_id=$1 AND public_id=$2`, [org, existingItemId]);
  check("bolt restocked 50→55", Number(stock.rows[0].current_stock) === 55, stock.rows[0].current_stock);
  const w1row = await pool.query(`SELECT current_stock FROM inventory_items WHERE organization_id=$1 AND sku='W-1'`, [org]);
  check("W-1 created with stock 5", Number(w1row.rows[0]?.current_stock) === 5);

  // ── idempotent re-apply: same cmids → no duplicates, no double stock ─────
  await db.update(agentJobs).set({ status: "ready" }).where(eq(agentJobs.id, jobId));
  const res2 = await applyIngestJob({ db: db as any, env: {} as any, pool, session }, jobId, {
    suppliers: { [gamma.ref]: false },
  });
  check("re-apply ok", res2.ok === true);
  const supCount = await pool.query(`SELECT count(*)::int n FROM inventory_suppliers WHERE organization_id=$1 AND deleted_at IS NULL`, [org]);
  check("no duplicate suppliers after re-apply", Number(supCount.rows[0].n) === 2, supCount.rows[0].n); // existing + alpha (gamma declined)
  const poCount = await pool.query(`SELECT count(*)::int n FROM purchase_orders WHERE organization_id=$1 AND deleted_at IS NULL`, [org]);
  check("no duplicate bills after re-apply", Number(poCount.rows[0].n) === 3, poCount.rows[0].n);
  const stock2 = await pool.query(`SELECT current_stock FROM inventory_items WHERE organization_id=$1 AND public_id=$2`, [org, existingItemId]);
  check("no double restock (still 55)", Number(stock2.rows[0].current_stock) === 55, stock2.rows[0].current_stock);

  // ── duplicate-bill detection on a rebuilt plan ────────────────────────────
  const plan2 = await buildPlan(db as any, org, files.slice(2, 3)); // b1.pdf again
  check("re-imported bill flagged duplicate", plan2.bills[0]?.duplicate === true);
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  for (const t of [
    "agent_jobs", "activity_log", "inventory_stock_movements", "purchase_orders",
    "inventory_items", "inventory_suppliers", "mutation_receipts",
  ]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]).catch(() => undefined);
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
