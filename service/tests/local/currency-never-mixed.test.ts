// Currency never mixed (spec, Seam 1). A business file has one business
// currency, an ISO 4217 code in its settings, and nothing the local service
// saves invents another one. The accountant export's totals and the report
// builder's are one per currency: amounts in two currencies are never added.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { call, mutate, freshBusinessFile, inspect, PASSPHRASE, changeSettings, addLocation, invoiceSource } from "./helpers";

const currencyOf = async (service: LocalService) => (await call(service, "settings.getSettings")).currency;

describe("the business currency", () => {
  it("is the one setup chose, and saving other settings never changes it", async () => {
    const { service, path } = await freshBusinessFile({}, { country: "OTHER", currency: "NOK" });
    expect(await currencyOf(service)).toBe("NOK");

    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });

    expect(await currencyOf(service)).toBe("NOK");
    expect((await inspect(path)).all("SELECT json_extract(data, '$.general.currency') AS currency FROM settings")).toEqual([{ currency: "NOK" }]);
  });

  it("is one ISO 4217 code, changed through dispatch and kept across lock and unlock", async () => {
    const { service, path } = await freshBusinessFile();

    expect(await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "gbp" })).toMatchObject({
      currency: "GBP",
    });
    await service.lock();
    await service.open(path);
    await service.unlock({ passphrase: PASSPHRASE });

    expect(await currencyOf(service)).toBe("GBP");
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "SEK" });
    expect(await currencyOf(service)).toBe("SEK");
  });

  it.each(["XYZ", "EURO", "€", ""])("refuses %j and keeps the stored currency", async (currency) => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "PLN" });

    await expect(changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(await currencyOf(service)).toBe("PLN");
  });

  it("stays as it is when the general settings are saved without one", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "HUF" });

    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 250 });

    expect(await call(service, "settings.getSettings")).toMatchObject({ baseRegisterAmount: 250, currency: "HUF" });
  });
});

describe("totals never mix currencies", () => {
  it("report builder: documents stored in two currencies get one total per currency", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "USD" });
    // Documents kept their own currency when the business currency changed; raw SQL stands in for that history.
    const db = await inspect(path, { writable: true });
    const doc = (id: string, currency: string, gross: number) =>
      db.run(
        `INSERT INTO invoices (id, created_at, updated_at, public_id, source_type, source_id, document_number,
           document_kind, language, issue_date, currency, issuer_snapshot, customer_snapshot, line_items, totals, labels)
         VALUES (?, 0, 0, ?, 'manual', ?, ?, 'invoice', 'en', '2026-06-10', ?, '{}', '{}', '[]', ?, '{}')`,
        crypto.randomUUID(), id, id, id, currency, JSON.stringify({ netAmount: gross, vatAmount: 0, grossAmount: gross }),
      );
    doc("INV-CUR00001", "EUR", 100);
    doc("INV-CUR00002", "USD", 300);
    doc("INV-CUR00003", "USD", 60.1);
    const order = (id: string, currency: string | null, total: number) =>
      db.run(
        `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, status, order_date, total_amount, currency)
         VALUES (?, 0, 0, ?, 'SUP-CUR00001', 'received', '2026-06-12', ?, ?)`,
        crypto.randomUUID(), id, total, currency,
      );
    order("POR-CUR00001", "EUR", 48);
    order("POR-CUR00002", null, 84); // names no currency: the business currency's

    const invoices = await call(service, "reports.getReportData", {
      source: "invoices",
      metric: { field: "gross", agg: "sum" },
      groupBy: "month",
    });
    expect(invoices.rows).toEqual([
      { key: "2026-06", label: "2026-06", value: 100, count: 1, currency: "EUR" },
      { key: "2026-06", label: "2026-06", value: 360.1, count: 2, currency: "USD" },
    ]);
    expect(invoices.meta.totals).toEqual([
      { currency: "EUR", total: 100, average: 100 },
      { currency: "USD", total: 360.1, average: 360.1 },
    ]);

    const orders = await call(service, "reports.getReportData", {
      source: "expenses",
      metric: { field: "total_amount", agg: "avg" },
      groupBy: "status",
    });
    expect(orders.rows.map((r: any) => [r.key, r.currency, r.value])).toEqual([
      ["received", "USD", 84],
      ["received", "EUR", 48],
    ]);
    expect(orders.meta.totals).toEqual([
      { currency: "EUR", total: 48, average: 48 },
      { currency: "USD", total: 84, average: 84 },
    ]);

    // A count adds records, not amounts: one row and one total, in no currency.
    const counted = await call(service, "reports.getReportData", {
      source: "invoices",
      metric: { field: "__count", agg: "count" },
      groupBy: "month",
    });
    expect(counted.rows).toEqual([{ key: "2026-06", label: "2026-06", value: 3, count: 3, currency: null }]);
    expect(counted.meta.totals).toEqual([{ currency: null, total: 3, average: 3 }]);
  });

  it("sales page, dashboard, register closures and Needs attention: one figure per currency", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "USD" });
    const { year } = (await call(service, "pageData.getReportsPageData", {})).vat;
    // Sales and closures kept the currency of their day when the business currency changed.
    const db = await inspect(path, { writable: true });
    const sale = (id: string, date: string, currency: string | null, amount: number, paymentStatus = "paid") => {
      const paid = paymentStatus === "paid" ? amount : 0;
      db.run(
        `INSERT INTO customer_sales (id, created_at, updated_at, public_id, sale_date, amount, paid_amount, payment_method, payment_status, currency)
         VALUES (?, 0, 0, ?, ?, ?, ?, 'cash', ?, ?)`,
        crypto.randomUUID(), id, date, amount, paid, paymentStatus, currency,
      );
      if (!paid) return;
      db.run(
        `INSERT INTO payments (id, created_at, updated_at, public_id, customer_sale_id, paid_on, amount, payment_method) VALUES (?, 0, 0, ?, ?, ?, ?, 'cash')`,
        crypto.randomUUID(), id.replace("SAL", "PAY"), id, date, paid,
      );
    };
    sale("SAL-CUR00001", `${year}-01-10`, "EUR", 100);
    sale("SAL-CUR00002", `${year}-01-10`, "USD", 30);
    sale("SAL-CUR00003", `${year}-01-11`, null, 10); // names no currency: the business currency's
    sale("SAL-CUR00004", "2020-01-01", "EUR", 7, "unpaid"); // long overdue
    const closure = (id: string, date: string, currency: string, totalSales: number) =>
      db.run(
        `INSERT INTO register_closures (id, created_at, updated_at, public_id, date, cash_sales, card_sales, total_sales, closing_cash, currency)
         VALUES (?, 0, 0, ?, ?, ?, 0, ?, ?, ?)`,
        crypto.randomUUID(), id, date, totalSales, totalSales, totalSales, currency,
      );
    closure("RCL-CUR00001", `${year}-01-10`, "EUR", 100);
    closure("RCL-CUR00002", `${year}-01-11`, "USD", 10);

    const reports = await call(service, "pageData.getReportsPageData", {});
    expect(reports.metrics.revenue).toEqual([
      { currency: "EUR", amount: 107 },
      { currency: "USD", amount: 40 },
    ]);
    expect(reports.metrics.averageTransaction).toEqual([
      { currency: "EUR", amount: 53.5 },
      { currency: "USD", amount: 20 },
    ]);
    expect(reports.vat.quarters[0].days).toEqual([
      { date: `${year}-01-10`, currency: "EUR", total: 100 },
      { date: `${year}-01-10`, currency: "USD", total: 30 },
      { date: `${year}-01-11`, currency: "USD", total: 10 },
    ]);

    const dashboard = await call(service, "pageData.getDashboardPageData", {});
    expect(dashboard.metrics.allTimeIncome).toEqual([
      { currency: "EUR", amount: 100 },
      { currency: "USD", amount: 10 },
    ]);

    // A closure is checked against the day's sales in its own currency; a new day's suggestion in the business currency.
    const closures = await call(service, "pageData.getRegisterClosurePageData", {});
    const byId = new Map(closures.closures.map((c: any) => [c.id, c]));
    expect(byId.get("RCL-CUR00001")).toMatchObject({ currency: "EUR", expectedTotalSales: 100 });
    expect(byId.get("RCL-CUR00002")).toMatchObject({ currency: "USD", expectedTotalSales: 10 });
    expect(closures.metrics.totalDeclaredSales).toEqual([
      { currency: "EUR", amount: 100 },
      { currency: "USD", amount: 10 },
    ]);
    expect(closures.suggestions).toEqual([]); // 2020-01-01's only sale is in EUR

    const { reminders } = await call(service, "reminders.listReminders", {});
    expect(reminders.find((r: any) => r.id === "receivable:SAL-CUR00004")).toMatchObject({ amount: 7, currency: "EUR" });
  });

  it("procurement page: the open orders' worth is one total per currency", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "USD" });
    const db = await inspect(path, { writable: true });
    const order = (id: string, status: string, currency: string | null, total: number) =>
      db.run(
        `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, status, order_date, total_amount, currency)
         VALUES (?, 0, 0, ?, 'SUP-CUR00001', ?, '2026-06-12', ?, ?)`,
        crypto.randomUUID(), id, status, total, currency,
      );
    order("POR-CUR00011", "ordered", "EUR", 48);
    order("POR-CUR00012", "pending", null, 84); // names no currency: the business currency's
    order("POR-CUR00013", "received", "USD", 1000); // received: no longer open

    const page = await call(service, "pageData.getProcurementPageData", {});
    expect(page.metrics).toMatchObject({
      totalOrders: 3,
      activeOrders: 2,
      pendingValue: [
        { currency: "EUR", amount: 48 },
        { currency: "USD", amount: 84 },
      ],
    });
  });

  it("accountant export: sales, expense and tax-summary totals are one per currency", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "USD" });
    // Documents kept their own currency when the business currency changed; raw SQL stands in for that history.
    const db = await inspect(path, { writable: true });
    const doc = (id: string, kind: string, currency: string, net: number, vat: number) =>
      db.run(
        `INSERT INTO invoices (id, created_at, updated_at, public_id, source_type, source_id, document_number,
           document_kind, language, issue_date, currency, issuer_snapshot, customer_snapshot, line_items, totals, labels)
         VALUES (?, 0, 0, ?, 'manual', ?, ?, ?, 'en', '2026-06-10', ?, '{}', '{}', ?, ?, '{}')`,
        crypto.randomUUID(), id, id, id, kind, currency,
        JSON.stringify([{
          vatRate: 20, netAmount: net, vatAmount: vat, grossAmount: net + vat, taxGroupId: "vat-20",
          taxes: [{ code: "vat-20", label: { en: "VAT 20%" }, rate: 20, kind: "standard", note: {}, applyOnTop: false, amount: vat }],
        }]),
        JSON.stringify({ netAmount: net, vatAmount: vat, grossAmount: net + vat }),
      );
    doc("INV-CUR00001", "invoice", "EUR", 100, 20);
    doc("INV-CUR00002", "invoice", "USD", 300, 60);
    doc("INV-CUR00003", "credit_note", "USD", 50, 10);
    const order = (id: string, currency: string | null, subtotal: number, tax: number) =>
      db.run(
        `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, status, order_date, subtotal,
           tax_amount, total_amount, currency)
         VALUES (?, 0, 0, ?, 'SUP-CUR00001', 'received', '2026-06-12', ?, ?, ?, ?)`,
        crypto.randomUUID(), id, subtotal, tax, subtotal + tax, currency,
      );
    order("POR-CUR00001", "EUR", 40, 8);
    order("POR-CUR00002", null, 70, 14); // names no currency: the business currency's

    const exp = await call(service, "accountant.getExport", { from: "2026-06-01", to: "2026-06-30" });

    expect(exp.taxSummary).toEqual([
      {
        currency: "EUR",
        sales: [{ key: "vat-20@20", label: { en: "VAT 20%" }, rate: 20, kind: "standard", net: 100, vat: 20 }],
        salesTotals: { net: 100, vat: 20, gross: 120 },
        purchases: { net: 40, vat: 8, total: 48, count: 1 },
      },
      {
        currency: "USD",
        sales: [{ key: "vat-20@20", label: { en: "VAT 20%" }, rate: 20, kind: "standard", net: 250, vat: 50 }],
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

describe("a record of a sale, repair, rental or register closure", () => {
  it("keeps the business currency it was made in, so a later currency change never relabels or adds it up (SPE-12)", async () => {
    const { service } = await freshBusinessFile({}, { country: "GB" });
    await addLocation(service, "HQ", "store");
    const customer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", country: "GBR" });
    const consulting = await mutate(service, "catalog.upsertCatalogItem", {
      customName: "Consulting",
      itemType: "service",
      manualTemplate: { templateName: "Consulting" },
    });
    const fleet = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500" });
    const owned = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: customer.publicId, make: "VW", model: "Golf" });
    const record = async (date: string, amount: number) => {
      const id = `SAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      await mutate(service, "customerSales.upsertCustomerSale", {
        id,
        customerId: customer.publicId,
        date,
        paymentMethod: "cash",
        items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: amount, taxGroupId: "" }],
      });
      await mutate(service, "repairOrders.upsertRepairOrder", {
        vehicleId: owned.id,
        customerId: customer.publicId,
        openedAt: date,
        status: "in_progress",
        items: [{ lineType: "labor", productServiceId: consulting.id, quantity: 1, unitPrice: amount }],
      });
      await mutate(service, "rentalAgreements.upsertRentalAgreement", {
        vehicleId: fleet.id,
        customerId: customer.publicId,
        pickupAt: date,
        expectedReturnAt: `${date}T18:00`,
        dailyRate: amount,
        agreementStatus: "reserved",
      });
      await mutate(service, "registerClosures.upsertRegisterClosure", {
        date,
        openingCash: 0,
        cashSales: amount,
        cardSales: 0,
        totalSales: amount,
        closingCash: amount,
      });
      return id;
    };
    const pounds = await record("2026-06-01", 100);
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });
    await record("2026-06-02", 50);

    const currencies = async (source: string, field: string) =>
      (await call(service, "reports.getReportData", { source, metric: { field, agg: "sum" }, groupBy: "month" })).meta
        .totals;
    for (const [source, field] of [
      ["customer_sales", "amount"],
      ["repair_orders", "total_amount"],
      ["rental_agreements", "total_amount"],
      ["register_closures", "total_sales"],
    ]) {
      const totals = await currencies(source, field);
      expect(totals.map((t: { currency: string }) => t.currency), source).toEqual(["EUR", "GBP"]);
    }

    // A document for the pound sale, issued after the change, is in pounds.
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: pounds, draft: true });
    expect(invoice.currency).toBe("GBP");
  });

  it("invoices a sold listing in its sale's currency, even after the business currency changed", async () => {
    const { service } = await freshBusinessFile({}, { country: "GB" });
    await addLocation(service, "HQ", "store");
    const customer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", country: "GBR" });
    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "VW", model: "Golf" });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: car.id, listingStatus: "available" });
    const draft = await invoiceSource(service, "invoices.createVehicleSaleInvoice", {
      id: listing.id, soldToCustomerId: customer.publicId, soldPrice: 9000, soldAt: "2026-06-10", draft: true,
    });
    expect(draft.currency).toBe("GBP");
    await mutate(service, "invoices.deleteInvoice", { id: draft.id });
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });

    const again = await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, draft: true });
    expect(again.currency).toBe("GBP");
  });
});
