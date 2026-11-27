// Parity fixture ported from scripts/accountant-export-test.ts: the accountant
// export (sales journal, expenses journal, tax summary and staff hours) for a
// period, read from a fresh business file through the local service's
// dispatch. The script's raw SQL seeds the documents and purchases here too.
// The window writes the CSV files from these rows (src/lib/accountant-export.ts).
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const JUNE = { from: "2026-06-01", to: "2026-06-30" };

type Line = { rate: number; net: number; vat: number };

/** Raw SQL, like the script: issued documents, a supplier and purchase orders the export reads. */
async function seeder(path: string) {
  const db = await inspect(path, { writable: true });
  const now = Date.now();
  return {
    invoice(publicId: string, kind: string, date: string, lines: Line[], extras: { currency?: string; cancelledAt?: number; draft?: boolean; saleId?: string } = {}) {
      const sum = (pick: (l: Line) => number) => Math.round(lines.reduce((s, l) => s + pick(l), 0) * 100) / 100;
      db.run(
        `INSERT INTO invoices (id, organization_id, created_at, public_id, source_type, source_public_id, source_sale_public_id,
           document_number, cancelled_at, document_kind, mydata_doc_type, template, language, issue_date, currency,
           issuer_snapshot, customer_snapshot, line_items, totals, labels)
         VALUES (?, 'local', ?, ?, 'manual', ?, ?, ?, ?, ?, '1.1', 'vercel_light', 'el', ?, ?, '{}', ?, ?, ?, '{}')`,
        crypto.randomUUID(), now, publicId, publicId, extras.saleId ?? null,
        extras.draft ? null : publicId.replace("INV-", "A-"), extras.cancelledAt ?? null, kind, date, extras.currency ?? "EUR",
        JSON.stringify({ name: "Πελάτης ΑΕ", taxId: "123456789" }),
        JSON.stringify(lines.map((l) => ({ vatRate: l.rate, netAmount: l.net, vatAmount: l.vat, grossAmount: l.net + l.vat }))),
        JSON.stringify({ netAmount: sum((l) => l.net), vatAmount: sum((l) => l.vat), grossAmount: sum((l) => l.net + l.vat) }),
      );
    },
    supplier(publicId: string, companyName: string, taxId: string) {
      db.run(
        "INSERT INTO inventory_suppliers (id, organization_id, created_at, public_id, company_name, tax_id) VALUES (?, 'local', ?, ?, ?, ?)",
        crypto.randomUUID(), now, publicId, companyName, taxId,
      );
    },
    purchaseOrder(publicId: string, date: string, subtotal: number, tax: number, extras: { status?: string; currency?: string | null } = {}) {
      db.run(
        `INSERT INTO purchase_orders (id, organization_id, created_at, public_id, supplier_id, status, order_date, subtotal, tax_amount,
           total_amount, payment_status, currency)
         VALUES (?, 'local', ?, ?, 'SUP-ACT00001', ?, ?, ?, ?, ?, 'paid', ?)`,
        crypto.randomUUID(), now, publicId, extras.status ?? "received", date, subtotal, tax, subtotal + tax,
        extras.currency === undefined ? "EUR" : extras.currency,
      );
    },
  };
}

/** The script's June: an invoice at 24% and 13%, a receipt, a credit note, a cancelled invoice, a delivery note, a July invoice; one supplier's orders. */
async function scriptPeriod() {
  const file = await freshBusinessFile();
  await mutate(file.service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });
  const seed = await seeder(file.path);
  seed.invoice("INV-ACT00001", "invoice", "2026-06-05", [{ rate: 24, net: 100, vat: 24 }, { rate: 13, net: 50, vat: 6.5 }]);
  seed.invoice("INV-ACT00002", "receipt", "2026-06-10", [{ rate: 24, net: 40, vat: 9.6 }]);
  seed.invoice("INV-ACT00003", "credit_note", "2026-06-15", [{ rate: 24, net: 20, vat: 4.8 }]);
  seed.invoice("INV-ACT00004", "invoice", "2026-06-20", [{ rate: 24, net: 999, vat: 239.76 }], { cancelledAt: Date.now() });
  seed.invoice("INV-ACT00005", "delivery_note", "2026-06-21", [{ rate: 0, net: 0, vat: 0 }]);
  seed.invoice("INV-ACT00006", "invoice", "2026-07-05", [{ rate: 24, net: 77, vat: 18.48 }]);
  seed.supplier("SUP-ACT00001", "Προμηθευτής ΕΠΕ", "987654321");
  seed.purchaseOrder("POR-ACT00001", "2026-06-08", 200, 48);
  seed.purchaseOrder("POR-ACT00002", "2026-06-18", 100, 24, { status: "cancelled" });
  seed.purchaseOrder("POR-ACT00003", "2026-07-02", 500, 120);
  return { ...file, seed };
}

describe("the accountant export", () => {
  it("journals a period's issued documents and purchases, as the script did on Postgres", async () => {
    const { service } = await scriptPeriod();

    const exp = await call(service, "accountant.getExport", JUNE);

    // The cancelled invoice, the delivery note and July's invoice stay out.
    expect(exp.salesRows.map((r: any) => r.documentNumber)).toEqual(["A-ACT00001", "A-ACT00002", "A-ACT00003"]);
    const [invoice, , credit] = exp.salesRows;
    expect(invoice.vatBreakdown).toEqual({ "24": { net: 100, vat: 24 }, "13": { net: 50, vat: 6.5 } });
    expect(invoice).toMatchObject({ customerName: "Πελάτης ΑΕ", customerTaxId: "123456789", currency: "EUR" });
    expect(credit).toMatchObject({ kind: "credit_note", netAmount: -20, vatAmount: -4.8, grossAmount: -24.8 });

    const [eur] = exp.taxSummary;
    // Net 100 + 50 + 40 − 20; tax 24 + 6.5 + 9.6 − 4.8.
    expect(eur.salesTotals).toEqual({ net: 170, vat: 35.3, gross: 205.3 });
    expect(eur.sales.find((s: any) => s.rate === 24)).toEqual({ rate: 24, net: 120, vat: 28.8 });
    expect(exp.expenseRows).toEqual([
      expect.objectContaining({ reference: "POR-ACT00001", supplierName: "Προμηθευτής ΕΠΕ", supplierTaxId: "987654321", currency: "EUR" }),
    ]);
    expect(eur.purchases).toEqual({ net: 200, vat: 48, total: 248, count: 1 });
  });

  it("is never emailed: the window saves the files, and nothing leaves the computer", async () => {
    const { service } = await freshBusinessFile();

    await expect(
      mutate(service, "accountant.emailExport", { ...JUNE, recipient: "logistis@example.com" }),
    ).rejects.toMatchObject({ code: "RPC_NOT_FOUND" });
  });

  it("refuses a period that ends before it starts", async () => {
    const { service } = await freshBusinessFile();

    await expect(call(service, "accountant.getExport", { from: "2026-07-01", to: "2026-06-01" })).rejects.toMatchObject({
      message: expect.stringMatching(/must not be after/),
    });
  });
});
