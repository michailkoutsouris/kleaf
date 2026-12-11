// Parity fixture ported from scripts/accountant-export-test.ts: the accountant
// export (sales journal, expenses journal, tax summary and staff hours) for a
// period, read from a fresh business file through the local service's
// dispatch. The script's raw SQL seeds the documents and purchases here too.
// The window writes the CSV files from these rows (src/features/invoicing/accountant-export.ts).
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, changeSettings } from "./helpers";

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
        `INSERT INTO invoices (id, created_at, public_id, source_type, source_public_id, source_sale_public_id,
           document_number, cancelled_at, document_kind, mydata_doc_type, language, issue_date, currency,
           issuer_snapshot, customer_snapshot, line_items, totals, labels)
         VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, ?, '1.1', 'el', ?, ?, '{}', ?, ?, ?, '{}')`,
        crypto.randomUUID(), now, publicId, publicId, extras.saleId ?? null,
        extras.draft ? null : publicId.replace("INV-", "A-"), extras.cancelledAt ?? null, kind, date, extras.currency ?? "EUR",
        JSON.stringify({ name: "Πελάτης ΑΕ", taxId: "123456789" }),
        JSON.stringify(lines.map((l) => ({
          vatRate: l.rate, netAmount: l.net, vatAmount: l.vat, grossAmount: l.net + l.vat, taxGroupId: `vat-${l.rate}`,
          taxes: [{ code: `vat-${l.rate}`, label: { en: `VAT ${l.rate}%` }, rate: l.rate, kind: "standard", note: {}, applyOnTop: false, amount: l.vat }],
        }))),
        JSON.stringify({ netAmount: sum((l) => l.net), vatAmount: sum((l) => l.vat), grossAmount: sum((l) => l.net + l.vat) }),
      );
    },
    supplier(publicId: string, companyName: string, taxId: string) {
      db.run(
        "INSERT INTO inventory_suppliers (id, created_at, public_id, company_name, tax_id) VALUES (?, ?, ?, ?, ?)",
        crypto.randomUUID(), now, publicId, companyName, taxId,
      );
    },
    purchaseOrder(publicId: string, date: string, subtotal: number, tax: number, extras: { status?: string; currency?: string | null } = {}) {
      db.run(
        `INSERT INTO purchase_orders (id, created_at, public_id, supplier_id, status, order_date, subtotal, tax_amount,
           total_amount, payment_status, currency)
         VALUES (?, ?, ?, 'SUP-ACT00001', ?, ?, ?, ?, ?, 'paid', ?)`,
        crypto.randomUUID(), now, publicId, extras.status ?? "received", date, subtotal, tax, subtotal + tax,
        extras.currency === undefined ? "EUR" : extras.currency,
      );
    },
  };
}

/** The script's June: an invoice at 24% and 13%, a receipt, a credit note, a cancelled invoice, a delivery note, a July invoice, a draft; one supplier's orders. */
async function scriptPeriod() {
  const file = await freshBusinessFile();
  await changeSettings(file.service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });
  const seed = await seeder(file.path);
  seed.invoice("INV-ACT00001", "invoice", "2026-06-05", [{ rate: 24, net: 100, vat: 24 }, { rate: 13, net: 50, vat: 6.5 }]);
  seed.invoice("INV-ACT00002", "receipt", "2026-06-10", [{ rate: 24, net: 40, vat: 9.6 }]);
  seed.invoice("INV-ACT00003", "credit_note", "2026-06-15", [{ rate: 24, net: 20, vat: 4.8 }]);
  seed.invoice("INV-ACT00004", "invoice", "2026-06-20", [{ rate: 24, net: 999, vat: 239.76 }], { cancelledAt: Date.now() });
  seed.invoice("INV-ACT00005", "delivery_note", "2026-06-21", [{ rate: 0, net: 0, vat: 0 }]);
  seed.invoice("INV-ACT00006", "invoice", "2026-07-05", [{ rate: 24, net: 77, vat: 18.48 }]);
  seed.invoice("INV-ACT00007", "invoice", "2026-06-25", [{ rate: 24, net: 10, vat: 2.4 }], { draft: true });
  seed.supplier("SUP-ACT00001", "Προμηθευτής ΕΠΕ", "987654321");
  seed.purchaseOrder("POR-ACT00001", "2026-06-08", 200, 48);
  seed.purchaseOrder("POR-ACT00002", "2026-06-18", 100, 24, { status: "cancelled" });
  seed.purchaseOrder("POR-ACT00003", "2026-07-02", 500, 120);
  return { ...file, seed };
}

/**
 * Three June sales at 24% on tax-excluded prices, saved and issued through dispatch:
 * a business customer's (2 × 100, invoiced), an individual's (1 × 30, a receipt) and
 * a walk-in's (1 × 50, no business document).
 */
async function salesPeriod() {
  const file = await freshBusinessFile();
  const { service } = file;
  await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });
  await changeSettings(service, "settings.updateCountrySettings", {
    pricesIncludeTax: false,
    taxCodes: [{ id: "vat-24", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
    taxGroups: [{ id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] }],
    defaultTaxGroup: "vat-24",
  });
  await mutate(service, "businessProfile.saveBusinessProfile", { companyName: "Test Co", street: "Ermou", streetNumber: "1", city: "Athens", postalCode: "10563" });
  await mutate(service, "locations.upsertLocation", { name: "Shop", type: "store" });
  const business = await mutate(service, "customers.upsertCustomer", { customerType: "business", fullName: "Acme LLC", companyName: "Acme LLC", taxId: "094014298", country: "GRC" });
  const individual = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane Roe", country: "GRC" });
  const item = await mutate(service, "catalog.upsertCatalogItem", { customName: "Consulting", defaultPrice: 100, unitLabel: "hour", itemType: "service", manualTemplate: { templateName: "Consulting" } });
  const sale = (id: string, date: string, customerId: string | undefined, quantity: number, unitPrice: number) =>
    mutate(service, "customerSales.upsertCustomerSale", {
      id, ...(customerId ? { customerId } : {}), date, paymentMethod: "cash", items: [{ catalogItemId: item.id, quantity, unitPrice }],
    });
  await sale("SAL-FIS00001", "2026-06-03", business.publicId, 2, 100);
  await sale("SAL-FIS00002", "2026-06-04", individual.publicId, 1, 30);
  await sale("SAL-FIS00003", "2026-06-05", undefined, 1, 50);
  const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-FIS00001" });
  const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-FIS00002" });
  return { ...file, invoice, receipt };
}

const record = (service: LocalService, cover: { saleId?: string; invoiceId?: string }, channel: string, documentNumber: string, authorityMark: string) =>
  mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...cover, channel, documentNumber, authorityMark });

describe("recorded fiscal documents in the sales journal", () => {
  it("carry each one's channel, number and authority mark on the sale or document they cover", async () => {
    const { service, invoice, receipt } = await salesPeriod();
    await record(service, { invoiceId: invoice.id }, "provider", "ΤΔΑ-0101", "400001234567890");
    await record(service, { saleId: "SAL-FIS00002" }, "authority_app", "ΑΛΠ-1042", "400001234567891");
    await record(service, { saleId: "SAL-FIS00003" }, "fiscal_device", "Z-0007/118", "400001234567892");

    const exp = await call(service, "accountant.getExport", JUNE);

    expect(exp.salesRows.map((r: any) => [r.kind, r.documentNumber, r.fiscalDocuments])).toEqual([
      ["invoice", invoice.documentNumber, [{ channel: "provider", documentNumber: "ΤΔΑ-0101", authorityMark: "400001234567890" }]],
      // Recorded against the sale, it is the record of the receipt issued for that sale.
      ["receipt", receipt.documentNumber, [{ channel: "authority_app", documentNumber: "ΑΛΠ-1042", authorityMark: "400001234567891" }]],
      // A sale with no business document is in the journal by its recorded fiscal document.
      ["sale", "SAL-FIS00003", [{ channel: "fiscal_device", documentNumber: "Z-0007/118", authorityMark: "400001234567892" }]],
    ]);
    expect(exp.salesRows[2]).toMatchObject({
      issueDate: "2026-06-05",
      customerName: "Walk-in customer",
      vatBreakdown: { "vat-24@24": { net: 50, vat: 12 } },
      netAmount: 50,
      vatAmount: 12,
      grossAmount: 62,
      currency: "EUR",
    });
    // 200 + 30 + 50 net, 48 + 7.2 + 12 tax.
    expect(exp.taxSummary).toEqual([
      expect.objectContaining({
        currency: "EUR",
        sales: [{ key: "vat-24@24", label: { en: "VAT 24%" }, rate: 24, kind: "standard", net: 280, vat: 67.2 }],
        salesTotals: { net: 280, vat: 67.2, gross: 347.2 },
      }),
    ]);
  });
});

describe("the accountant export's taxes", () => {
  it("are one column per tax code, so compound taxes stay apart and exempt, reverse-charge and zero-rated sales are told apart (SPE-15)", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "CAD" });
    const code = (id: string, label: string, rate: number, kind = "standard") =>
      ({ id, label: { en: label }, rate, kind, note: {}, applyOnTop: false });
    await changeSettings(service, "settings.updateCountrySettings", {
      pricesIncludeTax: false,
      taxCodes: [code("gst", "GST", 5), code("pst", "PST", 7), code("exempt", "Exempt", 0, "exempt"), code("rc", "Reverse charge", 0, "reverse-charge"), code("zero", "Zero", 0, "zero")],
      taxGroups: [
        { id: "gst-pst", label: { en: "GST + PST" }, codes: ["gst", "pst"] },
        { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] },
        { id: "rc", label: { en: "Reverse charge" }, codes: ["rc"] },
        { id: "zero", label: { en: "Zero" }, codes: ["zero"] },
      ],
      defaultTaxGroup: "gst-pst",
    });
    await mutate(service, "businessProfile.saveBusinessProfile", { companyName: "Test Co", street: "Main", streetNumber: "1", city: "Vancouver", postalCode: "V5K" });
    await mutate(service, "locations.upsertLocation", { name: "Shop", type: "store" });
    const customer = await mutate(service, "customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme", country: "CAN" });
    const item = await mutate(service, "catalog.upsertCatalogItem", { customName: "Work", itemType: "service", manualTemplate: { templateName: "Work" } });
    const sell = async (id: string, taxGroupId: string) => {
      await mutate(service, "customerSales.upsertCustomerSale", {
        id, customerId: customer.publicId, date: "2026-06-03", paymentMethod: "cash",
        items: [{ catalogItemId: item.id, quantity: 1, unitPrice: 100, taxGroupId }],
      });
      await mutate(service, "invoices.createCustomerSaleInvoice", { id });
    };
    await sell("SAL-TAX00001", "gst-pst");
    await sell("SAL-TAX00002", "exempt");
    await sell("SAL-TAX00003", "rc");
    await sell("SAL-TAX00004", "zero");

    const exp = await call(service, "accountant.getExport", JUNE);
    expect(exp.salesRows.map((r: any) => r.vatBreakdown)).toEqual([
      { "gst@5": { net: 100, vat: 5 }, "pst@7": { net: 100, vat: 7 } },
      { "exempt@0": { net: 100, vat: 0 } },
      { "rc@0": { net: 100, vat: 0 } },
      { "zero@0": { net: 100, vat: 0 } },
    ]);
    expect(exp.taxSummary[0].sales.map(({ key, label, kind, net, vat }: any) => [key, label.en, kind, net, vat])).toEqual([
      ["pst@7", "PST", "standard", 100, 7],
      ["gst@5", "GST", "standard", 100, 5],
      ["exempt@0", "Exempt", "exempt", 100, 0],
      ["rc@0", "Reverse charge", "reverse-charge", 100, 0],
      ["zero@0", "Zero", "zero", 100, 0],
    ]);
    expect(exp.taxSummary[0].salesTotals).toEqual({ net: 400, vat: 12, gross: 412 });
  });
});

describe("the accountant export", () => {
  it("journals a period's issued documents and purchases, as the script did on Postgres", async () => {
    const { service } = await scriptPeriod();

    const exp = await call(service, "accountant.getExport", JUNE);

    // The cancelled invoice, the delivery note, July's invoice and the unissued draft stay out.
    expect(exp.salesRows.map((r: any) => r.documentNumber)).toEqual(["A-ACT00001", "A-ACT00002", "A-ACT00003"]);
    const [invoice, , credit] = exp.salesRows;
    expect(invoice.vatBreakdown).toEqual({ "vat-24@24": { net: 100, vat: 24 }, "vat-13@13": { net: 50, vat: 6.5 } });
    expect(invoice).toMatchObject({ customerName: "Πελάτης ΑΕ", customerTaxId: "123456789", currency: "EUR" });
    expect(credit).toMatchObject({ kind: "credit_note", netAmount: -20, vatAmount: -4.8, grossAmount: -24.8 });

    const [eur] = exp.taxSummary;
    // Net 100 + 50 + 40 − 20; tax 24 + 6.5 + 9.6 − 4.8.
    expect(eur.salesTotals).toEqual({ net: 170, vat: 35.3, gross: 205.3 });
    // Each tax code is its own column, net and tax summed across the documents.
    expect(eur.sales.find((s: any) => s.rate === 24)).toEqual({ key: "vat-24@24", label: { en: "VAT 24%" }, rate: 24, kind: "standard", net: 120, vat: 28.8 });
    expect(exp.expenseRows).toEqual([
      expect.objectContaining({ reference: "POR-ACT00001", supplierName: "Προμηθευτής ΕΠΕ", supplierTaxId: "987654321", currency: "EUR" }),
    ]);
    expect(eur.purchases).toEqual({ net: 200, vat: 48, total: 248, count: 1 });
  });

  it("carries no column derived from the app's own tax-authority transmission, and no recorded fiscal document where none is", async () => {
    const { service } = await scriptPeriod();

    const exp = await call(service, "accountant.getExport", JUNE);

    // The seeded documents still hold a document-type code ('1.1'), which the export never reads.
    expect(JSON.stringify(exp)).not.toMatch(/mydata|"1\.1"/i);
    expect(exp.salesRows.map((r: any) => r.fiscalDocuments)).toEqual([[], [], []]);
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
