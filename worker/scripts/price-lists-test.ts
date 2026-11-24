// Direct handler test for price lists + customer credit limits (Tier 1).
//   DATABASE_URL=... bun scripts/price-lists-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { locationHandlers } from "../src/routes/locations";
import { priceListHandlers, resolveUnitPrice } from "../src/routes/priceLists";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `pls-org-${Date.now()}`;
const session = { userId: "u-pls", organizationId: orgId, role: "owner", user: { id: "u-pls", email: "p@test" } };
const all = { ...catalogHandlers, ...customerHandlers, ...locationHandlers, ...priceListHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── resolveUnitPrice (pure) ──────────────────────────────────────────────────
const tiers = [
  { minQuantity: 1, unitPrice: 90 },
  { minQuantity: 10, unitPrice: 80 },
  { minQuantity: 50, unitPrice: 70 },
];
check("qty 1 → tier 1 (90)", resolveUnitPrice({ tiers, quantity: 1, defaultPrice: 100, adjustmentPercent: -5 }).unitPrice === 90);
check("qty 9 → tier 1 (90)", resolveUnitPrice({ tiers, quantity: 9, defaultPrice: 100, adjustmentPercent: null }).unitPrice === 90);
check("qty 10 → tier 10 (80)", resolveUnitPrice({ tiers, quantity: 10, defaultPrice: 100, adjustmentPercent: null }).unitPrice === 80);
check("qty 200 → tier 50 (70)", resolveUnitPrice({ tiers, quantity: 200, defaultPrice: 100, adjustmentPercent: null }).unitPrice === 70);
const adj = resolveUnitPrice({ tiers: [], quantity: 5, defaultPrice: 100, adjustmentPercent: -10 });
check("no tier → -10% adjustment (90)", adj.unitPrice === 90 && adj.source === "adjustment");
const plain = resolveUnitPrice({ tiers: [], quantity: 5, defaultPrice: 100, adjustmentPercent: 0 });
check("no tier, 0% → default (100)", plain.unitPrice === 100 && plain.source === "default");
check("no defaultPrice → null", resolveUnitPrice({ tiers: [], quantity: 1, defaultPrice: null, adjustmentPercent: -10 }).unitPrice === null);
check("markup +5% → 105", resolveUnitPrice({ tiers: [], quantity: 1, defaultPrice: 100, adjustmentPercent: 5 }).unitPrice === 105);
check("bad qty treated as 1", resolveUnitPrice({ tiers, quantity: 0, defaultPrice: 100, adjustmentPercent: null }).unitPrice === 90);

// ── seed ─────────────────────────────────────────────────────────────────────
await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const item = await call("catalog.upsertCatalogItem", { customName: "Widget", defaultPrice: 100, vatRate: 24, unitLabel: "pc", manualTemplate: { categoryCode: "46", categoryLabel: "Trade", templateName: "Widget" }, clientMutationId: "p1" });
const item2 = await call("catalog.upsertCatalogItem", { customName: "Gadget", defaultPrice: 50, vatRate: 24, unitLabel: "pc", manualTemplate: { categoryCode: "46", categoryLabel: "Trade", templateName: "Gadget" }, clientMutationId: "p2" });

// ── price list CRUD ──────────────────────────────────────────────────────────
const list = await call("priceLists.upsertPriceList", {
  name: "Wholesale", adjustmentPercent: -5,
  items: [
    { catalogItemId: item.id, minQuantity: 1, unitPrice: 90 },
    { catalogItemId: item.id, minQuantity: 10, unitPrice: 80 },
  ],
  clientMutationId: "pl1",
});
check("list PLS- id", /^PLS-/.test(list.id));
check("list has 2 tiers sorted", list.items.length === 2 && list.items[0].minQuantity === 1 && list.items[1].minQuantity === 10);

const replay = await call("priceLists.upsertPriceList", { name: "Wholesale", items: [], clientMutationId: "pl1" });
check("idempotent replay", replay.id === list.id && replay.items.length === 2);

const edited = await call("priceLists.upsertPriceList", {
  id: list.id, name: "Wholesale v2", adjustmentPercent: -10,
  items: [{ catalogItemId: item.id, minQuantity: 5, unitPrice: 85 }],
  clientMutationId: "pl1-edit",
});
check("edit replaces tiers", edited.name === "Wholesale v2" && edited.items.length === 1 && edited.items[0].minQuantity === 5);

let badItem = false;
try { await call("priceLists.upsertPriceList", { name: "Bad", items: [{ catalogItemId: "PSV-NOPE0000", unitPrice: 5 }], clientMutationId: "pl-bad" }); }
catch (e: any) { badItem = /not found/i.test(e.message); }
check("unknown catalog item rejected", badItem);

let dupTier = false;
try { await call("priceLists.upsertPriceList", { name: "Dup", items: [{ catalogItemId: item.id, minQuantity: 1, unitPrice: 5 }, { catalogItemId: item.id, minQuantity: 1, unitPrice: 6 }], clientMutationId: "pl-dup" }); }
catch (e: any) { dupTier = /Duplicate tier/.test(e.message); }
check("duplicate tier rejected", dupTier);

// ── customer assignment + credit limit ───────────────────────────────────────
const cust = await call("customers.upsertCustomer", {
  customerType: "business", fullName: "Buyer", companyName: "Buyer SA", email: "b@x.example",
  country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false,
  priceListId: list.id, creditLimit: 500, clientMutationId: "c1",
});
check("customer stores priceListId + creditLimit", cust.priceListId === list.id && Number(cust.creditLimit) === 500);

let badList = false;
try { await call("customers.upsertCustomer", { customerType: "individual", fullName: "X", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, priceListId: "PLS-NOPE0000", clientMutationId: "c-bad" }); }
catch (e: any) { badList = /Price list not found/.test(e.message); }
check("unknown price list on customer rejected", badList);

// ── getResolvedPrices ────────────────────────────────────────────────────────
const res = await call("priceLists.getResolvedPrices", {
  customerId: cust.publicId,
  lines: [
    { catalogItemId: item.id, quantity: 3 },   // below tier 5 → adjustment −10% of 100 = 90
    { catalogItemId: item.id, quantity: 7 },   // tier 5 → 85
    { catalogItemId: item2.id, quantity: 1 },  // no tier → −10% of 50 = 45
  ],
});
check("resolved list name", res.priceListName === "Wholesale v2");
check("below tier uses adjustment (90)", res.prices[0].unitPrice === 90 && res.prices[0].source === "adjustment", JSON.stringify(res.prices[0]));
check("at tier uses tier (85)", res.prices[1].unitPrice === 85 && res.prices[1].source === "tier");
check("other item adjusted (45)", res.prices[2].unitPrice === 45 && res.prices[2].source === "adjustment");

const noCust = await call("priceLists.getResolvedPrices", { lines: [{ catalogItemId: item.id, quantity: 3 }] });
check("no customer → default price (100)", noCust.prices[0].unitPrice === 100 && noCust.priceListId === null);

// ── credit status ────────────────────────────────────────────────────────────
await sql`INSERT INTO customer_sales (id, organization_id, public_id, customer_public_id, sale_date, amount, payment_status, created_at)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'SAL-PLST0001', ${cust.publicId}, '2026-06-01', 300, 'unpaid', ${Date.now()})`;
await sql`INSERT INTO customer_sales (id, organization_id, public_id, customer_public_id, sale_date, amount, paid_amount, payment_status, created_at)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'SAL-PLST0002', ${cust.publicId}, '2026-06-15', 200, 50, 'partial', ${Date.now()})`;
await sql`INSERT INTO customer_sales (id, organization_id, public_id, customer_public_id, sale_date, amount, payment_status, created_at)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'SAL-PLST0003', ${cust.publicId}, '2026-06-20', 999, 'paid', ${Date.now()})`;
const credit = await call("customers.getCreditStatus", { customerId: cust.publicId });
check("outstanding = 300 + 150 (paid excluded)", credit.outstanding === 450, String(credit.outstanding));
check("available = 500 - 450 = 50", credit.available === 50);
check("creditLimit echoed", credit.creditLimit === 500);

// ── delete guard ─────────────────────────────────────────────────────────────
let delBlocked = false;
try { await call("priceLists.deletePriceList", { id: list.id, clientMutationId: "del-blocked" }); }
catch (e: any) { delBlocked = /assigned to 1 customer/.test(e.message); }
check("delete blocked while assigned", delBlocked);

await call("customers.upsertCustomer", { id: cust.publicId, customerType: "business", fullName: "Buyer", companyName: "Buyer SA", email: "b@x.example", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, creditLimit: 500, clientMutationId: "c1-unassign" });
const del = await call("priceLists.deletePriceList", { id: list.id, clientMutationId: "del-ok" });
check("delete after unassign", del.success === true);
check("list empty after delete", (await call("priceLists.listPriceLists", {})).length === 0);

// ── cleanup ──
await sql`DELETE FROM price_list_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM price_lists WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sales WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM products_services WHERE organization_id = ${orgId}`;
await sql`DELETE FROM product_service_templates WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
