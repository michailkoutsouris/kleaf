// Direct handler test for the accountant export bridge (Tier 2 #1).
//   DATABASE_URL=... bun scripts/accountant-export-test.ts
import { getDb, getSql, createPool } from "../src/db/client";
import {
  accountantHandlers,
  expensesCsv,
  salesCsv,
  vatSummaryCsv,
} from "../src/routes/accountant";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env; // no RESEND key → email skips
const db = getDb(env);
const sql = getSql(env);
const pool = createPool(env);
const orgId = `acc-org-${Date.now()}`;
const session = { userId: "u-acc", organizationId: orgId, role: "owner", user: { id: "u-acc", email: "a@test" } };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  accountantHandlers[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── seed fiscal documents directly (export is read-only) ────────────────────
const now = Date.now();
const mkInvoice = (publicId: string, kind: string, date: string, lines: Array<{ rate: number; net: number; vat: number }>, extras: Record<string, unknown> = {}) =>
  sql`INSERT INTO invoices (id, organization_id, public_id, source_type, source_public_id, document_kind, document_number,
      template, language, issue_date, currency, issuer_snapshot, customer_snapshot, line_items, totals, labels, created_at,
      mydata_doc_type, mydata_mark, cancelled_at)
    VALUES (${crypto.randomUUID()}, ${orgId}, ${publicId}, 'manual', ${publicId}, ${kind}, ${publicId.replace("INV-", "A-")},
      'vercel-light', 'el', ${date}, 'EUR', '{}'::jsonb,
      ${JSON.stringify({ name: "Πελάτης ΑΕ", taxId: "123456789" })}::jsonb,
      ${JSON.stringify(lines.map((l) => ({ vatRate: l.rate, netAmount: l.net, vatAmount: l.vat, grossAmount: l.net + l.vat })))}::jsonb,
      ${JSON.stringify({ netAmount: lines.reduce((s, l) => s + l.net, 0), vatAmount: lines.reduce((s, l) => s + l.vat, 0), grossAmount: lines.reduce((s, l) => s + l.net + l.vat, 0) })}::jsonb,
      '{}'::jsonb, ${now}, ${(extras.mydataDocType as string) ?? "1.1"}, ${(extras.mydataMark as string) ?? ""},
      ${(extras.cancelledAt as number) ?? null})`;

// June docs: normal invoice (24% + 13%), retail receipt, credit note, cancelled, delivery note, out-of-range July doc
await mkInvoice("INV-ACT00001", "sales_invoice", "2026-06-05", [{ rate: 24, net: 100, vat: 24 }, { rate: 13, net: 50, vat: 6.5 }]);
await mkInvoice("INV-ACT00002", "retail_receipt", "2026-06-10", [{ rate: 24, net: 40, vat: 9.6 }], { mydataDocType: "11.1" });
await mkInvoice("INV-ACT00003", "credit_note", "2026-06-15", [{ rate: 24, net: 20, vat: 4.8 }], { mydataDocType: "5.1" });
await mkInvoice("INV-ACT00004", "sales_invoice", "2026-06-20", [{ rate: 24, net: 999, vat: 239.76 }], { cancelledAt: now });
await mkInvoice("INV-ACT00005", "delivery_note", "2026-06-21", [{ rate: 0, net: 0, vat: 0 }], { mydataDocType: "9.3" });
await mkInvoice("INV-ACT00006", "sales_invoice", "2026-07-05", [{ rate: 24, net: 77, vat: 18.48 }]);

// supplier + POs (one cancelled, one out of range)
await sql`INSERT INTO inventory_suppliers (id, organization_id, public_id, company_name, tax_id, created_at)
  VALUES (${crypto.randomUUID()}, ${orgId}, 'SUP-ACT00001', 'Προμηθευτής ΕΠΕ', '987654321', ${now})`;
const mkPo = (publicId: string, date: string, subtotal: number, tax: number, status = "received") =>
  sql`INSERT INTO purchase_orders (id, organization_id, public_id, supplier_id, status, order_date, subtotal, tax_amount, total_amount, payment_status, created_at)
    VALUES (${crypto.randomUUID()}, ${orgId}, ${publicId}, 'SUP-ACT00001', ${status}, ${date}, ${subtotal}, ${tax}, ${subtotal + tax}, 'paid', ${now})`;
await mkPo("POR-ACT00001", "2026-06-08", 200, 48);
await mkPo("POR-ACT00002", "2026-06-18", 100, 24, "cancelled");
await mkPo("POR-ACT00003", "2026-07-02", 500, 120);

// ── getExport ────────────────────────────────────────────────────────────────
const exp = await call("accountant.getExport", { from: "2026-06-01", to: "2026-06-30" });
check("sales journal has 3 rows (cancelled + ΔΑ + July excluded)", exp.salesRows.length === 3, String(exp.salesRows.length));
const inv1 = exp.salesRows.find((r: any) => r.documentNumber === "A-ACT00001");
check("invoice breakdown per rate", inv1?.vatBreakdown["24"]?.net === 100 && inv1?.vatBreakdown["13"]?.vat === 6.5);
check("customer ΑΦΜ carried", inv1?.customerTaxId === "123456789");
const credit = exp.salesRows.find((r: any) => r.kind === "credit_note");
check("credit note NEGATIVE", credit?.netAmount === -20 && credit?.vatAmount === -4.8 && credit?.grossAmount === -24.8, JSON.stringify(credit));
check("sales totals net = 100+50+40−20 = 170", exp.vatSummary.salesTotals.net === 170, String(exp.vatSummary.salesTotals.net));
const r24 = exp.vatSummary.sales.find((s: any) => s.rate === 24);
check("VAT 24% = 24+9.6−4.8 = 28.8", r24?.vat === 28.8, String(r24?.vat));
check("expenses journal: 1 row (cancelled + July excluded)", exp.expenseRows.length === 1);
check("expense supplier resolved with ΑΦΜ", exp.expenseRows[0].supplierName === "Προμηθευτής ΕΠΕ" && exp.expenseRows[0].supplierTaxId === "987654321");
check("purchases input VAT = 48", exp.vatSummary.purchases.vat === 48);

// range validation
let badRange = false;
try { await call("accountant.getExport", { from: "2026-07-01", to: "2026-06-01" }); }
catch (e: any) { badRange = /must not be after/.test(e.message); }
check("inverted range rejected", badRange);

// ── CSV rendering (pure) ─────────────────────────────────────────────────────
const sCsv = salesCsv(exp.salesRows);
check("sales csv has dynamic rate columns", sCsv.includes("Net 24%") && sCsv.includes("VAT 13%"));
check("sales csv row count = rows + header", sCsv.split("\n").length === 4);
const eCsv = expensesCsv(exp.expenseRows);
check("expenses csv includes supplier", eCsv.includes("Προμηθευτής ΕΠΕ"));
const vCsv = vatSummaryCsv(exp.vatSummary);
check("vat summary includes balance line", vCsv.includes("VAT balance (output − input)"));

// ── emailExport (no key → skipped) ──────────────────────────────────────────
const mail = await call("accountant.emailExport", { from: "2026-06-01", to: "2026-06-30", recipient: "logistis@example.com", clientMutationId: "acc-mail-1" });
check("email skips gracefully (no key)", mail.status === "skipped" && mail.recipient === "logistis@example.com");
check("email result carries counts", mail.counts.sales === 3 && mail.counts.expenses === 1);
const replay = await call("accountant.emailExport", { from: "2026-06-01", to: "2026-06-30", recipient: "logistis@example.com", clientMutationId: "acc-mail-1" });
check("email replay is idempotent", replay.status === "skipped");

let badRecipient = false;
try { await call("accountant.emailExport", { from: "2026-06-01", to: "2026-06-30", recipient: "nope", clientMutationId: "acc-mail-2" }); }
catch (e: any) { badRecipient = /valid recipient/.test(e.message); }
check("invalid recipient rejected", badRecipient);

// ── cleanup ──
await sql`DELETE FROM invoices WHERE organization_id = ${orgId}`;
await sql`DELETE FROM purchase_orders WHERE organization_id = ${orgId}`;
await sql`DELETE FROM inventory_suppliers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
