// Direct handler test for customer share-links (Tier 1 #8, share-links scope).
//   DATABASE_URL=... bun scripts/share-links-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { locationHandlers } from "../src/routes/locations";
import { quoteHandlers } from "../src/routes/quotes";
import { registerShareRoutes, shareHandlers } from "../src/routes/share";
import { Hono } from "hono";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `shl-org-${Date.now()}`;
const session = { userId: "u-shl", organizationId: orgId, role: "owner", user: { id: "u-shl", email: "s@test" } };
const all = { ...catalogHandlers, ...customerHandlers, ...locationHandlers, ...quoteHandlers, ...shareHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

// Public endpoint harness: mount the share routes on a bare Hono app.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = new Hono<any>();
app.use("*", async (c, next) => { c.set("pool", pool); await next(); });
registerShareRoutes(app as never);
const publicFetch = async (path: string, init?: RequestInit) => {
  const res = await app.fetch(new Request(`http://x${path}`, init), env, {
    waitUntil: () => undefined,
    passThroughOnException: () => undefined,
  } as never);
  return { status: res.status, body: await res.json().catch(() => null) as any };
};

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── seed: customer + catalog + a sent quote ─────────────────────────────────
const loc = await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const cust = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme SA", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Service", defaultPrice: 100, vatRate: 24, unitLabel: "h", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Service" }, locationId: loc.publicId, clientMutationId: "p1" });
const quote = await call("quotes.upsertQuote", { customerId: cust.publicId, validUntil: "2027-01-01", items: [{ catalogItemId: svc.id, quantity: 2, unitPrice: 100, vatRate: 24 }], clientMutationId: "q1" });
await call("quotes.updateQuoteStatus", { id: quote.id, status: "sent", clientMutationId: "q1-sent" });

// ── link management ──────────────────────────────────────────────────────────
const link = await call("share.createLink", { entityType: "quote", entityId: quote.id, clientMutationId: "sl1" });
check("link SHL- id + token length", /^SHL-/.test(link.id) && link.token.length >= 24, link.token);
check("link url points at /share/<token>", link.url === `/share/${link.token}`);
const reuse = await call("share.createLink", { entityType: "quote", entityId: quote.id, clientMutationId: "sl1-again" });
check("repeat share reuses the live link", reuse.token === link.token);
check("list shows the link with 0 views", (await call("share.listLinks", { entityId: quote.id }))[0]?.viewCount === 0);

let badDoc = false;
try { await call("share.createLink", { entityType: "quote", entityId: "QUO-NOPE0000", clientMutationId: "sl-bad" }); }
catch (e: any) { badDoc = /not found/i.test(e.message); }
check("link to a missing document rejected", badDoc);

// ── public read ──────────────────────────────────────────────────────────────
const view = await publicFetch(`/api/share/${link.token}`);
check("public read 200 with sanitized quote", view.status === 200 && view.body.type === "quote" && view.body.total === 248 && view.body.customerName === "Acme SA", JSON.stringify(view.body).slice(0, 120));
check("payload has no org internals", !JSON.stringify(view.body).includes(orgId));
const miss = await publicFetch(`/api/share/AAAAAAAAAAAAAAAAAAAAAAAA`);
check("unknown token 404", miss.status === 404);

// ── public respond: accept converts to a sale ────────────────────────────────
const badAction = await publicFetch(`/api/share/${link.token}/respond`, { method: "POST", body: JSON.stringify({ action: "maybe" }), headers: { "Content-Type": "application/json" } });
check("invalid action 400", badAction.status === 400);
const accept = await publicFetch(`/api/share/${link.token}/respond`, { method: "POST", body: JSON.stringify({ action: "accept" }), headers: { "Content-Type": "application/json" } });
check("accept responds accepted", accept.status === 200 && accept.body.status === "accepted", JSON.stringify(accept.body));
const q2 = await call("quotes.getQuote", { id: quote.id });
check("quote accepted + linked sale exists", q2.status === "accepted" && /^SAL-/.test(q2.acceptedSalePublicId ?? ""), q2.acceptedSalePublicId);
const again = await publicFetch(`/api/share/${link.token}/respond`, { method: "POST", body: JSON.stringify({ action: "accept" }), headers: { "Content-Type": "application/json" } });
check("second accept is idempotent", again.status === 200 && again.body.alreadyResponded === true);
const declineLate = await publicFetch(`/api/share/${link.token}/respond`, { method: "POST", body: JSON.stringify({ action: "decline" }), headers: { "Content-Type": "application/json" } });
check("decline after accept reports accepted", declineLate.body.status === "accepted" && declineLate.body.alreadyResponded === true);

// ── revoke kills the link ────────────────────────────────────────────────────
await call("share.revokeLink", { id: link.id, clientMutationId: "sl-rev" });
const dead = await publicFetch(`/api/share/${link.token}`);
check("revoked link 404", dead.status === 404);

// second quote: decline path
const quoteB = await call("quotes.upsertQuote", { customerId: cust.publicId, items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 50 }], clientMutationId: "q2" });
await call("quotes.updateQuoteStatus", { id: quoteB.id, status: "sent", clientMutationId: "q2-sent" });
const linkB = await call("share.createLink", { entityType: "quote", entityId: quoteB.id, clientMutationId: "sl2" });
const decline = await publicFetch(`/api/share/${linkB.token}/respond`, { method: "POST", body: JSON.stringify({ action: "decline" }), headers: { "Content-Type": "application/json" } });
check("decline path works", decline.status === 200 && decline.body.status === "declined");
check("quote declined", (await call("quotes.getQuote", { id: quoteB.id })).status === "declined");

// draft quotes take no responses
const quoteC = await call("quotes.upsertQuote", { customerId: cust.publicId, items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 10 }], clientMutationId: "q3" });
const linkC = await call("share.createLink", { entityType: "quote", entityId: quoteC.id, clientMutationId: "sl3" });
const draftResp = await publicFetch(`/api/share/${linkC.token}/respond`, { method: "POST", body: JSON.stringify({ action: "accept" }), headers: { "Content-Type": "application/json" } });
check("draft quote refuses responses (409)", draftResp.status === 409);

// ── cleanup ──
await sql`DELETE FROM share_links WHERE organization_id = ${orgId}`;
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
