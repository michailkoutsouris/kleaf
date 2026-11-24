// Direct handler test for invoices (infra + customer-sale invoice + the Greek
// document set: per-kind series, myDATA doc types, credit notes).
//   DATABASE_URL=... bun scripts/invoices-test.ts
import { getDb, getSql } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { invoiceHandlers } from "../src/routes/invoices";
import { locationHandlers } from "../src/routes/locations";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const session = {
  userId: "u-inv", organizationId: `inv-org-${Date.now()}`, role: "owner",
  user: { id: "u-inv", email: "inv@test" },
};
const all = { ...customerHandlers, ...catalogHandlers, ...customerSaleHandlers, ...invoiceHandlers, ...locationHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// seed: one location (single → auto-inherited by catalog creates) + customers + service product + sale
await call("locations.upsertLocation", { name: "Test HQ", type: "warehouse", clientMutationId: "l-seed" });
const biz = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme LLC", companyName: "Acme LLC", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c-biz" });
const indiv = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Jane Roe", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c-ind" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Consulting", defaultPrice: 100, vatRate: 24, unitLabel: "ώρα", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Consulting" }, clientMutationId: "p-svc" });

await call("customerSales.upsertCustomerSale", {
  id: "SAL-INV00001", customerId: biz.publicId, date: "2026-03-01", paymentMethod: "transfer",
  items: [{ catalogItemId: svc.id, quantity: 2, unitPrice: 100 }], clientMutationId: "sale-biz", syncId: "SAL-INV00001",
});
await call("customerSales.upsertCustomerSale", {
  id: "SAL-INV00002", customerId: indiv.publicId, date: "2026-03-02", paymentMethod: "cash",
  items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 50 }], clientMutationId: "sale-ind", syncId: "SAL-INV00002",
});

// create invoice from business sale -> sales_invoice
const inv = await call("invoices.createCustomerSaleInvoice", { id: "SAL-INV00001", clientMutationId: "inv1", syncId: "INV-AAAA1111" });
check("invoice has INV id", /^INV-/.test(inv.id));
check("business -> sales_invoice", inv.documentKind === "sales_invoice", inv.documentKind);
check("total = 200", inv.totals?.grossAmount === 200, String(inv.totals?.grossAmount));
check("customer snapshot name", inv.customerSnapshot?.name === "Acme LLC");
check("default language el title", inv.labels?.title === "Τιμολόγιο Πώλησης", inv.labels?.title);
check("source linked to sale", inv.sourcePublicId === "SAL-INV00001");

// dedup by source: creating again returns the same invoice
const inv2 = await call("invoices.createCustomerSaleInvoice", { id: "SAL-INV00001", clientMutationId: "inv1-again" });
check("dedup by source (same id)", inv2.id === inv.id);

// individual sale -> retail_receipt
const inv3 = await call("invoices.createCustomerSaleInvoice", { id: "SAL-INV00002", clientMutationId: "inv3" });
check("individual -> retail_receipt", inv3.documentKind === "retail_receipt", inv3.documentKind);

// list + get
check("list has 2 invoices", (await call("invoices.listInvoices", {})).length === 2);
check("get returns invoice", (await call("invoices.getInvoice", { id: inv.id }))?.id === inv.id);

// ── Greek document set: per-kind series + myDATA doc types ──
check("business invoice series TIM", inv.series === "TIM" && inv.documentNumber === "TIM-00001", inv.documentNumber);
check("business invoice myDATA 1.1", inv.mydataDocType === "1.1", inv.mydataDocType);
check("retail receipt series ALP", inv3.series === "ALP" && inv3.documentNumber === "ALP-00001", inv3.documentNumber);
check("retail receipt myDATA 11.1", inv3.mydataDocType === "11.1", inv3.mydataDocType);
check("retail receipt el title", inv3.labels?.title === "Απόδειξη Λιανικής", inv3.labels?.title);

// ── credit note on the business invoice ──
const credit = await call("invoices.createCreditNote", { id: inv.id, clientMutationId: "cn-1" });
check("credit note series PT", credit.series === "PT" && credit.documentNumber === "PT-00001", credit.documentNumber);
check("credit note kind", credit.documentKind === "credit_note");
check("credit note myDATA 5.1 (associated)", credit.mydataDocType === "5.1", credit.mydataDocType);
check("credit note references original", credit.relatedInvoicePublicId === inv.publicId);
check("credit note mirrors totals", credit.totals?.grossAmount === 200, String(credit.totals?.grossAmount));
check("credit note copies customer snapshot", credit.customerSnapshot?.name === "Acme LLC");
check("credit note el title", credit.labels?.title === "Πιστωτικό Τιμολόγιο", credit.labels?.title);

// one active credit note per document (dedupe)
const creditAgain = await call("invoices.createCreditNote", { id: inv.id, clientMutationId: "cn-1b" });
check("credit note dedupe (same doc)", creditAgain.id === credit.id);

// crediting a credit note is rejected
let creditOfCredit = false;
try { await call("invoices.createCreditNote", { id: credit.id, clientMutationId: "cn-2" }); }
catch (e: any) { creditOfCredit = /cannot be credited/.test(e.message); }
check("credit note cannot be credited", creditOfCredit);

// ── retail credit note → myDATA 11.4 + retail title ──
const retailCredit = await call("invoices.createCreditNote", { id: inv3.id, clientMutationId: "cn-3" });
check("retail credit myDATA 11.4", retailCredit.mydataDocType === "11.4", retailCredit.mydataDocType);
check("retail credit title", retailCredit.labels?.title === "Πιστωτικό Λιανικής", retailCredit.labels?.title);
check("retail credit shares PT series", retailCredit.documentNumber === "PT-00002", retailCredit.documentNumber);

// ── delivery note (δελτίο αποστολής) from the business sale ──
const da = await call("invoices.createDeliveryNote", {
  id: "SAL-INV00001", vehiclePlate: "ABX-1234", purpose: "sale",
  dispatchDate: "2026-03-01", clientMutationId: "da-1",
});
check("delivery note series DA", da.series === "DA" && da.documentNumber === "DA-00001", da.documentNumber);
check("delivery note kind + myDATA 9.3", da.documentKind === "delivery_note" && da.mydataDocType === "9.3");
check("delivery note quantity-only lines", da.lineItems?.[0]?.quantity === 2 && da.lineItems?.[0]?.grossAmount === 0);
check("delivery note zero totals", da.totals?.grossAmount === 0);
check("delivery note transport data", da.deliveryDetails?.vehiclePlate === "ABX-1234" && da.deliveryDetails?.status === "issued");
check("delivery note unloading defaults from customer", typeof da.deliveryDetails?.unloadingAddress !== "undefined");
check("delivery note el title", da.labels?.title === "Δελτίο Αποστολής", da.labels?.title);

// one active ΔΑ per sale
const daAgain = await call("invoices.createDeliveryNote", { id: "SAL-INV00001", clientMutationId: "da-1b" });
check("delivery note dedupe per sale", daAgain.id === da.id);

// status lifecycle
const daTransit = await call("invoices.updateDeliveryStatus", { id: da.id, status: "in_transit", clientMutationId: "da-st1" });
check("status → in_transit", daTransit.deliveryDetails?.status === "in_transit");
const daDone = await call("invoices.updateDeliveryStatus", { id: da.id, status: "delivered", clientMutationId: "da-st2" });
check("status → delivered (+timestamp)", daDone.deliveryDetails?.status === "delivered" && typeof daDone.deliveryDetails?.deliveredAt === "number");

// delivery notes cannot be credited; status only on delivery notes
let daCreditBlocked = false;
try { await call("invoices.createCreditNote", { id: da.id, clientMutationId: "da-cn" }); }
catch (e: any) { daCreditBlocked = /cannot be credited/.test(e.message); }
check("delivery note cannot be credited", daCreditBlocked);
let statusOnInvoiceBlocked = false;
try { await call("invoices.updateDeliveryStatus", { id: inv3.id, status: "delivered", clientMutationId: "da-st3" }); }
catch (e: any) { statusOnInvoiceBlocked = /Only delivery notes/.test(e.message); }
check("delivery status rejected on non-ΔΑ", statusOnInvoiceBlocked);

// language switch el -> en
const en = await call("invoices.updateInvoiceLanguage", { id: inv.id, language: "en", clientMutationId: "inv-lang" });
check("language en", en.language === "en");
check("en title relabeled", en.labels?.title === "Sales Invoice", en.labels?.title);
check("metadata relabeled", (en.sourceMetadata?.[0]?.label) === "Sale ID", en.sourceMetadata?.[0]?.label);

// delete
check("delete ok", (await call("invoices.deleteInvoice", { id: inv.id, clientMutationId: "inv-del" })).success === true);
check("deleted gone", (await call("invoices.getInvoice", { id: inv.id })) === null);
check("list now 4 (retail + 2 credits + delivery note)", (await call("invoices.listInvoices", {})).length === 4);

// ── cleanup ──
const orgId = session.organizationId;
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
if (failed) process.exit(1);
