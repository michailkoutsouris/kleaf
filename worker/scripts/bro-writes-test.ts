// B.R.O. write-tool mechanics against dev Neon (no LLM): every write tool maps
// to a real mutation handler, is role-shaped correctly, executes through the
// handler with a frozen clientMutationId (idempotent), attributes the action to
// "<user> (B.R.O.)" in the History log, and stays org-scoped.
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { rpcHandlers } from "../src/routes/registry";
import { BRO_WRITE_TOOLS, BRO_TOOLS_BY_NAME, toolsForRole } from "../src/bro/tools";

// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });

const org = `browrite-${Date.now()}`;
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
// Mirror agent.ts toolSession(): BRO writes suffix the actor name.
const broSession = (role = "owner") => ({
  organizationId: org,
  userId: "u-bro",
  user: { id: "u-bro", email: "op@t.gr", name: "Mike (B.R.O.)" },
  role,
});
const runWrite = (name: string, input: Record<string, unknown>, cmid: string, role = "owner") => {
  const def = BRO_TOOLS_BY_NAME.get(name)!;
  const built = def.buildArgs ? def.buildArgs(input) : { ...input };
  return rpcHandlers[def.rpc]({
    db, pool, env: {} as any, session: broSession(role), args: { ...built, clientMutationId: cmid },
  } as any);
};

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};
const activityFor = async (entityType: string) =>
  (await pool.query(
    `SELECT action, actor_name, entity_public_id FROM activity_log WHERE organization_id=$1 AND entity_type=$2 ORDER BY created_at DESC LIMIT 1`,
    [org, entityType],
  )).rows[0];

try {
  // ── 1. every write tool → real mutation handler, marked mutates ──────────
  for (const tool of BRO_WRITE_TOOLS) {
    check(`write tool ${tool.name} → handler ${tool.rpc}`, !!rpcHandlers[tool.rpc]);
    check(`write tool ${tool.name} marked mutates`, tool.mutates === true);
  }

  // ── 2. role shaping: viewer gets read-only, editor gets writes ───────────
  check("viewer has no write tools", toolsForRole("viewer").every((t) => !t.mutates));
  check("editor has write tools", toolsForRole("editor").some((t) => t.mutates));
  check("owner has write tools", toolsForRole("owner").some((t) => t.mutates));

  // ── 3. save_supplier: creates + logs with (B.R.O.) attribution ───────────
  const sup: any = await runWrite("save_supplier", { name: "BRO Supplier", taxId: "123456789" }, "cmid-sup-1");
  const supId = sup.id ?? sup.publicId;
  check("save_supplier created a SUP-", typeof supId === "string" && supId.startsWith("SUP-"), supId);
  const supAct = await activityFor("inventory_supplier");
  check("supplier create logged", supAct?.action === "create" && supAct?.entity_public_id === supId);
  check("actor attributed to (B.R.O.)", String(supAct?.actor_name).includes("(B.R.O.)"), supAct?.actor_name);

  // ── 4. idempotency: same cmid returns same row, no duplicate ─────────────
  const supAgain: any = await runWrite("save_supplier", { name: "BRO Supplier", taxId: "123456789" }, "cmid-sup-1");
  check("idempotent on same cmid", (supAgain.id ?? supAgain.publicId) === supId);
  const supCount = (await pool.query(`SELECT count(*)::int n FROM inventory_suppliers WHERE organization_id=$1 AND deleted_at IS NULL`, [org])).rows[0].n;
  check("no duplicate supplier row", Number(supCount) === 1, String(supCount));

  // ── 5. save_inventory_item + record_stock_movement ───────────────────────
  const item: any = await runWrite("save_inventory_item", { sku: "BRO-1", name: "BRO Widget", currentStock: 10, trackStock: true }, "cmid-item-1");
  const itemId = item.id ?? item.publicId;
  check("save_inventory_item created ITM-", typeof itemId === "string" && itemId.startsWith("ITM-"), itemId);
  const stockOf = async () => Number((await pool.query(`SELECT current_stock FROM inventory_items WHERE organization_id=$1 AND public_id=$2`, [org, itemId])).rows[0]?.current_stock);
  check("initial stock is 10", (await stockOf()) === 10);
  await runWrite("record_stock_movement", { itemId, movementType: "in", quantity: 5 }, "cmid-mov-1");
  check("stock movement added (10→15)", (await stockOf()) === 15);

  // ── 6. save_product_or_service classifies by type ────────────────────────
  const prod: any = await runWrite("save_product_or_service", { customName: "Oil filter", itemType: "product", defaultPrice: 12, vatRate: 24 }, "cmid-prod-1");
  check("product created", typeof (prod.id ?? prod.publicId) === "string");
  check("product classified as product", prod.itemType === "product" || prod.item_type === "product", JSON.stringify(prod.itemType ?? prod.item_type));
  const svc: any = await runWrite("save_product_or_service", { customName: "Labour hour", itemType: "service", defaultPrice: 40, vatRate: 24 }, "cmid-svc-1");
  check("service classified as service", svc.itemType === "service" || svc.item_type === "service", JSON.stringify(svc.itemType ?? svc.item_type));

  // ── 7. save_expense_bill needs the real supplier id ──────────────────────
  const bill: any = await runWrite("save_expense_bill", { supplierId: supId, amount: 250, status: "unpaid", date: "2026-07-05" }, "cmid-bill-1");
  check("expense bill created POR-", typeof (bill.id ?? bill.publicId) === "string" && String(bill.id ?? bill.publicId).startsWith("POR-"), bill.id ?? bill.publicId);

  // ── 8. save_customer ─────────────────────────────────────────────────────
  const cust: any = await runWrite("save_customer", { fullName: "BRO Customer", customerType: "individual", country: "GR" }, "cmid-cust-1");
  const custPub = cust.publicId ?? cust.public_id ?? cust.id;
  check("customer created CUS-", typeof custPub === "string" && custPub.startsWith("CUS-"), custPub);
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  for (const t of [
    "activity_log", "inventory_stock_movements", "purchase_order_items", "purchase_orders",
    "products_services", "product_service_templates", "inventory_items", "inventory_suppliers",
    "customers", "mutation_receipts",
  ]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]).catch(() => undefined);
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
