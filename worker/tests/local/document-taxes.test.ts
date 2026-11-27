// Seam 1: every business document runs the tax engine (spec stories 61 and
// 107). The same unit price, quantity, tax group and pricing basis give the
// same net, tax and gross on a customer sale, quote, invoice, repair order,
// purchase order, rental agreement and vehicle sales listing; a document
// raised from another carries its totals over.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const code = (id: string, rate: number, extra: Record<string, unknown> = {}) => ({
  id,
  label: { en: id.toUpperCase() },
  rate,
  kind: "standard",
  note: {},
  applyOnTop: false,
  ...extra,
});

/**
 * A business file taxed like Quebec (GST 5%, then QST 9.975% on top of it)
 * with VAT 24% as its default group, catalog prices on `pricesIncludeTax`,
 * and one of everything a document needs: a customer, a dealer-stock and a
 * rental-fleet vehicle, a supplier, a stocked item and a catalog service.
 */
async function taxedBusiness(pricesIncludeTax: boolean) {
  const file = await freshBusinessFile();
  const { service } = file;
  await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "EUR" });
  await mutate(service, "settings.updateCountrySettings", {
    pricesIncludeTax,
    taxCodes: [code("gst", 5), code("qst", 9.975, { applyOnTop: true }), code("vat", 24)],
    taxGroups: [
      { id: "gst-qst", label: { en: "GST + QST" }, codes: ["gst", "qst"] },
      { id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat"] },
    ],
    defaultTaxGroup: "vat-24",
  });
  await mutate(service, "locations.upsertLocation", { name: "HQ", type: "warehouse" });
  const customer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane Roe", country: "GRC" });
  const dealer = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021 });
  const fleet = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500" });
  const supplier = await mutate(service, "inventory.upsertInventorySupplier", { name: "Acme Supply" });
  const part = await mutate(service, "inventory.upsertInventoryItem", { sku: "PART", name: "Part", currentStock: 10 });
  const service_ = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Service",
    defaultPrice: 50,
    itemType: "service",
    manualTemplate: { templateName: "Service" },
  });
  return {
    service,
    customerId: customer.publicId as string,
    dealerId: dealer.id as string,
    fleetId: fleet.id as string,
    supplierId: supplier.id as string,
    partId: part.id as string,
    catalogId: service_.id as string,
  };
}

type Business = Awaited<ReturnType<typeof taxedBusiness>>;
type Totals = { net: number; tax: number; gross: number };

const saleTotals = async (service: LocalService, id: string): Promise<Totals> => {
  const sale = (await call(service, "customerSales.listCustomerSales")).find((row: any) => row.id === id);
  return { net: sale.netAmount, tax: sale.taxAmount, gross: sale.amount };
};
const invoiceTotals = (invoice: any): Totals => ({
  net: invoice.totals.netAmount,
  tax: invoice.totals.vatAmount,
  gross: invoice.totals.grossAmount,
});

/** 2 × 50 under `taxGroupId` on each kind of business document, with each one's net, tax and gross. */
async function everyDocument(b: Business, taxGroupId: string) {
  const { service, customerId } = b;
  const saleId = `SAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await mutate(service, "customerSales.upsertCustomerSale", {
    id: saleId,
    customerId,
    date: "2026-06-01",
    paymentMethod: "cash",
    items: [{ catalogItemId: b.catalogId, quantity: 2, unitPrice: 50, taxGroupId }],
  });
  const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: saleId, draft: true });
  const quote = await mutate(service, "quotes.upsertQuote", {
    customerId,
    items: [{ catalogItemId: b.catalogId, quantity: 2, unitPrice: 50, taxGroupId }],
  });
  const order = await mutate(service, "repairOrders.upsertRepairOrder", {
    vehicleId: b.dealerId,
    customerId,
    status: "in_progress",
    items: [{ lineType: "labor", productServiceId: b.catalogId, quantity: 2, unitPrice: 50, taxGroupId }],
  });
  const purchase = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
    supplierId: b.supplierId,
    items: [{ itemId: b.partId, quantityOrdered: 2, unitPrice: 50, taxGroupId }],
  });
  const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
    vehicleId: b.fleetId,
    customerId,
    pickupAt: "2026-06-01",
    expectedReturnAt: "2026-06-03",
    dailyRate: 50,
    taxGroupId,
  });
  const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", {
    vehicleId: b.dealerId,
    listingStatus: "available",
    taxGroupId,
  });
  const sold = await mutate(service, "vehicleSalesListings.markVehicleSalesListingSold", {
    id: listing.id,
    soldToCustomerId: customerId,
    soldPrice: 100,
    soldAt: "2026-06-10",
    paymentMethod: "transfer",
  });
  return {
    sale: await saleTotals(service, saleId),
    invoice: invoiceTotals(invoice),
    quote: { net: quote.subtotal, tax: quote.vatAmount, gross: quote.total },
    repairOrder: { net: order.subtotalAmount, tax: order.vatAmount, gross: order.totalAmount },
    purchaseOrder: { net: purchase.subtotal, tax: purchase.taxAmount, gross: purchase.total },
    rental: { net: rental.netAmount, tax: rental.taxAmount, gross: rental.totalAmount },
    listing: await saleTotals(service, sold.customerSalePublicId),
  };
}

const same = (totals: Totals) => ({
  sale: totals,
  invoice: totals,
  quote: totals,
  repairOrder: totals,
  purchaseOrder: totals,
  rental: totals,
  listing: totals,
});

describe("one price, quantity, tax group and pricing basis", () => {
  it("give every business document the same totals when prices exclude tax", async () => {
    const business = await taxedBusiness(false);

    // Net 100: GST 5.00, QST 9.975% of 105.00 is 10.47.
    expect(await everyDocument(business, "gst-qst")).toEqual(same({ net: 100, tax: 15.47, gross: 115.47 }));
  });

  it("give every business document the same totals when prices include tax", async () => {
    const business = await taxedBusiness(true);

    // Gross 100: the net is 100 / (1.05 × 1.09975 − 0.05 × 0.09975 ...) = 86.60, GST 4.33, QST 9.07.
    expect(await everyDocument(business, "gst-qst")).toEqual(same({ net: 86.6, tax: 13.4, gross: 100 }));
  });

  it("a catalog price of 10.00 costs 10.00 on a quote and a repair order too, as on a sale", async () => {
    const business = await taxedBusiness(true);

    // Before, quotes and repair orders added 24% on top: 12.40.
    expect(await everyDocument(business, "vat-24")).toEqual(same({ net: 80.65, tax: 19.35, gross: 100 }));
  });
});

describe("a document raised from another", () => {
  it("invoicing a quote gives the quote's totals", async () => {
    const { service, customerId, catalogId } = await taxedBusiness(false);
    const quote = await mutate(service, "quotes.upsertQuote", {
      customerId,
      items: [
        { catalogItemId: catalogId, quantity: 2, unitPrice: 50, taxGroupId: "gst-qst" },
        { catalogItemId: catalogId, quantity: 1, unitPrice: 19.99 },
      ],
    });
    expect([quote.subtotal, quote.vatAmount, quote.total]).toEqual([119.99, 20.27, 140.26]);

    const { saleId } = await mutate(service, "quotes.convertToSale", { id: quote.id });
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: saleId, draft: true });

    expect(await saleTotals(service, saleId)).toEqual({ net: 119.99, tax: 20.27, gross: 140.26 });
    expect(invoiceTotals(invoice)).toEqual({ net: 119.99, tax: 20.27, gross: 140.26 });
  });

  it("invoicing a repair order gives the order's totals, on its document and its sale", async () => {
    const { service, customerId, catalogId, partId, dealerId } = await taxedBusiness(false);
    const items = [
      { lineType: "labor", productServiceId: catalogId, quantity: 2, unitPrice: 50, taxGroupId: "gst-qst" },
      { lineType: "part", inventoryItemId: partId, quantity: 1, unitPrice: 19.99 },
    ];
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: dealerId, customerId, status: "in_progress", items });
    expect([order.subtotalAmount, order.vatAmount, order.totalAmount]).toEqual([119.99, 20.27, 140.26]);

    const invoice = await mutate(service, "invoices.createRepairOrderInvoice", { id: order.id, draft: true });
    const invoiced = await call(service, "repairOrders.getRepairOrder", { id: order.id });

    expect(invoiceTotals(invoice)).toEqual({ net: 119.99, tax: 20.27, gross: 140.26 });
    expect(await saleTotals(service, invoiced.customerSalePublicId)).toEqual({ net: 119.99, tax: 20.27, gross: 140.26 });

    // The other way to invoice an order records the same sale.
    const other = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: dealerId, customerId, status: "in_progress", items });
    const recorded = await mutate(service, "repairOrders.invoiceRepairOrder", { id: other.id, paymentMethod: "cash" });
    expect(await saleTotals(service, recorded.customerSalePublicId)).toEqual({ net: 119.99, tax: 20.27, gross: 140.26 });
  });

  it.each([false, true])(
    "a repair order's own discount is taxed like the same discount on a sale's line, on the order, its document and its sale (prices include tax: %s) (SPE-13)",
    async (pricesIncludeTax) => {
      const { service, customerId, catalogId, dealerId } = await taxedBusiness(pricesIncludeTax);
      const saleId = `SAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      await mutate(service, "customerSales.upsertCustomerSale", {
        id: saleId,
        customerId,
        date: "2026-06-01",
        paymentMethod: "cash",
        items: [{ catalogItemId: catalogId, quantity: 1, unitPrice: 124, discountAmount: 24 }],
      });
      const expected = await saleTotals(service, saleId);
      expect(expected).toEqual(pricesIncludeTax ? { net: 80.65, tax: 19.35, gross: 100 } : { net: 100, tax: 24, gross: 124 });

      const order = await mutate(service, "repairOrders.upsertRepairOrder", {
        vehicleId: dealerId,
        customerId,
        status: "in_progress",
        discountAmount: 24,
        items: [{ lineType: "labor", productServiceId: catalogId, quantity: 1, unitPrice: 124 }],
      });
      expect({ net: order.subtotalAmount, tax: order.vatAmount, gross: order.totalAmount }).toEqual(expected);

      const invoice = await mutate(service, "invoices.createRepairOrderInvoice", { id: order.id, draft: true });
      const invoiced = await call(service, "repairOrders.getRepairOrder", { id: order.id });
      expect(invoiceTotals(invoice)).toEqual(expected);
      expect(invoice.totals.discountAmount).toBe(24);
      expect(await saleTotals(service, invoiced.customerSalePublicId)).toEqual(expected);
    },
  );

  it("a rental's or a vehicle sale's invoice applies the record's tax group, not 0%", async () => {
    const { service, customerId, fleetId, dealerId } = await taxedBusiness(true);
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId,
      customerId,
      pickupAt: "2026-06-01",
      expectedReturnAt: "2026-06-03",
      dailyRate: 50,
      taxGroupId: "gst-qst",
    });
    const rentalInvoice = await mutate(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-03", draft: true });
    expect(invoiceTotals(rentalInvoice)).toEqual({ net: 86.6, tax: 13.4, gross: 100 });
    expect(rentalInvoice.lineItems).toMatchObject([
      { quantity: 2, taxGroupId: "gst-qst", taxes: [{ code: "gst", rate: 5, amount: 4.33 }, { code: "qst", rate: 9.975, amount: 9.07 }] },
    ]);

    // A listing that names no group takes the business default, as a sale line would.
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    const saleInvoice = await mutate(service, "invoices.createVehicleSaleInvoice", {
      id: listing.id,
      soldToCustomerId: customerId,
      soldPrice: 12400,
      draft: true,
    });
    expect(invoiceTotals(saleInvoice)).toEqual({ net: 10000, tax: 2400, gross: 12400 });
    expect(saleInvoice.lineItems).toMatchObject([{ quantity: 1, taxGroupId: "vat-24", taxes: [{ code: "vat", rate: 24, amount: 2400 }] }]);
  });
});

describe("the tax group a document line takes", () => {
  it("follows the customer, then the item, then the business default on every document, and refuses one the business file lacks", async () => {
    const b = await taxedBusiness(false);
    const { service, customerId } = b;
    const grouped = await mutate(service, "catalog.upsertCatalogItem", {
      customName: "Grouped",
      itemType: "service",
      taxGroupId: "gst-qst",
      manualTemplate: { templateName: "Grouped" },
    });

    // No group on the lines: the item's.
    const quote = await mutate(service, "quotes.upsertQuote", { customerId, items: [{ catalogItemId: grouped.id, quantity: 1, unitPrice: 100 }] });
    expect(quote.items[0]).toMatchObject({ taxGroupId: "gst-qst", netAmount: 100, taxAmount: 15.47, lineTotal: 115.47 });

    // A customer's group (an exempt one, say) comes before the item's.
    const exempt = await mutate(service, "customers.upsertCustomer", { customerType: "business", fullName: "Exporter", companyName: "Exporter", country: "GRC", taxGroupId: "vat-24" });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId: b.dealerId,
      customerId: exempt.publicId,
      status: "in_progress",
      items: [{ lineType: "labor", productServiceId: grouped.id, quantity: 1, unitPrice: 100 }],
    });
    expect(order.items[0]).toMatchObject({ taxGroupId: "vat-24", netAmount: 100, taxAmount: 24, lineTotal: 124 });

    // An inventory item with no group of its own: a purchase line takes the business default.
    const purchase = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: b.supplierId,
      items: [{ itemId: b.partId, quantityOrdered: 1, unitPrice: 100 }],
    });
    expect(purchase.items[0]).toMatchObject({ taxGroupId: "vat-24", netAmount: 100, taxAmount: 24, lineTotal: 124 });

    await expect(
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: b.supplierId, items: [{ itemId: b.partId, quantityOrdered: 1, unitPrice: 100, taxGroupId: "nope" }] }),
    ).rejects.toMatchObject({ status: 400, message: "The tax group does not exist: nope" });
  });

  it("follows a stock item's own group on a purchase line and a repair order's part line, as a catalog item's does (SPE-14)", async () => {
    const b = await taxedBusiness(false);
    const { service, customerId } = b;
    const reduced = await mutate(service, "inventory.upsertInventoryItem", { sku: "RED", name: "Reduced", currentStock: 5, taxGroupId: "gst-qst" });
    expect(reduced).toMatchObject({ taxGroupId: "gst-qst" });
    const expected = { taxGroupId: "gst-qst", netAmount: 100, taxAmount: 15.47, lineTotal: 115.47 };

    const purchase = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: b.supplierId,
      items: [{ itemId: reduced.id, quantityOrdered: 1, unitPrice: 100 }],
    });
    expect(purchase.items[0]).toMatchObject(expected);

    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId: b.dealerId,
      customerId,
      status: "in_progress",
      items: [{ lineType: "part", inventoryItemId: reduced.id, quantity: 1, unitPrice: 100 }],
    });
    expect(order.items[0]).toMatchObject(expected);

    // An edit that names no group keeps the item's; a group the business file lacks is refused.
    expect(await mutate(service, "inventory.upsertInventoryItem", { id: reduced.id, sku: "RED", name: "Reduced again", currentStock: 5 })).toMatchObject({ taxGroupId: "gst-qst" });
    await expect(
      mutate(service, "inventory.upsertInventoryItem", { id: reduced.id, sku: "RED", name: "Reduced", currentStock: 5, taxGroupId: "nope" }),
    ).rejects.toMatchObject({ status: 400, message: "The tax group does not exist: nope" });
  });
});
