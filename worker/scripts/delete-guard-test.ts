// Tests the delete-guard engine against dev Neon: catalog/self manual blockers.
// The supplier analysis and cascade run on the business file
// (tests/local/deletes.test.ts). DATABASE_URL=... bun scripts/delete-guard-test.ts
import { neonConfig, Pool } from "@neondatabase/serverless";
import { analyzeDelete } from "../src/lib/deleteGuard";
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
  // catalog MANUAL blocker: a linked sale line
  const PRD = "PRD-DGM00001";
  await ins(
    `INSERT INTO customer_sale_items (id,organization_id,created_at,public_id,customer_sale_id,product_service_id) VALUES ($1,$2,$3,$4,$5,$6)`,
    [uid(), org, now, "SLI-DG000001", "SAL-DG000001", PRD],
  );
  const cat = await analyzeDelete(pool, org, "product_service", PRD);
  check("catalog: linked sale is a MANUAL blocker", cat.manual.some((b) => b.label === "sale line") && cat.canCascade === false && cat.canDelete === false, JSON.stringify(cat.blockers));

  // catalog self-blocker: inventory-managed
  const PRD2 = "PRD-DGM00002";
  await ins(
    `INSERT INTO products_services (id,organization_id,created_at,public_id,template_public_id,custom_name,linked_inventory_item_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [uid(), org, now, PRD2, "TPL-X", "Managed", "ITM-LINKED01"],
  );
  const cat2 = await analyzeDelete(pool, org, "product_service", PRD2);
  check("catalog: inventory-managed self-blocker (manual)", cat2.manual.some((b) => b.label === "inventory-managed item") && cat2.canDelete === false);

  for (const t of ["customer_sale_items", "products_services"]) {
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
