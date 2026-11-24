// Direct handler test for the myDATA transmission layer (P2), using the mock
// adapter (MYDATA_MOCK) — no HTTP leaves the machine.
//   DATABASE_URL=... bun scripts/mydata-test.ts
import { getDb, getSql } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { invoiceHandlers } from "../src/routes/invoices";
import { locationHandlers } from "../src/routes/locations";
import { mydataHandlers } from "../src/routes/mydata";
import {
  buildInvoicesDocXml,
  vatCategoryForRate,
} from "../src/lib/mydata";
import type { Env } from "../src/types";

const env = {
  DATABASE_URL: process.env.DATABASE_URL,
  MYDATA_ENABLED: "true",
  MYDATA_MOCK: "true",
} as Env;
const db = getDb(env);
const sql = getSql(env);
const orgId = `myd-org-${Date.now()}`;
const owner = { userId: "u-myd", organizationId: orgId, role: "owner", user: { id: "u-myd", email: "myd@test" } };
const editor = { ...owner, role: "editor" };
const viewer = { ...owner, role: "viewer" };
const all = { ...customerHandlers, ...catalogHandlers, ...customerSaleHandlers, ...invoiceHandlers, ...locationHandlers, ...mydataHandlers };
const call = (name: string, args: Record<string, unknown>, session = owner): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectError = async (label: string, pattern: RegExp, fn: () => Promise<unknown>) => {
  try { await fn(); check(label, false, "no error thrown"); }
  catch (e: any) { check(label, pattern.test(e.message), e.message); }
};

// ── pure mapping checks ──
check("vat 24 → cat 1", vatCategoryForRate(24) === 1);
check("vat 13 → cat 2", vatCategoryForRate(13) === 2);
check("vat 0 → cat 7 (exempt)", vatCategoryForRate(0) === 7);
const xml = buildInvoicesDocXml({
  issuerVatNumber: "123456789", counterpartVatNumber: "987654321",
  series: "TIM", sequenceNumber: 1, issueDate: "2026-07-01", docType: "1.1",
  currency: "EUR", lines: [{ netAmount: 100, vatAmount: 24, vatRate: 24 }],
  totals: { netAmount: 100, vatAmount: 24, grossAmount: 124 }, paymentMethod: "transfer",
});
check("xml has invoiceType", xml.includes("<invoiceType>1.1</invoiceType>"));
check("xml has counterpart", xml.includes("<vatNumber>987654321</vatNumber>"));
check("xml has E3 classification", xml.includes("E3_561_001") && xml.includes("category1_1"));
const retailXml = buildInvoicesDocXml({
  issuerVatNumber: "123456789", series: "ALP", sequenceNumber: 1,
  issueDate: "2026-07-01", docType: "11.1", currency: "EUR",
  lines: [{ netAmount: 10, vatAmount: 2.4, vatRate: 24 }],
  totals: { netAmount: 10, vatAmount: 2.4, grossAmount: 12.4 },
});
check("retail xml has NO counterpart", !retailXml.includes("<counterpart>"));
check("retail xml classifies E3_561_003", retailXml.includes("E3_561_003"));
const deliveryXml = buildInvoicesDocXml({
  issuerVatNumber: "123456789", counterpartVatNumber: "987654321",
  series: "DA", sequenceNumber: 1, issueDate: "2026-07-01", docType: "9.3",
  currency: "EUR", lines: [{ netAmount: 0, vatAmount: 0, vatRate: 0, quantity: 3 }],
  totals: { netAmount: 0, vatAmount: 0, grossAmount: 0 },
  movePurpose: 1, dispatchDate: "2026-07-01", vehicleNumber: "ABC-1234",
});
check("delivery xml: movePurpose + vehicle", deliveryXml.includes("<movePurpose>1</movePurpose>") && deliveryXml.includes("<vehicleNumber>ABC-1234</vehicleNumber>"));
check("delivery xml: quantity line, vatCategory 8", deliveryXml.includes("<quantity>3</quantity>") && deliveryXml.includes("<vatCategory>8</vatCategory>"));
check("delivery xml: NO classifications, NO payments", !deliveryXml.includes("incomeClassification") && !deliveryXml.includes("paymentMethods"));
check("delivery xml: keeps B2B counterpart", deliveryXml.includes("<vatNumber>987654321</vatNumber>"));

// ── seed: location + customer + sale + invoice + credit note ──
await call("locations.upsertLocation", { name: "HQ", type: "warehouse", clientMutationId: "l1" });
const biz = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme", taxId: "123456789", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Work", defaultPrice: 100, vatRate: 24, unitLabel: "h", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Work" }, clientMutationId: "p1" });
await call("customerSales.upsertCustomerSale", { id: "SAL-MYD00001", customerId: biz.publicId, date: "2026-07-01", paymentMethod: "transfer", items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 100 }], clientMutationId: "s1", syncId: "SAL-MYD00001" });
const inv = await call("invoices.createCustomerSaleInvoice", { id: "SAL-MYD00001", clientMutationId: "i1" });
const credit = await call("invoices.createCreditNote", { id: inv.id, clientMutationId: "cn1" });
// The throwaway org has no Better Auth organization row, so its issuer
// snapshot lacks an ΑΦΜ — patch it the way a configured org would have it.
await sql`UPDATE invoices SET issuer_snapshot = issuer_snapshot::jsonb || '{"taxId":"123456789"}'::jsonb WHERE organization_id = ${orgId}`;

// ── settings / credentials ──
const s0 = await call("mydata.getSettings", {});
check("settings: enabled, unconfigured", s0.enabled === true && s0.configured === false);
await expectError("viewer cannot save credentials", /Owner or admin/, () =>
  call("mydata.saveCredentials", { aadeUserId: "user1", subscriptionKey: "supersecretkey1", environment: "sandbox", clientMutationId: "cr-v" }, viewer));
const saved = await call("mydata.saveCredentials", { aadeUserId: "user1", subscriptionKey: "supersecretkey1", environment: "sandbox", clientMutationId: "cr1" });
check("credentials masked in save result", saved.subscriptionKeyMasked === "••••key1", saved.subscriptionKeyMasked);
const s1 = await call("mydata.getSettings", {});
check("settings: configured + masked", s1.configured === true && s1.subscriptionKeyMasked === "••••key1" && !JSON.stringify(s1).includes("supersecretkey1"));

// ── credit note before original → 409 ──
await expectError("credit before original → 409", /credited document first/, () =>
  call("mydata.submitInvoice", { id: credit.id, clientMutationId: "sub-cn-early" }, editor));

// ── submit original (editor may submit) ──
const sub = await call("mydata.submitInvoice", { id: inv.id, clientMutationId: "sub1" }, editor);
check("submit → mark", sub.status === "submitted" && /^4000019/.test(sub.mark), sub.mark);
check("submit → qrUrl", typeof sub.qrUrl === "string" && sub.qrUrl.includes(sub.mark));
const sub2 = await call("mydata.submitInvoice", { id: inv.id, clientMutationId: "sub1-again" }, editor);
check("re-submit idempotent (same mark)", sub2.mark === sub.mark);

// invoice row carries the state
const invAfter = await call("invoices.getInvoice", { id: inv.id });
check("invoice row: submitted + mark", invAfter.mydataStatus === "submitted" && invAfter.mydataMark === sub.mark);

// ── credit note now transmits with correlation ──
const subCredit = await call("mydata.submitInvoice", { id: credit.id, clientMutationId: "sub-cn" }, editor);
check("credit note submitted", subCredit.status === "submitted" && Boolean(subCredit.mark));

// ── delete blocked while registered ──
await expectError("delete of registered doc → 409", /registered with myDATA/, () =>
  call("invoices.deleteInvoice", { id: inv.id, clientMutationId: "del1" }));

// ── cancel (owner/admin only) ──
await expectError("editor cannot cancel", /Owner or admin/, () =>
  call("mydata.cancelInvoice", { id: inv.id, clientMutationId: "can-e" }, editor));
const cancelled = await call("mydata.cancelInvoice", { id: inv.id, clientMutationId: "can1" });
check("cancel → cancelled", cancelled.status === "cancelled");
const invCancelled = await call("invoices.getInvoice", { id: inv.id });
check("invoice row: cancelled status", invCancelled.mydataStatus === "cancelled");
check("delete allowed after cancel", (await call("invoices.deleteInvoice", { id: inv.id, clientMutationId: "del2" })).success === true);

// ── transmission audit ──
const txs = await call("mydata.listTransmissions", { id: inv.publicId ?? inv.id });
check("audit has send + cancel rows", txs.length >= 2 && txs.some((t: any) => t.direction === "send") && txs.some((t: any) => t.direction === "cancel"));

// ── kill switch ──
const offEnv = { ...env, MYDATA_ENABLED: "false" } as Env;
try {
  await mydataHandlers["mydata.submitInvoice"]({ db, env: offEnv, auth: null as never, headers: new Headers(), session: editor, args: { id: credit.id, clientMutationId: "sub-off" } });
  check("kill switch blocks submit", false);
} catch (e: any) { check("kill switch blocks submit", /not enabled/.test(e.message), e.message); }

// ── cleanup ──
await sql`DELETE FROM invoices WHERE organization_id = ${orgId}`;
await sql`DELETE FROM invoice_sequences WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mydata_credentials WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mydata_transmissions WHERE organization_id = ${orgId}`;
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
