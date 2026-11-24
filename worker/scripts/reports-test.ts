// Direct handler test for the report builder (aggregation engine + saved-report
// CRUD). Seeds raw rows in a throwaway org, then exercises reports.* handlers.
//   DATABASE_URL=... bun scripts/reports-test.ts
import { getDb, getSql } from "../src/db/client";
import { reportHandlers } from "../src/routes/reports";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const orgId = `rep-org-${Date.now()}`;
const session = {
  userId: "u-rep",
  organizationId: orgId,
  role: "owner",
  user: { id: "u-rep", email: "rep@test" },
};
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  (reportHandlers as Record<string, any>)[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const rowFor = (rows: any[], key: string) => rows.find((r) => r.key === key);

// ── seed ─────────────────────────────────────────────────────────────────────
const now = Date.now();
async function seedSupplier(publicId: string, name: string) {
  await sql(
    `INSERT INTO inventory_suppliers (id, organization_id, created_at, public_id, company_name)
     VALUES ($1,$2,$3,$4,$5)`,
    [crypto.randomUUID(), orgId, now, publicId, name],
  );
}
async function seedPO(publicId: string, supplierId: string, orderDate: string, total: number, status: string, deleted = false) {
  await sql(
    `INSERT INTO purchase_orders (id, organization_id, created_at, public_id, supplier_id, order_date, total_amount, status, deleted_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [crypto.randomUUID(), orgId, now, publicId, supplierId, orderDate, total, status, deleted ? now : null],
  );
}

await seedSupplier("SUP-AAAA1111", "Acme Ltd");
await seedSupplier("SUP-BBBB2222", "Beta Co");
await seedPO("POR-A0000001", "SUP-AAAA1111", "2026-05-10", 100, "received");
await seedPO("POR-A0000002", "SUP-AAAA1111", "2026-06-15", 200, "received");
await seedPO("POR-B0000003", "SUP-BBBB2222", "2026-06-20", 50, "draft");
await seedPO("POR-D0000004", "SUP-AAAA1111", "2026-06-25", 999, "received", true); // soft-deleted → excluded

// ── aggregation: group by supplier (FK label resolution) ─────────────────────
const bySupplier = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "supplier",
});
check("group by supplier: 2 groups", bySupplier.rows.length === 2, JSON.stringify(bySupplier.rows));
check("supplier A total = 300 (deleted row excluded)", rowFor(bySupplier.rows, "SUP-AAAA1111")?.value === 300);
check("supplier B total = 50", rowFor(bySupplier.rows, "SUP-BBBB2222")?.value === 50);
check("FK label resolved to company name", rowFor(bySupplier.rows, "SUP-AAAA1111")?.label === "Acme Ltd");
check("sorted value desc (A before B)", bySupplier.rows[0].key === "SUP-AAAA1111");
check("meta.total = 350", bySupplier.meta.total === 350, String(bySupplier.meta.total));
check("meta.metricMoney true", bySupplier.meta.metricMoney === true);

// ── group by month (time bucket) ─────────────────────────────────────────────
const byMonth = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "month",
});
check("group by month: 2 buckets", byMonth.rows.length === 2, JSON.stringify(byMonth.rows));
check("2026-05 = 100", rowFor(byMonth.rows, "2026-05")?.value === 100);
check("2026-06 = 250", rowFor(byMonth.rows, "2026-06")?.value === 250);
check("time sorted label asc", byMonth.rows[0].key === "2026-05");

// ── group by status ──────────────────────────────────────────────────────────
const byStatus = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "status",
});
check("status received = 300", rowFor(byStatus.rows, "received")?.value === 300);
check("status draft = 50", rowFor(byStatus.rows, "draft")?.value === 50);

// ── count metric ─────────────────────────────────────────────────────────────
const counts = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "__count", agg: "count" },
  groupBy: "supplier",
});
check("count: supplier A = 2", rowFor(counts.rows, "SUP-AAAA1111")?.value === 2);
check("count: supplier B = 1", rowFor(counts.rows, "SUP-BBBB2222")?.value === 1);
check("count meta.metricMoney false", counts.meta.metricMoney === false);

// ── filter (specific supplier) — the canonical example ───────────────────────
const filtered = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "month",
  filters: [{ field: "supplier", value: "SUP-AAAA1111" }],
});
check("filter supplier A: only A's months", filtered.rows.length === 2 && filtered.meta.total === 300);

// ── date range (specific month) ──────────────────────────────────────────────
const ranged = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "supplier",
  dateRange: { from: "2026-06-01", to: "2026-06-30" },
});
check("date range June: A=200, B=50", rowFor(ranged.rows, "SUP-AAAA1111")?.value === 200 && rowFor(ranged.rows, "SUP-BBBB2222")?.value === 50);

// "order values for a specific supplier for a specific month" (the user's example)
const example = await call("reports.getReportData", {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "supplier",
  filters: [{ field: "supplier", value: "SUP-AAAA1111" }],
  dateRange: { from: "2026-06-01", to: "2026-06-30" },
});
check("example (supplier A, June) = 200", example.meta.total === 200, JSON.stringify(example.rows));

// ── whitelist enforcement (injection surface) ────────────────────────────────
const rejects = async (label: string, args: Record<string, unknown>) => {
  try {
    await call("reports.getReportData", args);
    check(label, false, "did not throw");
  } catch {
    check(label, true);
  }
};
await rejects("reject unknown source", { source: "users; DROP TABLE customers", metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier" });
await rejects("reject unknown metric", { source: "purchase_orders", metric: { field: "secret_column", agg: "sum" }, groupBy: "supplier" });
await rejects("reject unknown dimension", { source: "purchase_orders", metric: { field: "total_amount", agg: "sum" }, groupBy: "'; DROP" });
// unit_cost only permits avg/min/max — SUM must be rejected by the metric whitelist.
await rejects("reject disallowed agg (sum on avg-only metric)", { source: "stock_movements", metric: { field: "unit_cost", agg: "sum" }, groupBy: "movement_type" });

// ── catalog + filter options ─────────────────────────────────────────────────
const schema = await call("reports.getReportSchema", {});
const poSource = schema.sources.find((s: any) => s.key === "purchase_orders");
check("schema exposes purchase_orders", !!poSource);
check("schema has total_amount metric + count", poSource.metrics.some((m: any) => m.field === "total_amount") && poSource.metrics.some((m: any) => m.field === "__count"));
check("schema has supplier dim + month time dim", poSource.dimensions.some((d: any) => d.field === "supplier") && poSource.dimensions.some((d: any) => d.field === "month" && d.kind === "time"));
check("schema chartTypes present", Array.isArray(schema.chartTypes) && schema.chartTypes.includes("bar"));
check("schema leaks no SQL exprs", !JSON.stringify(schema).includes("total_amount)::numeric") && !JSON.stringify(schema).includes("substr("));

const statusOpts = await call("reports.getFilterOptions", { source: "purchase_orders", field: "status" });
check("filter options status = [draft, received]", statusOpts.options.map((o: any) => o.value).sort().join(",") === "draft,received");
const supOpts = await call("reports.getFilterOptions", { source: "purchase_orders", field: "supplier" });
check("filter options supplier resolved to names", supOpts.options.some((o: any) => o.label === "Acme Ltd"));

// ── saved-report CRUD ────────────────────────────────────────────────────────
const cfg = { source: "purchase_orders", metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier", chartType: "bar" };
const saved = await call("reports.saveReport", { name: "Spend by supplier", config: cfg, clientMutationId: "rpt-c1" });
check("saveReport returns RPT- id", /^RPT-/.test(saved.publicId));
check("saveReport stores config", saved.config?.source === "purchase_orders");

const savedDup = await call("reports.saveReport", { name: "changed", config: cfg, clientMutationId: "rpt-c1" });
check("saveReport idempotent (same cmid → same row, old name)", savedDup.publicId === saved.publicId && savedDup.name === "Spend by supplier");

const list1 = await call("reports.listReports", {});
check("listReports includes saved", list1.some((r: any) => r.publicId === saved.publicId));

const updated = await call("reports.saveReport", { id: saved.publicId, name: "Renamed", config: cfg, clientMutationId: "rpt-c2" });
check("saveReport update by id renames", updated.publicId === saved.publicId && updated.name === "Renamed");

const got = await call("reports.getReport", { id: saved.publicId });
check("getReport returns it", got?.name === "Renamed");

const del = await call("reports.deleteReport", { id: saved.publicId, clientMutationId: "rpt-d1" });
check("deleteReport ok", del.success === true);
const list2 = await call("reports.listReports", {});
check("listReports excludes deleted", !list2.some((r: any) => r.publicId === saved.publicId));
check("saveReport rejects unknown source", await call("reports.saveReport", { name: "bad", config: { source: "nope" }, clientMutationId: "rpt-bad" }).then(() => false).catch(() => true));

// ── cleanup ──────────────────────────────────────────────────────────────────
await sql(`DELETE FROM purchase_orders WHERE organization_id = $1`, [orgId]);
await sql(`DELETE FROM inventory_suppliers WHERE organization_id = $1`, [orgId]);
await sql(`DELETE FROM saved_reports WHERE organization_id = $1`, [orgId]);
await sql(`DELETE FROM mutation_receipts WHERE organization_id = $1`, [orgId]);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
