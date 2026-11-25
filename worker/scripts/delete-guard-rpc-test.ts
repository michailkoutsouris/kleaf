// End-to-end: entities.deleteAnalyze + guarded delete handlers (manual
// rejection) via the REAL handlers. The supplier cascade runs on the business
// file (tests/local/deletes.test.ts). DATABASE_URL=... bun scripts/delete-guard-rpc-test.ts
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { catalogHandlers } from "../src/routes/catalog";
import { deletesHandlers } from "../src/routes/deletes";
// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });
const org = `dgrpc-${Date.now()}`;
const session = { organizationId: org, userId: "u1", user: { id: "u1", email: "o@t.gr", name: "O" }, role: "owner" };
const ctx = (args: any) => ({ db, pool, env: { DATABASE_URL: process.env.DATABASE_URL } as any, session, args } as any);
const cat = (n: string, args: any) => (catalogHandlers as any)[n](ctx(args));
const analyze = (args: any) => (deletesHandlers as any)["entities.deleteAnalyze"](ctx(args));
const uid = () => crypto.randomUUID();

let failed = 0;
const check = (l: string, c: boolean, extra = "") => { console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`); if (!c) failed++; };
const status = async (p: Promise<unknown>, s: number) => { try { await p; return false; } catch (e: any) { return e?.status === s; } };

try {
  // catalog with a linked sale → MANUAL → cascade must be rejected
  const PRD = "PRD-DGR00002";
  await pool.query(`INSERT INTO products_services (id,organization_id,created_at,public_id,template_public_id,custom_name) VALUES ($1,$2,$3,$4,$5,$6)`, [uid(), org, Date.now(), PRD, "TPL-DGR", "DG Prod"]);
  await pool.query(`INSERT INTO customer_sale_items (id,organization_id,created_at,public_id,customer_sale_id,product_service_id) VALUES ($1,$2,$3,$4,$5,$6)`, [uid(), org, Date.now(), "SLI-DGR00001", "SAL-DGR00001", PRD]);
  const ca = await analyze({ entityType: "product_service", id: PRD });
  check("catalog analyze: manual (linked sale), !canCascade", ca.manual.some((b: any) => b.label === "sale line") && !ca.canCascade);
  check("catalog delete cascade=true → 409 (resolve first)", await status(cat("catalog.deleteCatalogItem", { id: PRD, cascade: true, clientMutationId: "p1" }), 409));

  for (const t of ["customer_sale_items", "products_services", "mutation_receipts", "activity_log"]) {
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
