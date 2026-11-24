// Direct handler test against Neon — bypasses `wrangler dev` (which serves a
// stale bundle in this environment). Exercises the full inventory surface with
// real DB writes. Run:  DATABASE_URL=... bun scripts/handler-test.ts
import { getDb } from "../src/db/client";
import { inventoryHandlers } from "../src/routes/inventory";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-test",
  organizationId: `test-org-${Date.now()}`,
  role: "owner",
  user: { id: "u-test", email: "t@test" },
};
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  inventoryHandlers[name]({
    db,
    env,
    auth: null as never,
    headers: new Headers(),
    session,
    args,
  });

// Mandatory-location rule: every test org needs a default location before
// creating inventory items.
{
  const { getSql } = await import("../src/db/client");
  const sql = getSql(env);
  await sql`
    INSERT INTO locations (id, organization_id, public_id, created_at, name, type, is_default, is_active)
    VALUES (${crypto.randomUUID()}, ${session.organizationId}, 'LOC-TESTSEED', ${Date.now()}, 'Test HQ', 'warehouse', true, true)
  `;
}

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── suppliers + categories ──────────────────────────────────────────────────
const sup = await call("inventory.upsertInventorySupplier", {
  name: "Acme", taxId: "EL1", creditLimit: 5000.5, currency: "usd",
  contacts: [{ name: "Bob", isPrimary: true }], clientMutationId: "s-c1",
});
check("supplier created", sup.name === "Acme" && /^SUP-/.test(sup.id));
check("supplier credit real", sup.creditLimit === 5000.5);
check("supplier currency USD", sup.currency === "USD");
check("supplier contact", sup.contacts?.[0]?.name === "Bob");
const dupSup = await call("inventory.upsertInventorySupplier", {
  name: "X", clientMutationId: "s-c1",
});
check("supplier idempotent", dupSup.name === "Acme");

const cat = await call("inventory.upsertInventoryCategory", {
  name: "Engine", sortOrder: 1, clientMutationId: "cat1",
});
check("category created", cat.name === "Engine" && /^CTG-/.test(cat.id));

// ── items ───────────────────────────────────────────────────────────────────
const item = await call("inventory.upsertInventoryItem", {
  sku: "SKU1", name: "Bolt", categoryId: cat.id, costPrice: 1.25,
  sellingPrice: 3.5, currentStock: 10, minimumStock: 2,
  primarySupplierId: sup.id,
  suppliers: [{ supplierId: sup.id, costPrice: 1.1, isPreferred: true }],
  clientMutationId: "i-c1",
});
check("item created", item.name === "Bolt" && /^ITM-/.test(item.id));
check("item cost real", item.costPrice === 1.25);
check("item stock 10", item.currentStock === 10);
check("item not low", item.lowStock === false);
check("item category", item.categoryId === cat.id);
check("item supplier link", item.suppliers?.[0]?.supplierId === sup.id);
check("item primary supplier name", item.primarySupplierName === "Acme");

const movs0 = await call("inventory.listStockMovements", { itemId: item.id });
check("initial movement", movs0.some((m: any) => m.movementType === "initial"));

// ── stock movements ─────────────────────────────────────────────────────────
const mIn = await call("inventory.createStockMovement", {
  itemId: item.id, movementType: "in", quantity: 5,
  clientMutationId: "m1", syncId: "MOV-AAAA1111",
});
check("in -> 15", mIn.stockAfter === 15);
const mOut = await call("inventory.createStockMovement", {
  itemId: item.id, movementType: "out", quantity: 3,
  clientMutationId: "m2", syncId: "MOV-BBBB2222",
});
check("out -> 12", mOut.stockAfter === 12);
let insufficient = false;
try {
  await call("inventory.createStockMovement", {
    itemId: item.id, movementType: "out", quantity: 100,
    clientMutationId: "m3", syncId: "MOV-CCCC3333",
  });
} catch (e: any) { insufficient = /Insufficient/.test(e.message); }
check("insufficient rejected", insufficient);
const mDup = await call("inventory.createStockMovement", {
  itemId: item.id, movementType: "in", quantity: 999,
  clientMutationId: "m4", syncId: "MOV-AAAA1111",
});
check("movement idempotent (still 15)", mDup.stockAfter === 15);

// ── stock count reconcile ───────────────────────────────────────────────────
const rc = await call("inventory.reconcileStockCount", {
  syncId: "STK-AAAA1111",
  items: [{ itemId: item.id, countItemId: "SCI-AAAA1111", movementId: "MOV-DDDD4444", countedQuantity: 20 }],
  clientMutationId: "rc1",
});
check("reconcile adjustment", rc.movements?.some((m: any) => m.movementType === "adjustment"));
const afterRc = await call("inventory.getInventoryItem", { id: item.id });
check("item now 20", afterRc.currentStock === 20);
await call("inventory.reconcileStockCount", {
  syncId: "STK-AAAA1111",
  items: [{ itemId: item.id, countItemId: "SCI-AAAA1111", countedQuantity: 999 }],
  clientMutationId: "rc2",
});
const afterRc2 = await call("inventory.getInventoryItem", { id: item.id });
check("reconcile idempotent (still 20)", afterRc2.currentStock === 20);

// ── low stock ───────────────────────────────────────────────────────────────
await call("inventory.upsertInventoryItem", {
  sku: "SKU2", name: "Washer", currentStock: 0, minimumStock: 5, clientMutationId: "i-c2",
});
const low = await call("inventory.listLowStockItems", {});
check("washer low stock", low.some((i: any) => i.name === "Washer"));

// ── deletes (+ guards) ──────────────────────────────────────────────────────
let supBlocked = false;
try {
  // Delete-guard: a linked item is a CASCADE blocker, so a non-cascade delete is
  // rejected ("Cannot delete — still referenced by 1 inventory item").
  await call("inventory.deleteInventorySupplier", { id: sup.id, clientMutationId: "s-d0" });
} catch (e: any) { supBlocked = /inventory item/.test(e.message); }
check("supplier delete blocked by linked item", supBlocked);

const delItem = await call("inventory.deleteInventoryItem", { id: item.id, clientMutationId: "i-d1" });
check("item delete ok", delItem.success === true);
check("item gone", (await call("inventory.getInventoryItem", { id: item.id })) === null);

const delSup = await call("inventory.deleteInventorySupplier", { id: sup.id, clientMutationId: "s-d1" });
check("supplier delete ok", delSup.success === true);
check("supplier gone", (await call("inventory.getInventorySupplier", { id: sup.id })) === null);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
