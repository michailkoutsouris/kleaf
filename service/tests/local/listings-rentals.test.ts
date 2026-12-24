// Vehicle sales listings and rental agreements through the local service's
// dispatch.
import { describe, expect, it } from "vitest";

import type { CountrySetup } from "../../src/local/business-settings";
import type { LocalService } from "../../src/local/service";
import { PROFILE } from "./document-fixture";
import { call, mutate, freshBusinessFile, inspect, versionOf, refused, addLocation, invoiceSource } from "./helpers";

/** A business file that can record a sale through its document: a currency, and no taxes or automatic check-in entries. */
const SELLS: CountrySetup = { country: "OTHER", currency: "EUR" };

/** A business file with a lot (the default location), a buyer, a dealer-stock car and a plated rental-fleet car. */
async function dealership(setup?: CountrySetup) {
  const file = await freshBusinessFile({}, setup);
  const { service } = file;
  await addLocation(service, "Lot", "site");
  const customer = await mutate(service, "customers.upsertCustomer", {
    customerType: "individual",
    fullName: "Buyer",
    country: "GRC",
    preferredContactMethod: "email",
    marketingConsent: false,
  });
  const dealer = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021, vin: "WAU123" });
  const fleet = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "kho-5678" });
  return { ...file, customerId: customer.publicId as string, dealerId: dealer.id as string, fleetId: fleet.id as string };
}

const sales = (service: LocalService) => call(service, "customerSales.listCustomerSales") as Promise<any[]>;

describe("vehicle sales listings on the business file", () => {
  it("lists a dealer-stock vehicle, reserves it and marks it sold once, recording its sale", async () => {
    const { service, customerId, dealerId, fleetId } = await dealership(SELLS);

    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", {
      vehicleId: dealerId,
      listingStatus: "available",
      askingPrice: 15000,
      minimumPrice: 13000,
    });
    expect(listing.id).toMatch(/^VSL-/);
    expect(listing).toMatchObject({ listingStatus: "available", askingPrice: 15000, minimumPrice: 13000 });
    expect(listing.listedAt).toEqual(expect.any(String));
    expect((await call(service, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id }))?.id).toBe(listing.id);
    expect(await call(service, "vehicleSalesListings.listVehicleSalesListings")).toHaveLength(1);
    const reserved = await mutate(service, "vehicleSalesListings.updateVehicleSalesListingStatus", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), listingStatus: "reserved" });
    expect(reserved.listingStatus).toBe("reserved");
    expect(
      (await refused(mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: fleetId, listingStatus: "available" }))).message,
    ).toMatch(/dealer-stock/);

    await invoiceSource(service, "invoices.createVehicleSaleInvoice", {
      id: listing.id,
      soldToCustomerId: customerId,
      soldPrice: 14000,
      soldAt: "2026-06-10",
      paymentMethod: "transfer",
      draft: true,
    });
    const sold = await call(service, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id });
    expect(sold).toMatchObject({ listingStatus: "sold", soldPrice: 14000, soldToCustomerId: customerId });
    expect(sold.customerSaleId).toMatch(/^SAL-/);
    expect(await sales(service)).toMatchObject([{ id: sold.customerSaleId, amount: 14000 }]);
    expect(await call(service, "vehicles.getVehicle", { id: dealerId })).toMatchObject({ ownership: "customer", customerId: customerId });

    await invoiceSource(service, "invoices.createVehicleSaleInvoice", {
      id: listing.id,
      soldToCustomerId: customerId,
      soldPrice: 14000,
      soldAt: "2026-06-10",
      paymentMethod: "transfer",
      draft: true,
    });
    expect(await sales(service)).toHaveLength(1);
    expect((await refused(mutate(service, "vehicleSalesListings.deleteVehicleSalesListing", { id: listing.id }))).message).toMatch(
      /Sold listings cannot be deleted/,
    );
  });
  // Regression: the status change once sold a listing with no buyer, price or sale.
  it("sells only through Mark sold, never a plain status change", async () => {
    const { service, dealerId } = await dealership();
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available", askingPrice: 15000 });
    await expect(
      mutate(service, "vehicleSalesListings.updateVehicleSalesListingStatus", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), listingStatus: "sold" }),
    ).rejects.toMatchObject({ status: 409, message: "A listing becomes sold only through its sell action" });
    await expect(
      mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), vehicleId: dealerId, listingStatus: "sold", askingPrice: 15000 }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await call(service, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id })).listingStatus).toBe("available");
  });

  it("the Vehicles page reads the live listings and rentals with their counts", async () => {
    const { service, customerId, dealerId, fleetId } = await dealership();
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    const draft = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "draft" });
    await mutate(service, "vehicleSalesListings.deleteVehicleSalesListing", { id: draft.id });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId,
      customerId,
      pickupAt: "2026-06-01",
      expectedReturnAt: "2026-06-04",
      dailyRate: 50,
      agreementStatus: "active",
    });

    const page = await call(service, "pageData.getVehiclesPageData");
    expect(page.listings.map((row: any) => row.id)).toEqual([listing.id]);
    expect(page.rentals.map((row: any) => row.id)).toEqual([rental.id]);
    expect(page.metrics).toMatchObject({ listingsAvailable: 1, activeRentals: 1 });
  });
});

describe("rental agreements on the business file", () => {
  it("rents a fleet vehicle by the day and closes the rental once, recording its sale and the return mileage", async () => {
    const { service, customerId, dealerId, fleetId } = await dealership(SELLS);
    const rentalArgs = { vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, paymentStatus: "unpaid" };

    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { ...rentalArgs, agreementStatus: "reserved" });
    expect(rental.id).toMatch(/^RNT-/);
    expect(rental).toMatchObject({ totalAmount: 150, agreementStatus: "reserved" });
    expect((await call(service, "rentalAgreements.getRentalAgreement", { id: rental.id }))?.id).toBe(rental.id);
    expect(await call(service, "rentalAgreements.listRentalAgreements")).toHaveLength(1);
    expect(
      (await refused(mutate(service, "rentalAgreements.upsertRentalAgreement", { ...rentalArgs, vehicleId: dealerId, agreementStatus: "reserved" })))
        .message,
    ).toMatch(/rental-fleet/);
    const active = await mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus: "active" });
    expect(active.agreementStatus).toBe("active");

    const close = { id: rental.id, actualReturnAt: "2026-06-05", returnMileage: 12345, finalAmount: 200, paymentMethod: "card" };
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { ...close, draft: true });
    const closed = await call(service, "rentalAgreements.getRentalAgreement", { id: rental.id });
    expect(closed).toMatchObject({ agreementStatus: "completed", paymentStatus: "paid", totalAmount: 200 });
    expect(closed.customerSaleId).toMatch(/^SAL-/);
    expect(await sales(service)).toMatchObject([{ id: closed.customerSaleId, amount: 200 }]);
    expect((await call(service, "vehicles.getVehicle", { id: fleetId })).mileage).toBe(12345);
    // The vehicle's own History lists the new mileage, which is corrected on the vehicle, not undone.
    const vehicleEntries = ((await call(service, "activity.list")).entries as Array<{ entityType: string; entityId: string; reversible: boolean }>)
      .filter((entry) => entry.entityType === "vehicle" && entry.entityId === fleetId);
    expect(vehicleEntries[0]).toMatchObject({ reversible: false });

    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05", paymentMethod: "card", draft: true });
    expect(await sales(service)).toHaveLength(1);
    expect(
      (await refused(mutate(service, "rentalAgreements.upsertRentalAgreement", { ...rentalArgs, id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), paymentStatus: "paid", agreementStatus: "active" })))
        .message,
    ).toMatch(/This record is closed and cannot be edited/);
    expect((await refused(mutate(service, "rentalAgreements.deleteRentalAgreement", { id: rental.id }))).message).toMatch(
      /Completed rentals cannot be deleted/,
    );
  });

  // Regression: the status change once completed a rental with no return mileage, final amount or sale.
  it("completes only through Close rental, never a plain status change", async () => {
    const { service, customerId, fleetId } = await dealership();
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, paymentStatus: "unpaid", agreementStatus: "active",
    });
    await expect(
      mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus: "completed" }),
    ).rejects.toMatchObject({ status: 409, message: "A rental becomes completed only through its return action" });
    expect((await call(service, "rentalAgreements.getRentalAgreement", { id: rental.id })).agreementStatus).toBe("active");
  });
});

describe("the buyer's purchases", () => {
  it("count a vehicle sale and a closed rental, as any other sale does", async () => {
    const { service, customerId, dealerId, fleetId } = await dealership(SELLS);
    const buyer = async () => {
      const c = await call(service, "customers.getCustomer", { id: customerId });
      return { purchases: c.totalPurchases, visits: c.totalVisits, last: c.lastPurchaseDate };
    };
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    await invoiceSource(service, "invoices.createVehicleSaleInvoice", {
      id: listing.id, soldToCustomerId: customerId, soldPrice: 14000, soldAt: "2026-06-10", paymentMethod: "transfer",
      draft: true,
    });
    expect(await buyer()).toEqual({ purchases: 14000, visits: 1, last: "2026-06-10" });

    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, agreementStatus: "active",
    });
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-12", finalAmount: 200, paymentMethod: "card", draft: true });
    expect(await buyer()).toEqual({ purchases: 14200, visits: 2, last: "2026-06-12" });
  });
});

describe("the sale of a closed rental or a sold vehicle", () => {
  it("is corrected as any sale is, keeping its line and that line's figures", async () => {
    const { service, customerId, fleetId } = await dealership({ country: "GR" });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50 });
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-04", paymentMethod: "card", draft: true });
    const [sale] = await sales(service);
    expect(sale).toMatchObject({ amount: 150, paymentStatus: "paid", items: [{ catalogItemId: "" }] });

    const { id, quantity, unitPrice, discountAmount, taxGroupId } = sale.items[0];
    const line = { id, quantity, unitPrice, discountAmount, taxGroupId };
    const edit = (args: Record<string, unknown>) => ({ id: sale.id, customerId, date: sale.date, paymentMethod: "transfer", ...args });
    const owed = await mutate(service, "customerSales.upsertCustomerSale", { ...edit({ expectedVersion: sale.version, paymentStatus: "unpaid" }), items: [line] });
    expect(owed).toMatchObject({ amount: 150, paymentStatus: "unpaid", paidAmount: 0, netAmount: sale.netAmount, taxAmount: sale.taxAmount, items: [{ id, name: sale.items[0].name, taxes: sale.items[0].taxes }] });

    // A changed price is worked out with the line's own tax group.
    const cheaper = await mutate(service, "customerSales.upsertCustomerSale", { ...edit({ expectedVersion: owed.version }), items: [{ ...line, unitPrice: unitPrice / 2 }] });
    expect(cheaper).toMatchObject({ amount: 75, items: [{ id, name: sale.items[0].name, taxGroupId }] });
    // Automatic: the customer's or the item's group, else the business's, in place of the line's own.
    const reduced = await mutate(service, "customerSales.upsertCustomerSale", { ...edit({ expectedVersion: cheaper.version }), items: [{ ...line, taxGroupId: "vat-13" }] });
    expect(reduced).toMatchObject({ amount: 150, taxAmount: 17.26, items: [{ taxGroupId: "vat-13" }] });
    const automatic = await mutate(service, "customerSales.upsertCustomerSale", { ...edit({ expectedVersion: reduced.version }), items: [{ ...line, taxGroupId: null }] });
    expect(automatic).toMatchObject({ amount: 150, taxAmount: 29.03, items: [{ taxGroupId: "vat-24" }] });
    // The same line twice is refused, not summed twice and kept once.
    await expect(mutate(service, "customerSales.upsertCustomerSale", { ...edit({ expectedVersion: automatic.version }), items: [line, line] })).rejects.toMatchObject({ status: 400, message: `Line ${id} appears more than once` });
    // A line of no catalog item is only ever the sale's own.
    await expect(mutate(service, "customerSales.upsertCustomerSale", { ...edit({ expectedVersion: automatic.version }), items: [{ quantity: 1, unitPrice: 5 }] })).rejects.toMatchObject({ status: 400 });
  });

  it("stays at zero when a free rental's is corrected, while a sale of its own never is", async () => {
    const { service, customerId, fleetId } = await dealership(SELLS);
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50 });
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-04", finalAmount: 0, paymentMethod: "card", draft: true });
    const [sale] = await sales(service);
    const line = { id: sale.items[0].id, quantity: 1, unitPrice: 0 };
    const noted = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "card", notes: "Courtesy car", items: [line] });
    expect(noted).toMatchObject({ amount: 0, notes: "Courtesy car" });
    // Something sold beside it can be taken off again.
    const wash = await mutate(service, "catalog.upsertCatalogItem", { customName: "Wash", defaultPrice: 12, itemType: "service", manualTemplate: { categoryCode: "45.20", categoryLabel: "Service", templateName: "Wash" } });
    const washed = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: noted.version, customerId, date: sale.date, paymentMethod: "card", items: [line, { catalogItemId: wash.id, quantity: 1 }] });
    expect(washed.items).toHaveLength(2);
    const free = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: washed.version, customerId, date: sale.date, paymentMethod: "card", items: [line] });
    expect(free).toMatchObject({ amount: 0, items: [{ id: line.id }] });
    const paid = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: free.version, customerId, date: sale.date, paymentMethod: "card", items: [{ ...line, unitPrice: 20 }] });
    // Once it was sold for something, nothing is a mistake again.
    await expect(mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: paid.version, customerId, date: sale.date, paymentMethod: "card", items: [line] })).rejects.toMatchObject({ status: 400, message: "Sale total must be greater than zero" });
  });
});

describe("a rental's vehicle check-in log entry", () => {
  const rent = (service: LocalService, a: { customerId: string; fleetId: string }) =>
    mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: a.fleetId,
      customerId: a.customerId,
      pickupAt: "2026-07-10",
      expectedReturnAt: "2026-07-12",
      dailyRate: 30,
    });
  const entries = (service: LocalService) => call(service, "checkInLog.listEntries") as Promise<any[]>;

  it("with automatic entries on, a rental opens one entry when the vehicle leaves (active) and closing it closes it", async () => {
    const { service, customerId, fleetId } = await dealership({ country: "GR" });

    const rental = await rent(service, { customerId, fleetId });
    // Reserved: the vehicle is still here.
    expect(await entries(service)).toEqual([]);
    await mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus: "active" });
    expect(await entries(service)).toMatchObject([
      {
        vehiclePlate: "KHO-5678",
        vehicleId: fleetId,
        customerId: customerId,
        entryType: "rental",
        relatedEntityType: "rental_agreement",
        relatedId: rental.id,
        checkedOutAt: null,
      },
    ]);

    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-07-12", paymentMethod: "card", draft: true });
    const [entry, ...others] = await entries(service);
    expect(others).toEqual([]);
    expect(entry.checkedOutAt).toEqual(expect.any(Number));
  });

  it("invoicing a rental closes its entry too", async () => {
    const { service, customerId, fleetId } = await dealership({ country: "GR" });
    await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);

    const rental = await rent(service, { customerId, fleetId });
    await mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus: "active" });
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-07-12" });
    expect(await entries(service)).toMatchObject([{ relatedId: rental.id, checkedOutAt: expect.any(Number) }]);
  });

  it("cancelling an active rental closes its entry and reopening it opens the same entry again", async () => {
    const { service, customerId, fleetId } = await dealership({ country: "GR" });
    const rental = await rent(service, { customerId, fleetId });
    const move = async (agreementStatus: string) =>
      mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus });
    await move("active");
    await move("cancelled");
    expect(await entries(service)).toMatchObject([{ relatedId: rental.id, checkedOutAt: expect.any(Number) }]);
    await move("reserved");
    await move("active");
    expect(await entries(service)).toMatchObject([{ relatedId: rental.id, checkedOutAt: null }]);
  });

  it("with automatic entries off, a rental opens no entry", async () => {
    const { service, customerId, fleetId } = await dealership({ country: "DE", currency: "EUR" });

    const rental = await rent(service, { customerId, fleetId });
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-07-12", paymentMethod: "card", draft: true });
    expect(await entries(service)).toEqual([]);
  });
});

describe("vehicle sale and rental invoices", () => {
  /** A Greek dealership with its business profile and a business customer, Acme, counting live rows by raw SQL. */
  async function invoicing() {
    const file = await dealership({ country: "GR" });
    const { service, path } = file;
    await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
    const acme = await mutate(service, "customers.upsertCustomer", {
      customerType: "business",
      fullName: "Acme Ltd",
      companyName: "Acme Ltd",
      taxId: "123456789",
      country: "GRC",
    });
    const db = await inspect(path);
    const count = (table: string) => db.all(`SELECT count(*) AS n FROM ${table} WHERE deleted_at IS NULL`)[0].n;
    const numbers = () => db.all("SELECT document_number AS n FROM invoices ORDER BY document_number").map((row) => row.n);
    return { ...file, acmeId: acme.publicId as string, count, numbers };
  }

  it("invoices a listed vehicle: sells it, issues one invoice, and a repeated client mutation id or request returns that invoice", async () => {
    const { service, acmeId, dealerId, count, numbers } = await invoicing();
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available", askingPrice: 15000 });

    const args = { id: listing.id, expectedVersion: listing.version, soldToCustomerId: acmeId, soldPrice: 14000, soldAt: "2026-06-10", language: "de", clientMutationId: crypto.randomUUID() };
    const invoice = await call(service, "invoices.createVehicleSaleInvoice", args);
    expect(invoice).toMatchObject({ documentKind: "invoice", sourceType: "vehicle_sale_listing", sourceId: listing.id, documentNumber: "INV-00001" });
    // The line's VIN is labelled in the document's language, as its source details are.
    expect(invoice.lineItems[0].notes).toBe("FIN: WAU123");
    expect(invoice.totals.grossAmount).toBe(14000);
    // The listing's tax group (#45), here the Greek default, VAT 24% included.
    expect(invoice.lineItems).toMatchObject([{ quantity: 1, grossAmount: 14000, netAmount: 11290.32, vatAmount: 2709.68, vatRate: 24, taxGroupId: "vat-24" }]);
    expect((await call(service, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id })).listingStatus).toBe("sold");
    expect((await call(service, "vehicles.getVehicle", { id: dealerId })).ownership).toBe("customer");
    // The sale keeps the listing as its source, and no words about it.
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({ sourceType: "vehicle_sales_listing", sourceId: listing.id, notes: undefined }),
    ]);

    expect(await call(service, "invoices.createVehicleSaleInvoice", args)).toEqual(invoice);
    const again = await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: acmeId, soldPrice: 14000 });
    expect(again.id).toBe(invoice.id);
    expect(count("invoices")).toBe(1);
    expect(count("customer_sales")).toBe(1);
    expect(numbers()).toEqual(["INV-00001"]);
  });

  it("refuses to sell a listing or close a rental without the version it was read at, or at an older one", async () => {
    const { service, acmeId, dealerId, fleetId, count } = await invoicing();
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available", askingPrice: 15000 });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId, customerId: acmeId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, agreementStatus: "active",
    });
    const sell = { id: listing.id, soldToCustomerId: acmeId, soldPrice: 14000 };
    const close = { id: rental.id, actualReturnAt: "2026-06-05" };

    for (const version of [{}, { expectedVersion: 99 }]) {
      await expect(mutate(service, "invoices.createVehicleSaleInvoice", { ...sell, ...version })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
      await expect(mutate(service, "invoices.createVehicleRentalInvoice", { ...close, ...version })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    }
    expect([count("invoices"), count("customer_sales")]).toEqual([0, 0]);
  });

  it("invoices a rental by its days: closes it, issues one invoice, and a repeated client mutation id or request returns that invoice", async () => {
    const { service, acmeId, fleetId, count, numbers } = await invoicing();
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId,
      customerId: acmeId,
      pickupAt: "2026-06-01",
      expectedReturnAt: "2026-06-04",
      dailyRate: 50,
      paymentStatus: "unpaid",
      agreementStatus: "active",
    });

    const args = { id: rental.id, expectedVersion: rental.version, actualReturnAt: "2026-06-05", returnMileage: 9000, finalAmount: 300, clientMutationId: crypto.randomUUID() };
    const invoice = await call(service, "invoices.createVehicleRentalInvoice", args);
    expect(invoice).toMatchObject({ documentKind: "invoice", sourceType: "vehicle_rental", sourceId: rental.id, documentNumber: "INV-00001" });
    expect(invoice.totals.grossAmount).toBe(300);
    // The rental's tax group (#45), here the Greek default, VAT 24% included. The days are the
    // charged ones (pickup to the actual return), so the final amount reads as 4 days at 75.
    expect(invoice.lineItems).toMatchObject([{ quantity: 4, unitPrice: 75, grossAmount: 300, netAmount: 241.94, vatAmount: 58.06, vatRate: 24, taxGroupId: "vat-24" }]);
    expect((await call(service, "rentalAgreements.getRentalAgreement", { id: rental.id })).agreementStatus).toBe("completed");
    expect((await call(service, "vehicles.getVehicle", { id: fleetId })).mileage).toBe(9000);
    // The sale keeps the rental as its source, and no words about it.
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({ sourceType: "rental_agreement", sourceId: rental.id, notes: undefined }),
    ]);

    expect(await call(service, "invoices.createVehicleRentalInvoice", args)).toEqual(invoice);
    const again = await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05", finalAmount: 300 });
    expect(again.id).toBe(invoice.id);
    expect(count("invoices")).toBe(1);
    expect(count("customer_sales")).toBe(1);
    expect(numbers()).toEqual(["INV-00001"]);
  });

  it("empties a rental's damage notes when it is closed with none, and keeps them when they are not sent", async () => {
    const { service, acmeId, fleetId } = await invoicing();
    const closed = async (damageNotes: { damageNotes?: null }, day: string) => {
      const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
        vehicleId: fleetId, customerId: acmeId, pickupAt: `${day}T10:00`, expectedReturnAt: `${day}T18:00`, dailyRate: 50, damageNotes: "Scratch", agreementStatus: "active",
      });
      const invoice = await mutate(service, "invoices.createVehicleRentalInvoice", { id: rental.id, expectedVersion: rental.version, actualReturnAt: `${day}T18:00`, ...damageNotes });
      return [(await call(service, "rentalAgreements.getRentalAgreement", { id: rental.id }))!.damageNotes, invoice.lineItems![0].notes];
    };
    expect(await closed({ damageNotes: null }, "2026-06-01")).toEqual([null, undefined]);
    expect(await closed({}, "2026-07-01")).toEqual(["Scratch", "Scratch"]);
  });

  it("writes a rental invoice's wording in the document language, its unit as a code and its period as raw dates the document formats", async () => {
    const { service, acmeId, fleetId } = await invoicing();
    const rent = () =>
      mutate(service, "rentalAgreements.upsertRentalAgreement", {
        vehicleId: fleetId,
        customerId: acmeId,
        pickupAt: "2026-06-01",
        expectedReturnAt: "2026-06-04",
        dailyRate: 50,
        agreementStatus: "active",
      });
    const metadata = (invoice: any) => Object.fromEntries(invoice.sourceMetadata.map((m: any) => [m.key, m.value]));

    const english = await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: (await rent()).id, actualReturnAt: "2026-06-05", language: "en" });
    expect(english.language).toBe("en");
    // Returned a day late with no final amount: charged the 4 days out at the agreed rate.
    expect(english.lineItems).toMatchObject([{ unit: "day", quantity: 4, unitPrice: 50, grossAmount: 200, description: expect.stringMatching(/^Rental · /) }]);
    expect(metadata(english)).toMatchObject({ rentalPeriod: "2026-06-01/2026-06-05", vehicle: expect.any(String) });

    const greek = await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: (await rent()).id, actualReturnAt: "2026-06-05" });
    expect(greek.language).toBe("el");
    expect(greek.lineItems).toMatchObject([{ unit: "day", description: expect.stringMatching(/^Μίσθωση · /) }]);
    expect(metadata(greek)).toMatchObject({ rentalPeriod: "2026-06-01/2026-06-05", vehicle: expect.any(String) });
  });

  // Regression: the document took the first line of the sale and the record's own price, customer and date.
  it("a corrected sale is what the document of its rental or vehicle shows, its added lines too", async () => {
    const { service, customerId, acmeId, dealerId, fleetId } = await invoicing();
    const wash = await mutate(service, "catalog.upsertCatalogItem", { customName: "Wash", defaultPrice: 12, itemType: "service", manualTemplate: { templateName: "Wash" } });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50 });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    for (const [create, first, corrected] of [
      ["invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-04" }, { quantity: 3, unit: "day", unitPrice: 40, description: expect.stringMatching(/ · Fiat 500/) }],
      ["invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: customerId, soldPrice: 9000, soldAt: "2026-06-04" }, { quantity: 1, unit: "vehicle", unitPrice: 120, notes: "VIN: WAU123" }],
    ] as const) {
      const draft = await invoiceSource(service, create, { ...first, paymentMethod: "card", draft: true });
      expect(draft).toMatchObject({ documentKind: "receipt", issueDate: "2026-06-04", paymentMethod: "card" });
      await mutate(service, "invoices.deleteInvoice", { id: draft.id });

      const sale = (await sales(service)).find(({ sourceId }) => sourceId === first.id);
      const items = [{ id: sale.items[0].id, quantity: 1, unitPrice: 120 }, { catalogItemId: wash.id, quantity: 1, unitPrice: 12 }];
      await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId: acmeId, date: "2026-06-05", paymentMethod: "transfer", paymentStatus: "paid", items });
      const again = await invoiceSource(service, create, { id: first.id, language: "en" });
      expect(again).toMatchObject({ documentKind: "invoice", issueDate: "2026-06-05", paymentMethod: "transfer", customerSnapshot: { name: "Acme Ltd" }, totals: { grossAmount: 132 } });
      expect(again.lineItems).toMatchObject([{ ...corrected, grossAmount: 120 }, { description: "Wash", grossAmount: 12 }]);
    }
  });

  it("an individual's rental or vehicle purchase gets a receipt, and a draft waits unnumbered", async () => {
    const { service, customerId, dealerId, fleetId, numbers } = await invoicing();
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId,
      customerId,
      pickupAt: "2026-06-01",
      expectedReturnAt: "2026-06-02",
      dailyRate: 40,
    });
    const receipt = await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-02" });
    expect(receipt).toMatchObject({ documentKind: "receipt", documentNumber: "RCT-00001" });

    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    const draft = await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: customerId, soldPrice: 9000, draft: true });
    expect(draft).toMatchObject({ documentKind: "receipt", documentNumber: null });
    expect(numbers()).toEqual([null, "RCT-00001"]);
  });
});

describe("what listing and rental changes leave alone", () => {
  it("creating, editing or deleting a listing or rental creates no repair order, appointment or stock movement", async () => {
    const { service, path, customerId, dealerId, fleetId } = await dealership();
    const db = await inspect(path);
    const untouched = () =>
      ["repair_orders", "service_appointments", "inventory_stock_movements", "customer_sales"].map(
        (table) => [table, db.all(`SELECT count(*) AS n FROM ${table}`)[0].n] as const,
      );
    const before = untouched();

    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "draft" });
    await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), vehicleId: dealerId, listingStatus: "available", askingPrice: 9000 });
    await mutate(service, "vehicleSalesListings.updateVehicleSalesListingStatus", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), listingStatus: "reserved" });
    await mutate(service, "vehicleSalesListings.deleteVehicleSalesListing", { id: listing.id });
    const rentalArgs = { vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50 };
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", rentalArgs);
    await mutate(service, "rentalAgreements.upsertRentalAgreement", { ...rentalArgs, id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), dailyRate: 55 });
    await mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus: "cancelled" });
    await mutate(service, "rentalAgreements.deleteRentalAgreement", { id: rental.id });

    expect(untouched()).toEqual(before);
  });

  it("refuses deleting a vehicle that a live rental or listing references, naming them", async () => {
    const { service, customerId, dealerId, fleetId } = await dealership();
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId,
      customerId,
      pickupAt: "2026-06-01",
      expectedReturnAt: "2026-06-04",
      dailyRate: 50,
      agreementStatus: "reserved",
    });

    const listed = await refused(mutate(service, "vehicles.deleteVehicle", { id: dealerId, cascade: true }));
    expect(listed.code).toBe("DELETE_BLOCKED");
    expect(listed.details.blockers).toEqual([{ key: "sales_listing", label: "Vehicle sales listing", kind: "manual", count: 1 }]);
    const rented = await refused(mutate(service, "vehicles.deleteVehicle", { id: fleetId }));
    expect(rented.code).toBe("DELETE_BLOCKED");
    expect(rented.details.blockers).toEqual([{ key: "active_rental", label: "Active rental agreement", kind: "manual", count: 1 }]);
    expect(await call(service, "entities.deleteAnalyze", { entityType: "vehicle", id: dealerId })).toMatchObject({ canDelete: false });
    expect(await call(service, "vehicles.listVehicles")).toHaveLength(2);

    // Once the listing is gone, so is the block.
    await mutate(service, "vehicleSalesListings.deleteVehicleSalesListing", { id: listing.id });
    expect(await mutate(service, "vehicles.deleteVehicle", { id: dealerId })).toEqual({ success: true });
  });
});

describe("listings and rentals in History", () => {
  type Entry = { id: string; action: string; entityType: string; entityId: string; changeSource: string; reversible: boolean };
  /** The History entries about one record, oldest first. */
  const history = async (service: LocalService, publicId: string) =>
    ((await call(service, "activity.list")).entries as Entry[]).filter((entry) => entry.entityId === publicId).reverse();
  const undo = (service: LocalService, entry: Entry) => mutate(service, "activity.reverse", { id: entry.id });

  it("records a listing's create, edit, status change and delete from the desktop app, and undoes each", async () => {
    const { service, dealerId } = await dealership();
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "draft", askingPrice: 9000 });
    await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), vehicleId: dealerId, listingStatus: "draft", askingPrice: 9500 });
    await mutate(service, "vehicleSalesListings.updateVehicleSalesListingStatus", { id: listing.id, expectedVersion: await versionOf(service, "vehicleSalesListings.getVehicleSalesListing", listing.id), listingStatus: "available" });
    await mutate(service, "vehicleSalesListings.deleteVehicleSalesListing", { id: listing.id });

    const [created, edited, listed, deleted] = await history(service, listing.id);
    for (const [entry, action] of [[created, "create"], [edited, "update"], [listed, "update"], [deleted, "delete"]] as const) {
      expect(entry).toMatchObject({ action, entityType: "vehicle_sales_listing", changeSource: "desktop", reversible: true });
    }
    const get = () => call(service, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id });
    expect(await undo(service, deleted)).toEqual({ reversed: true });
    expect(await get()).toMatchObject({ listingStatus: "available", askingPrice: 9500 });
    expect(await undo(service, listed)).toEqual({ reversed: true });
    expect((await get()).listingStatus).toBe("draft");
    expect(await undo(service, edited)).toEqual({ reversed: true });
    expect((await get()).askingPrice).toBe(9000);
    expect(await undo(service, created)).toEqual({ reversed: true });
    expect(await get()).toBeNull();
  });

  it("records a rental's create, edit, status change and delete, and undoing its creation takes its check-in entry with it", async () => {
    const { service, customerId, fleetId } = await dealership({ country: "GR" });
    const rentalArgs = { vehicleId: fleetId, customerId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50 };
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", rentalArgs);
    await mutate(service, "rentalAgreements.upsertRentalAgreement", { ...rentalArgs, id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), dailyRate: 60 });
    await mutate(service, "rentalAgreements.updateRentalAgreementStatus", { id: rental.id, expectedVersion: await versionOf(service, "rentalAgreements.getRentalAgreement", rental.id), agreementStatus: "active" });
    await mutate(service, "rentalAgreements.deleteRentalAgreement", { id: rental.id });

    const [created, edited, activated, deleted] = await history(service, rental.id);
    for (const [entry, action] of [[created, "create"], [edited, "update"], [activated, "update"], [deleted, "delete"]] as const) {
      expect(entry).toMatchObject({ action, entityType: "rental_agreement", changeSource: "desktop", reversible: true });
    }
    const get = () => call(service, "rentalAgreements.getRentalAgreement", { id: rental.id });
    expect(await undo(service, deleted)).toEqual({ reversed: true });
    expect(await get()).toMatchObject({ agreementStatus: "active", dailyRate: 60, totalAmount: 180 });
    expect(await undo(service, activated)).toEqual({ reversed: true });
    expect((await get()).agreementStatus).toBe("reserved");
    expect(await undo(service, edited)).toEqual({ reversed: true });
    expect(await get()).toMatchObject({ dailyRate: 50, totalAmount: 150 });

    expect(await call(service, "checkInLog.listEntries")).toHaveLength(1);
    expect(await undo(service, created)).toEqual({ reversed: true });
    expect(await get()).toBeNull();
    expect(await call(service, "checkInLog.listEntries")).toEqual([]);
  });

  it("records closing a rental and selling a listing, which History does not undo once they recorded a sale", async () => {
    const { service, customerId, dealerId, fleetId } = await dealership(SELLS);
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleetId,
      customerId,
      pickupAt: "2026-06-01",
      expectedReturnAt: "2026-06-04",
      dailyRate: 50,
    });
    await invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-04", paymentMethod: "card", draft: true });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerId, listingStatus: "available" });
    await invoiceSource(service, "invoices.createVehicleSaleInvoice", {
      id: listing.id,
      soldToCustomerId: customerId,
      soldPrice: 9000,
      soldAt: "2026-06-10",
      paymentMethod: "transfer",
      draft: true,
    });

    const [rentalCreated, closed] = await history(service, rental.id);
    const [listingCreated, sold] = await history(service, listing.id);
    expect(closed).toMatchObject({ action: "update", entityType: "rental_agreement", changeSource: "desktop" });
    expect(sold).toMatchObject({ action: "update", entityType: "vehicle_sales_listing", changeSource: "desktop" });
    for (const entry of [rentalCreated, closed, listingCreated, sold]) {
      expect(await call(service, "activity.reverseAnalyze", { id: entry.id })).toMatchObject({ canReverse: false });
    }
  });
});
