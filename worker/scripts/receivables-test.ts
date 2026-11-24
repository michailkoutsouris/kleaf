// Direct handler test for receivables aging + reminders (Tier 1).
//   DATABASE_URL=... bun scripts/receivables-test.ts
import { getDb, getSql } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { locationHandlers } from "../src/routes/locations";
import { receivablesHandlers } from "../src/routes/receivables";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env; // RESEND unset → skip
const db = getDb(env);
const sql = getSql(env);
const orgId = `recv-org-${Date.now()}`;
const session = { userId: "u-recv", organizationId: orgId, role: "owner", user: { id: "u-recv", email: "r@test" } };
const all = { ...customerHandlers, ...catalogHandlers, ...customerSaleHandlers, ...locationHandlers, ...receivablesHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

// seed
await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const acme = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme", email: "ar@acme.example", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const beta = await call("customers.upsertCustomer", { customerType: "business", fullName: "Beta", companyName: "Beta", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c2" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Work", defaultPrice: 100, vatRate: 0, unitLabel: "h", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Work" }, clientMutationId: "p1" });

const mkSale = (id: string, cust: string, date: string, qty: number, price: number, status: string, paid: number, cid: string) =>
  call("customerSales.upsertCustomerSale", {
    id, customerId: cust, date, paymentMethod: "transfer",
    paymentStatus: status, paidAmount: paid,
    items: [{ catalogItemId: svc.id, quantity: qty, unitPrice: price }],
    clientMutationId: cid, syncId: id,
  });

await mkSale("SAL-RCV00001", acme.publicId, iso(10), 1, 100, "unpaid", 0, "s1");   // current, 100
await mkSale("SAL-RCV00002", acme.publicId, iso(45), 1, 200, "partial", 50, "s2"); // 31-60, outstanding 150
await mkSale("SAL-RCV00003", acme.publicId, iso(200), 1, 300, "unpaid", 0, "s3");  // 90+, 300
await mkSale("SAL-RCV00004", acme.publicId, iso(5), 1, 999, "paid", 999, "s4");    // paid → excluded
await mkSale("SAL-RCV00005", beta.publicId, iso(70), 1, 80, "unpaid", 0, "s5");    // 61-90, 80

const aging = await call("receivables.getAging", {});
const acmeRow = aging.rows.find((r: any) => r.customerName === "Acme");
const betaRow = aging.rows.find((r: any) => r.customerName === "Beta");
check("Acme outstanding = 550 (100+150+300)", acmeRow?.outstanding === 550, String(acmeRow?.outstanding));
check("Acme buckets", acmeRow?.current === 100 && acmeRow?.d30 === 150 && acmeRow?.d90plus === 300);
check("Acme open count 3 (paid excluded)", acmeRow?.openCount === 3, String(acmeRow?.openCount));
check("Acme oldest ~200d", acmeRow?.oldestDays >= 199 && acmeRow?.oldestDays <= 201, String(acmeRow?.oldestDays));
check("Beta in 61-90 bucket = 80", betaRow?.d60 === 80, String(betaRow?.d60));
check("totals outstanding = 630", aging.totals.outstanding === 630, String(aging.totals.outstanding));
check("rows sorted desc by outstanding", aging.rows[0].customerName === "Acme");

// reminder: uses customer email, skipped (no RESEND)
const rem = await call("receivables.sendReminder", { customerId: acme.publicId, clientMutationId: "r1" });
check("reminder → snapshot email + outstanding", rem.to === "ar@acme.example" && rem.outstanding === 550);
check("reminder skipped (email off)", rem.skipped === true && rem.configured === false);
const remReplay = await call("receivables.sendReminder", { customerId: acme.publicId, clientMutationId: "r1" });
check("reminder idempotent", remReplay.to === rem.to && remReplay.outstanding === rem.outstanding);

// customer with no outstanding → 409
let noBalance = false;
const paidOnly = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Paid Guy", email: "p@x.example", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c3" });
try { await call("receivables.sendReminder", { customerId: paidOnly.publicId, clientMutationId: "r2" }); }
catch (e: any) { noBalance = /no outstanding balance/.test(e.message); }
check("reminder to zero-balance customer → 409", noBalance);

// reminder without email + no override → 400
let noEmail = false;
try { await call("receivables.sendReminder", { customerId: beta.publicId, clientMutationId: "r3" }); }
catch (e: any) { noEmail = /valid recipient/.test(e.message); }
check("reminder without email → 400", noEmail);
const remBeta = await call("receivables.sendReminder", { customerId: beta.publicId, to: "beta@x.example", clientMutationId: "r4" });
check("reminder with override email works", remBeta.to === "beta@x.example" && remBeta.outstanding === 80);

// ── cleanup ──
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
