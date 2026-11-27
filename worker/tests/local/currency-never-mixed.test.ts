// Currency never mixed (spec, Seam 1). A business file has one business
// currency, an ISO 4217 code in its settings, and nothing the local service
// saves invents another one. The accountant export's totals are one per
// currency; the report builder's case (documents in two currencies get one
// total each) joins this suite with "Report builder on SQLite".
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, PASSPHRASE } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const currencyOf = async (service: LocalService) => (await call(service, "settings.getSettings")).currency;

describe("the business currency", () => {
  it("is not chosen on a new business file, and saving other settings never invents one", async () => {
    const { service, path } = await freshBusinessFile();
    expect(await currencyOf(service)).toBeNull();

    await mutate(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });

    expect(await currencyOf(service)).toBeNull();
    expect((await inspect(path)).all("SELECT currency FROM settings")).toEqual([{ currency: null }]);
  });

  it("is one ISO 4217 code, changed through dispatch and kept across lock and unlock", async () => {
    const { service, path } = await freshBusinessFile();

    expect(await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "gbp" })).toMatchObject({
      currency: "GBP",
    });
    await service.lock();
    await service.open(path);
    await service.unlock({ passphrase: PASSPHRASE });

    expect(await currencyOf(service)).toBe("GBP");
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "SEK" });
    expect(await currencyOf(service)).toBe("SEK");
  });

  it.each(["XYZ", "EURO", "€", ""])("refuses %j and keeps the stored currency", async (currency) => {
    const { service } = await freshBusinessFile();
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "PLN" });

    await expect(mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(await currencyOf(service)).toBe("PLN");
  });

  it("stays as it is when the general settings are saved without one", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "HUF" });

    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 250 });

    expect(await call(service, "settings.getSettings")).toMatchObject({ baseRegisterAmount: 250, currency: "HUF" });
  });
});

// Cases whose module is not on the local service yet (#1, Seam 1): they join this
// suite with the ticket that ports the module.
describe("totals never mix currencies", () => {
  it.todo("report builder: documents stored in two currencies get one total per currency (Report builder on SQLite, #37)");

  it("accountant export: sales, expense and tax-summary totals are one per currency", async () => {
    const { service, path } = await freshBusinessFile();
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "USD" });
    // Documents kept their own currency when the business currency changed; raw SQL stands in for that history.
    const db = await inspect(path, { writable: true });
    const doc = (id: string, kind: string, currency: string, net: number, vat: number) =>
      db.run(
        `INSERT INTO invoices (id, organization_id, created_at, public_id, source_type, source_public_id, document_number,
           document_kind, template, language, issue_date, currency, issuer_snapshot, customer_snapshot, line_items, totals, labels)
         VALUES (?, 'local', 0, ?, 'manual', ?, ?, ?, 'vercel_light', 'en', '2026-06-10', ?, '{}', '{}', ?, ?, '{}')`,
        crypto.randomUUID(), id, id, id, kind, currency,
        JSON.stringify([{ vatRate: 20, netAmount: net, vatAmount: vat, grossAmount: net + vat }]),
        JSON.stringify({ netAmount: net, vatAmount: vat, grossAmount: net + vat }),
      );
    doc("INV-CUR00001", "invoice", "EUR", 100, 20);
    doc("INV-CUR00002", "invoice", "USD", 300, 60);
    doc("INV-CUR00003", "credit_note", "USD", 50, 10);
    const order = (id: string, currency: string | null, subtotal: number, tax: number) =>
      db.run(
        `INSERT INTO purchase_orders (id, organization_id, created_at, public_id, supplier_id, status, order_date, subtotal,
           tax_amount, total_amount, currency)
         VALUES (?, 'local', 0, ?, 'SUP-CUR00001', 'received', '2026-06-12', ?, ?, ?, ?)`,
        crypto.randomUUID(), id, subtotal, tax, subtotal + tax, currency,
      );
    order("POR-CUR00001", "EUR", 40, 8);
    order("POR-CUR00002", null, 70, 14); // names no currency: the business currency's

    const exp = await call(service, "accountant.getExport", { from: "2026-06-01", to: "2026-06-30" });

    expect(exp.taxSummary).toEqual([
      {
        currency: "EUR",
        sales: [{ rate: 20, net: 100, vat: 20 }],
        salesTotals: { net: 100, vat: 20, gross: 120 },
        purchases: { net: 40, vat: 8, total: 48, count: 1 },
      },
      {
        currency: "USD",
        sales: [{ rate: 20, net: 250, vat: 50 }],
        salesTotals: { net: 250, vat: 50, gross: 300 },
        purchases: { net: 70, vat: 14, total: 84, count: 1 },
      },
    ]);
    expect(exp.salesRows.map((r: any) => [r.documentNumber, r.currency, r.grossAmount])).toEqual([
      ["INV-CUR00001", "EUR", 120],
      ["INV-CUR00002", "USD", 360],
      ["INV-CUR00003", "USD", -60],
    ]);
    expect(exp.expenseRows.map((r: any) => [r.reference, r.currency, r.totalAmount])).toEqual([
      ["POR-CUR00001", "EUR", 48],
      ["POR-CUR00002", "USD", 84],
    ]);
  });
});
