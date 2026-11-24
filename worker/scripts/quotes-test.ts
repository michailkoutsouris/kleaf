// Direct handler test for quotes / προσφορές (Tier 1).
//   DATABASE_URL=... bun scripts/quotes-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { locationHandlers } from "../src/routes/locations";
import { quoteHandlers } from "../src/routes/quotes";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `quo-org-${Date.now()}`;
const session = { userId: "u-quo", organizationId: orgId, role: "owner", user: { id: "u-quo", email: "q@test" } };
const all = { ...customerHandlers, ...catalogHandlers, ...customerSaleHandlers, ...locationHandlers, ...quoteHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// seed
await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const cust = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme", email: "buy@acme.example", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Consulting", defaultPrice: 100, vatRate: 24, unitLabel: "h", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Consulting" }, clientMutationId: "p1" });

// create quote (2h @ 100 + 24% VAT = 248)
const quote = await call("quotes.upsertQuote", {
  customerId: cust.publicId, validUntil: "2026-12-31",
  items: [{ catalogItemId: svc.id, quantity: 2, unitPrice: 100, vatRate: 24 }],
  notes: "Q1 proposal", clientMutationId: "q1",
});
check("quote QUO- id", /^QUO-/.test(quote.id));
check("quote starts draft", quote.status === "draft");
check("quote totals (net 200, vat 48, total 248)", quote.subtotal === 200 && quote.vatAmount === 48 && quote.total === 248, `${quote.subtotal}/${quote.vatAmount}/${quote.total}`);
check("quote has 1 line", quote.items?.length === 1 && quote.items[0].name === "Consulting");
check("quote customer resolved", quote.customerName === "Acme" && quote.customerEmail === "buy@acme.example");

// edit: add a second line (recompute)
const edited = await call("quotes.upsertQuote", {
  id: quote.id, customerId: cust.publicId,
  items: [
    { catalogItemId: svc.id, quantity: 2, unitPrice: 100, vatRate: 24 },
    { catalogItemId: svc.id, quantity: 1, unitPrice: 50, vatRate: 24, discountAmount: 10 },
  ],
  clientMutationId: "q1-edit",
});
check("edit replaced items (2 lines)", edited.items?.length === 2);
check("edit recomputed total", edited.total === 248 + Math.round((40 * 1.24) * 100) / 100, String(edited.total));

// status: draft → sent
const sent = await call("quotes.updateQuoteStatus", { id: quote.id, status: "sent", clientMutationId: "q1-sent" });
check("status → sent", sent.status === "sent");
// cannot set accepted via updateStatus
let acceptGuard = false;
try { await call("quotes.updateQuoteStatus", { id: quote.id, status: "accepted", clientMutationId: "q1-acc" }); }
catch (e: any) { acceptGuard = /convertToSale/.test(e.message); }
check("status=accepted rejected (use convert)", acceptGuard);

// convert to sale
const salesBefore = (await call("customerSales.listCustomerSales", {})).length;
const conv = await call("quotes.convertToSale", { id: quote.id, clientMutationId: "q1-conv" });
check("convert → sale id", /^SAL-/.test(conv.saleId));
check("convert → quote accepted", conv.status === "accepted");
const salesAfter = (await call("customerSales.listCustomerSales", {})).length;
check("a customer sale was created", salesAfter === salesBefore + 1);
const acceptedQuote = await call("quotes.getQuote", { id: quote.id });
check("quote links the sale", acceptedQuote.acceptedSalePublicId === conv.saleId && acceptedQuote.status === "accepted");

// idempotent convert → same sale, no duplicate
const convAgain = await call("quotes.convertToSale", { id: quote.id, clientMutationId: "q1-conv" });
check("convert idempotent (same sale)", convAgain.saleId === conv.saleId);
check("no duplicate sale", (await call("customerSales.listCustomerSales", {})).length === salesAfter);

// accepted quotes are locked
let editLocked = false;
try { await call("quotes.upsertQuote", { id: quote.id, customerId: cust.publicId, items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 1 }], clientMutationId: "q1-edit2" }); }
catch (e: any) { editLocked = /Accepted quotes cannot be edited/.test(e.message); }
check("accepted quote cannot be edited", editLocked);
let delLocked = false;
try { await call("quotes.deleteQuote", { id: quote.id, clientMutationId: "q1-del" }); }
catch (e: any) { delLocked = /Accepted quotes cannot be deleted/.test(e.message); }
check("accepted quote cannot be deleted", delLocked);

// list + a fresh quote deletes fine
const q2 = await call("quotes.upsertQuote", { customerId: cust.publicId, items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 100 }], clientMutationId: "q2" });
check("list has 2 quotes", (await call("quotes.listQuotes", {})).length === 2);
check("draft quote deletes", (await call("quotes.deleteQuote", { id: q2.id, clientMutationId: "q2-del" })).success === true);
check("list back to 1", (await call("quotes.listQuotes", {})).length === 1);

// LEGACY catalog id (non [A-Z]{3}-[A-Z0-9]{8} publicId, e.g. pre-migration
// rows): a quote line referencing it must NOT 500 (regression LM-KORVIN-K).
const legacyId = "PSV-LEGACY7";
await sql`INSERT INTO products_services (id, organization_id, public_id, template_public_id, custom_name, default_price, vat_rate, created_at)
  VALUES (${crypto.randomUUID()}, ${orgId}, ${legacyId}, 'TMPL-LEGACY1', 'Legacy Item', 30, 24, ${Date.now()})`;
const legacyQuote = await call("quotes.upsertQuote", {
  customerId: cust.publicId,
  items: [{ catalogItemId: legacyId, quantity: 1, unitPrice: 30, vatRate: 24 }],
  clientMutationId: "q-legacy",
});
check("legacy catalog id doesn't 500 + links the item", legacyQuote.items?.[0]?.catalogItemId === legacyId, JSON.stringify(legacyQuote.items?.[0]));
await call("quotes.deleteQuote", { id: legacyQuote.id, clientMutationId: "q-legacy-del" });

// ── cleanup ──
await sql`DELETE FROM quote_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM quotes WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sale_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sales WHERE organization_id = ${orgId}`;
await sql`DELETE FROM products_services WHERE organization_id = ${orgId}`;
await sql`DELETE FROM product_service_templates WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
