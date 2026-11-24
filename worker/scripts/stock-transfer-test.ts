// Direct handler test for inter-location stock transfers (Tier 1).
//   DATABASE_URL=... bun scripts/stock-transfer-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { inventoryHandlers } from "../src/routes/inventory";
import { locationHandlers } from "../src/routes/locations";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `xfer-org-${Date.now()}`;
const session = { userId: "u-xfer", organizationId: orgId, role: "owner", user: { id: "u-xfer", email: "x@test" } };
const all = { ...inventoryHandlers, ...locationHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// seed: two locations + one item at A with stock 10
const locA = await call("locations.upsertLocation", { name: "Warehouse A", type: "warehouse", clientMutationId: "l-a" });
const locB = await call("locations.upsertLocation", { name: "Store B", type: "store", clientMutationId: "l-b" });
const item = await call("inventory.upsertInventoryItem", {
  sku: "XFER-1", name: "Widget", currentStock: 10, costPrice: 5,
  locationId: locA.publicId, clientMutationId: "i-1",
});

// transfer 4 → sibling created at B
const t1 = await call("inventory.transferStock", { itemId: item.id, toLocationId: locB.publicId, quantity: 4, clientMutationId: "t-1" });
check("source stock 6", t1.sourceStock === 6, String(t1.sourceStock));
check("destination stock 4 + created", t1.destinationStock === 4 && t1.destinationCreated === true);
check("destination is a different item", t1.destinationItemId !== t1.sourceItemId);
const dest = await call("inventory.getInventoryItem", { id: t1.destinationItemId });
check("sibling shares SKU + is at B", dest.sku === "XFER-1" && dest.locationId === locB.publicId);
check("sibling copies pricing", Number(dest.costPrice) === 5);

// idempotent replay returns the same result without re-moving stock
const t1again = await call("inventory.transferStock", { itemId: item.id, toLocationId: locB.publicId, quantity: 4, clientMutationId: "t-1" });
check("receipt replay (no double move)", t1again.sourceStock === 6 && t1again.destinationStock === 4);

// second transfer increments the existing sibling (no new row)
const t2 = await call("inventory.transferStock", { itemId: item.id, toLocationId: locB.publicId, quantity: 2, clientMutationId: "t-2" });
check("second transfer: source 4, dest 6", t2.sourceStock === 4 && t2.destinationStock === 6);
check("second transfer reuses sibling", t2.destinationCreated === false && t2.destinationItemId === t1.destinationItemId);

// linked movements exist on both items
const moves = await call("inventory.listStockMovements", { itemId: item.id });
const outMove = (Array.isArray(moves) ? moves : moves.items ?? []).find((m: any) => m.movementType === "transfer_out");
check("transfer_out movement recorded", Boolean(outMove));

// guards
let insufficient = false;
try { await call("inventory.transferStock", { itemId: item.id, toLocationId: locB.publicId, quantity: 999, clientMutationId: "t-3" }); }
catch (e: any) { insufficient = /Insufficient/.test(e.message); }
check("insufficient stock → 409", insufficient);
let sameLoc = false;
try { await call("inventory.transferStock", { itemId: item.id, toLocationId: locA.publicId, quantity: 1, clientMutationId: "t-4" }); }
catch (e: any) { sameLoc = /already at that location/.test(e.message); }
check("same location → 409", sameLoc);
let badLoc = false;
try { await call("inventory.transferStock", { itemId: item.id, toLocationId: "LOC-NOPE0000", quantity: 1, clientMutationId: "t-5" }); }
catch (e: any) { badLoc = /Location not found|Location is invalid/.test(e.message); }
check("unknown location → 400", badLoc);

// ── cleanup ──
await sql`DELETE FROM inventory_stock_movements WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
