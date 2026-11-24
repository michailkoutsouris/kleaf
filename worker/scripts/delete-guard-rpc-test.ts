// End-to-end: entities.deleteAnalyze + guarded delete handlers (cascade + manual
// rejection) via the REAL handlers. DATABASE_URL=... bun scripts/delete-guard-rpc-test.ts
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { inventoryHandlers } from "../src/routes/inventory";
import { catalogHandlers } from "../src/routes/catalog";
import { deletesHandlers } from "../src/routes/deletes";
// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });
const org = `dgrpc-${Date.now()}`;
const session = { organizationId: org, userId: "u1", user: { id: "u1", email: "o@t.gr", name: "O" }, role: "owner" };
const ctx = (args: any) => ({ db, pool, env: { DATABASE_URL: process.env.DATABASE_URL } as any, session, args } as any);
const inv = (n: string, args: any) => (inventoryHandlers as any)[n](ctx(args));
const cat = (n: string, args: any) => (catalogHandlers as any)[n](ctx(args));
const analyze = (args: any) => (deletesHandlers as any)["entities.deleteAnalyze"](ctx(args));
const uid = () => crypto.randomUUID();

let failed = 0;
const check = (l: string, c: boolean, extra = "") => { console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`); if (!c) failed++; };
const status = async (p: Promise<unknown>, s: number) => { try { await p; return false; } catch (e: any) { return e?.status === s; } };

try {
  // supplier with operational dependents
  const sup = await inv("inventory.upsertInventorySupplier", { name: "DG Sup", clientMutationId: "c0" });
  const SUP = sup.id ?? sup.public_id;
  await pool.query(`INSERT INTO inventory_items (id,organization_id,created_at,public_id,sku,item_name,primary_supplier_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [uid(), org, Date.now(), "ITM-DGR00001", "S1", "W", SUP]);
  await pool.query(`INSERT INTO product_service_suppliers (id,organization_id,created_at,public_id,product_service_id,supplier_id) VALUES ($1,$2,$3,$4,$5,$6)`, [uid(), org, Date.now(), "PSS-DGR00001", "PRD-DGR00001", SUP]);
  await pool.query(`INSERT INTO purchase_orders (id,organization_id,created_at,public_id,supplier_id,status) VALUES ($1,$2,$3,$4,$5,$6)`, [uid(), org, Date.now(), "POR-DGR00001", SUP, "draft"]);

  const a = await analyze({ entityType: "inventory_supplier", id: SUP });
  check("analyze: 3 cascadeable, canCascade, !canDelete", a.cascadeable.length === 3 && a.canCascade && !a.canDelete, JSON.stringify(a.blockers.map((b: any) => b.label)));

  check("delete WITHOUT cascade → 409", await status(inv("inventory.deleteInventorySupplier", { id: SUP, clientMutationId: "c1" }), 409));

  const r = await inv("inventory.deleteInventorySupplier", { id: SUP, cascade: true, clientMutationId: "c2" });
  check("delete WITH cascade → success", r?.success === true);
  const supRow = (await pool.query(`SELECT deleted_at FROM inventory_suppliers WHERE organization_id=$1 AND public_id=$2`, [org, SUP])).rows[0];
  check("supplier soft-deleted", supRow?.deleted_at != null);
  const itm = (await pool.query(`SELECT primary_supplier_id FROM inventory_items WHERE organization_id=$1 AND public_id='ITM-DGR00001'`, [org])).rows[0];
  const po = (await pool.query(`SELECT deleted_at FROM purchase_orders WHERE organization_id=$1 AND public_id='POR-DGR00001'`, [org])).rows[0];
  check("cascade: item unlinked + PO deleted", itm?.primary_supplier_id == null && po?.deleted_at != null);

  // catalog with a linked sale → MANUAL → cascade must be rejected
  const PRD = "PRD-DGR00002";
  await pool.query(`INSERT INTO products_services (id,organization_id,created_at,public_id,template_public_id,custom_name) VALUES ($1,$2,$3,$4,$5,$6)`, [uid(), org, Date.now(), PRD, "TPL-DGR", "DG Prod"]);
  await pool.query(`INSERT INTO customer_sale_items (id,organization_id,created_at,public_id,customer_sale_id,product_service_id) VALUES ($1,$2,$3,$4,$5,$6)`, [uid(), org, Date.now(), "SLI-DGR00001", "SAL-DGR00001", PRD]);
  const ca = await analyze({ entityType: "product_service", id: PRD });
  check("catalog analyze: manual (linked sale), !canCascade", ca.manual.some((b: any) => b.label === "sale line") && !ca.canCascade);
  check("catalog delete cascade=true → 409 (resolve first)", await status(cat("catalog.deleteCatalogItem", { id: PRD, cascade: true, clientMutationId: "p1" }), 409));

  for (const t of ["inventory_items", "product_service_suppliers", "purchase_orders", "customer_sale_items", "inventory_suppliers", "products_services", "mutation_receipts", "activity_log", "inventory_supplier_contacts"]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]).catch(() => {});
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
