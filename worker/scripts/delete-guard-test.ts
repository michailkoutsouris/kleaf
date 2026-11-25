// Tests the delete-guard engine against dev Neon: supplier analyze + operational
// cascade. The catalog cases run on the business file (tests/local/catalog.test.ts).
// DATABASE_URL=... bun scripts/delete-guard-test.ts
import { neonConfig, Pool } from "@neondatabase/serverless";
import { analyzeDelete, cascadeDeleteDependents } from "../src/lib/deleteGuard";
// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const now = Date.now();
const org = `dg-${now}`;
const uid = () => crypto.randomUUID();

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed++;
};
const ins = (sql: string, params: unknown[]) => pool.query(sql, params);

try {
  const SUP = "SUP-DGTEST01";
  // dependents of the supplier
  await ins(
    `INSERT INTO inventory_items (id,organization_id,created_at,public_id,sku,item_name,primary_supplier_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [uid(), org, now, "ITM-DG000001", "SKU1", "Widget", SUP],
  );
  await ins(
    `INSERT INTO product_service_suppliers (id,organization_id,created_at,public_id,product_service_id,supplier_id) VALUES ($1,$2,$3,$4,$5,$6)`,
    [uid(), org, now, "PSS-DG000001", "PRD-DG000001", SUP],
  );
  await ins(
    `INSERT INTO purchase_orders (id,organization_id,created_at,public_id,supplier_id,status) VALUES ($1,$2,$3,$4,$5,$6)`,
    [uid(), org, now, "POR-DG000001", SUP, "draft"],
  );

  let a = await analyzeDelete(pool, org, "inventory_supplier", SUP);
  check("supplier: 3 cascadeable blockers, 0 manual", a.cascadeable.length === 3 && a.manual.length === 0, JSON.stringify(a.blockers));
  check("supplier: canCascade true, canDelete false", a.canCascade === true && a.canDelete === false);
  check("supplier: labels present", ["inventory item", "catalog product link", "open purchase order"].every((l) => a.blockers.some((b) => b.label === l)));

  const client = await pool.connect();
  await client.query("BEGIN");
  await cascadeDeleteDependents(client, org, "inventory_supplier", SUP, { userId: "u1" }, now + 1);
  await client.query("COMMIT");
  client.release();

  const item = (await pool.query(`SELECT primary_supplier_id FROM inventory_items WHERE organization_id=$1 AND public_id='ITM-DG000001'`, [org])).rows[0];
  const link = (await pool.query(`SELECT deleted_at FROM product_service_suppliers WHERE organization_id=$1 AND public_id='PSS-DG000001'`, [org])).rows[0];
  const po = (await pool.query(`SELECT deleted_at FROM purchase_orders WHERE organization_id=$1 AND public_id='POR-DG000001'`, [org])).rows[0];
  check("cascade: item unlinked (primary_supplier_id null)", item?.primary_supplier_id == null);
  check("cascade: product link soft-deleted", link?.deleted_at != null);
  check("cascade: open PO soft-deleted", po?.deleted_at != null);

  a = await analyzeDelete(pool, org, "inventory_supplier", SUP);
  check("supplier: after cascade, canDelete true", a.canDelete === true && a.blockers.length === 0);

  for (const t of ["inventory_items", "product_service_suppliers", "purchase_orders"]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]);
  }
  check("cleanup", true);
} catch (e) {
  console.error("ERROR", e);
  failed++;
} finally {
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
