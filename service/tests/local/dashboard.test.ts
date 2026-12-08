// Seam 1: the dashboard's page data on a fresh business file, through the
// local service's dispatch. The dashboard checks of scripts/pagedata-test.ts,
// ported: its bills, the register closures' takings and what is still unpaid.
import { describe, expect, it } from "vitest";

import { dateInTimeZone } from "../../../src/shared/business-dates";
import type { LocalService } from "../../src/local/service";
import { VAT_24_ON_TOP } from "./document-fixture";
import { freshBusinessFile } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

describe("the dashboard's page data", () => {
  it("adds up the bills, the register closures' takings and what is unpaid, from the business file", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "settings.updateTimeZone", { timeZone: "UTC" });
    // A purchase line's tax is its tax group's (#45), no longer a rate it carries.
    await mutate(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
    await mutate(service, "locations.upsertLocation", { name: "HQ", type: "office" });
    const supplier = await mutate(service, "inventory.upsertInventorySupplier", { name: "Acme" });
    const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "WID", name: "Widget", currentStock: 10, costPrice: 5 });
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      status: "ordered",
      items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10 }],
    });
    const today = dateInTimeZone("UTC");
    await mutate(service, "registerClosures.upsertRegisterClosure", {
      date: "2026-07-15",
      openingCash: 100,
      cashSales: 30,
      cardSales: 50,
      totalSales: 80,
      closingCash: 130,
    });
    await mutate(service, "registerClosures.upsertRegisterClosure", {
      date: today,
      openingCash: 100,
      cashSales: 20,
      cardSales: 0,
      totalSales: 20,
      closingCash: 120,
    });
    const customer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", country: "GBR" });
    const consulting = await mutate(service, "catalog.upsertCatalogItem", {
      customName: "Consulting",
      defaultPrice: 200,
      itemType: "service",
      manualTemplate: { templateName: "Consulting" },
    });
    await mutate(service, "customerSales.upsertCustomerSale", {
      customerId: customer.publicId,
      date: "2026-07-15",
      paymentMethod: "cash",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 200 }],
    });

    const dashboard = await call(service, "pageData.getDashboardPageData");

    expect(dashboard.metrics).toMatchObject({
      totalBills: 1,
      unpaidAmounts: [{ currency: null, amount: 62 }],
      allTimeIncome: 100,
      todaySales: 20,
    });
    expect(dashboard.suppliers).toEqual([expect.objectContaining({ id: supplier.id, name: "Acme" })]);
    expect(dashboard.bills).toEqual([expect.objectContaining({ id: order.id, amount: 62, currency: null, status: "unpaid" })]);
    expect(dashboard.sales).toEqual([
      expect.objectContaining({ date: today, totalAmount: 20, posAmount: 0, registerAmount: 120, openingCash: 100 }),
      expect.objectContaining({ date: "2026-07-15", totalAmount: 80, posAmount: 50, registerAmount: 130, openingCash: 100 }),
    ]);
    expect(dashboard.settings).toMatchObject({ baseRegisterAmount: 100 });
  });

  it("never adds up unpaid expenses in two currencies (STA-16)", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });
    await mutate(service, "locations.upsertLocation", { name: "HQ", type: "office" });
    const supplier = await mutate(service, "inventory.upsertInventorySupplier", { name: "Landlord" });
    const expense = (subtotal: number, currency?: string) =>
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, subtotal, ...(currency ? { currency } : {}) });
    const rent = await expense(800);
    const hosting = await expense(30, "USD");
    await expense(20, "USD");

    const dashboard = await call(service, "pageData.getDashboardPageData");

    expect(dashboard.metrics).toMatchObject({
      totalBills: 3,
      unpaidAmounts: [
        { currency: "EUR", amount: 800 },
        { currency: "USD", amount: 50 },
      ],
    });
    expect(dashboard.bills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: rent.id, currency: "EUR" }),
        expect.objectContaining({ id: hosting.id, currency: "USD" }),
      ]),
    );
  });
});

describe("the dashboard's unpaid bills", () => {
  it("are totalled per currency, never added across currencies (SPE-19)", async () => {
    const { service } = await freshBusinessFile({}, { country: "GB" });
    await mutate(service, "locations.upsertLocation", { name: "HQ", type: "office" });
    const supplier = await mutate(service, "inventory.upsertInventorySupplier", { name: "Acme" });
    const bill = (amount: number, currency?: string) =>
      mutate(service, "purchaseOrders.upsertCoreSupplierOrder", { supplierId: supplier.id, date: "2026-11-04", amount, status: "unpaid", currency });
    await bill(100);
    await bill(40, "EUR");
    await bill(10);
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "EUR" }); // the GBP bills stay GBP

    const { metrics } = await call(service, "pageData.getDashboardPageData");
    expect(metrics.unpaidAmounts).toEqual([
      { currency: "EUR", amount: 40 },
      { currency: "GBP", amount: 110 },
    ]);
  });
});
