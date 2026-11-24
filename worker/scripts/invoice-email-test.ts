// Direct handler test for invoice emailing (Tier 1). Runs without RESEND_API_KEY,
// so sends are "skipped" (no real email) — asserts the skip + validation paths.
//   DATABASE_URL=... bun scripts/invoice-email-test.ts
import { getDb, getSql } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { invoiceHandlers } from "../src/routes/invoices";
import { locationHandlers } from "../src/routes/locations";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env; // RESEND unset → skip
const db = getDb(env);
const sql = getSql(env);
const orgId = `mail-org-${Date.now()}`;
const session = { userId: "u-mail", organizationId: orgId, role: "owner", user: { id: "u-mail", email: "m@test" } };
const all = { ...customerHandlers, ...catalogHandlers, ...customerSaleHandlers, ...invoiceHandlers, ...locationHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// seed: location + customer (with email) + sale + invoice
await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const cust = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme", email: "buyer@acme.example", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Work", defaultPrice: 100, vatRate: 24, unitLabel: "h", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Work" }, clientMutationId: "p1" });
await call("customerSales.upsertCustomerSale", { id: "SAL-MAIL0001", customerId: cust.publicId, date: "2026-07-01", paymentMethod: "transfer", items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 100 }], clientMutationId: "s1", syncId: "SAL-MAIL0001" });
const inv = await call("invoices.createCustomerSaleInvoice", { id: "SAL-MAIL0001", clientMutationId: "i1" });

const pdf = Buffer.from("%PDF-1.4 fake").toString("base64");

// missing PDF → 400
let noPdf = false;
try { await call("invoices.emailInvoice", { id: inv.id, clientMutationId: "e0" }); }
catch (e: any) { noPdf = /PDF is required/.test(e.message); }
check("missing PDF → 400", noPdf);

// bad recipient → 400 (override with an invalid address)
let badTo = false;
try { await call("invoices.emailInvoice", { id: inv.id, to: "not-an-email", pdfBase64: pdf, clientMutationId: "e1" }); }
catch (e: any) { badTo = /valid recipient/.test(e.message); }
check("invalid recipient → 400", badTo);

// happy path (RESEND unset → skipped, uses the customer snapshot email)
const res = await call("invoices.emailInvoice", { id: inv.id, pdfBase64: pdf, clientMutationId: "e2" });
check("uses customer snapshot email", res.to === "buyer@acme.example", res.to);
check("skipped (email not configured)", res.skipped === true && res.sent === false && res.configured === false);

// since skipped, lastEmailedAt not stamped
const after = await call("invoices.getInvoice", { id: inv.id });
check("no lastEmailedAt when skipped", after.lastEmailedAt == null);

// idempotent replay returns the same receipt
const replay = await call("invoices.emailInvoice", { id: inv.id, pdfBase64: pdf, clientMutationId: "e2" });
check("idempotent replay", replay.to === res.to && replay.skipped === res.skipped);

// explicit recipient override validates + is used
const res2 = await call("invoices.emailInvoice", { id: inv.id, to: "other@acme.example", pdfBase64: pdf, clientMutationId: "e3" });
check("explicit recipient override", res2.to === "other@acme.example");

// ── cleanup ──
await sql`DELETE FROM invoices WHERE organization_id = ${orgId}`;
await sql`DELETE FROM invoice_sequences WHERE organization_id = ${orgId}`;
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
