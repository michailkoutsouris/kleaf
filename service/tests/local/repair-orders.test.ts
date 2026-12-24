// Repair orders through the local service's dispatch. Completing an order takes
// its parts out of stock once; invoicing it takes nothing out again.
import { describe, expect, it } from "vitest";

import { PROFILE, VAT_24_ON_TOP } from "./document-fixture";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf, refused, addLocation, invoiceSource } from "./helpers";

/**
 * A garage with a business customer, a vehicle, 20 brake pads in stock and a
 * labour service, with 24% VAT on top: the business default tax group (#45)
 * on catalog prices that exclude tax.
 */
async function workshop() {
  const file = await freshBusinessFile();
  const { service } = file;
  await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "EUR" });
  await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
  await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
  await addLocation(service, "Garage", "garage");
  const customer = await mutate(service, "customers.upsertCustomer", {
    customerType: "business",
    fullName: "Acme Ltd",
    companyName: "Acme Ltd",
    taxId: "123456789",
    country: "GRC",
    preferredContactMethod: "email",
    marketingConsent: false,
  });
  const vehicle = await mutate(service, "vehicles.upsertVehicle", {
    ownership: "dealer_stock",
    make: "VW",
    model: "Golf",
    year: 2021,
    vin: "WAU9",
    licensePlate: "ABC-123",
  });
  const part = await mutate(service, "inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5 });
  const labor = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Labor",
    defaultPrice: 50,
    itemType: "service",
    unitLabel: "hour",
    manualTemplate: { categoryCode: "45.20", categoryLabel: "Service", templateName: "Labor" },
  });
  const db = await inspect(file.path);
  const stock = () => db.all("SELECT current_stock AS n FROM inventory_items WHERE public_id = ?", part.id)[0].n;
  const count = (table: string) => db.all(`SELECT count(*) AS n FROM ${table} WHERE deleted_at IS NULL`)[0].n;
  // The opening stock is the item's `initial` movement; what repair orders took is the rest.
  const partsTaken = () => db.all("SELECT count(*) AS n FROM inventory_stock_movements WHERE movement_type = 'out'")[0].n;
  return { ...file, db, stock, count, partsTaken, customerId: customer.publicId as string, vehicleId: vehicle.id as string, partId: part.id as string, laborId: labor.id as string };
}

/** Labour 1 x 50 and two pads at 10, both at the default 24% VAT. */
const lines = (laborId: string, partId: string, parts = 2) => [
  { lineType: "labor", productServiceId: laborId, quantity: 1, unitPrice: 50 },
  { lineType: "part", inventoryItemId: partId, quantity: parts, unitPrice: 10 },
];

describe("repair orders on the business file", () => {
  it("refuses a line of another order, and a line sent twice", async () => {
    const { service, vehicleId, laborId, partId } = await workshop();
    const save = (args: Record<string, unknown>) => mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, orderDate: "2026-07-01", ...args });
    const [first, second] = [await save({ items: lines(laborId, partId) }), await save({ items: lines(laborId, partId) })];
    const edit = (ids: string[]) => save({ id: second.id, expectedVersion: second.version, items: lines(laborId, partId).map((line, index) => ({ ...line, id: ids[index] })) });
    const [own] = second.items;
    await expect(edit([own.id, first.items[1].id])).rejects.toMatchObject({ status: 409, message: `Line ${first.items[1].id} belongs to another record` });
    await expect(edit([own.id, own.id])).rejects.toMatchObject({ status: 400, message: `Line ${own.id} appears more than once` });
    expect((await call(service, "repairOrders.getRepairOrder", { id: second.id })).items).toEqual(second.items);
  });

  it("refuses to complete a cancelled order, taking no parts", async () => {
    const { service, stock, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "cancelled", items: lines(laborId, partId) });
    await expect(
      mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) }),
    ).rejects.toMatchObject({ status: 409 });
    expect(stock()).toBe(20);
  });

  it("saves an order with its lines and totals, completes it taking the parts out once, and invoices it taking nothing again", async () => {
    const { service, stock, count, partsTaken, customerId, vehicleId, partId, laborId, db } = await workshop();

    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId,
      customerId,
      status: "in_progress",
      serialNumber: "WARR-001",
      isWarrantyWork: true,
      items: lines(laborId, partId),
    });
    expect(order.id).toMatch(/^ROR-/);
    expect(order).toMatchObject({ serialNumber: "WARR-001", isWarrantyWork: true, subtotalAmount: 70, vatAmount: 16.8, totalAmount: 86.8 });
    expect(order.items).toHaveLength(2);
    expect(order.items.find((item: any) => item.lineType === "part").consumedFromStock).toBe(false);
    expect(stock()).toBe(20);

    const completed = await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    expect(completed.status).toBe("completed");
    expect(completed.items.find((item: any) => item.lineType === "part").consumedFromStock).toBe(true);
    expect(stock()).toBe(18);
    expect(db.all("SELECT movement_type, quantity, stock_before, stock_after, reference_type, reference_id FROM inventory_stock_movements WHERE movement_type <> 'initial'")).toEqual([
      // Signed like every other movement (regression: the out-going 2 was once stored as +2).
      { movement_type: "out", quantity: -2, stock_before: 20, stock_after: 18, reference_type: "repair_order", reference_id: order.id },
    ]);

    await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    expect(stock()).toBe(18);

    // The owner may pick invoice or receipt on every document path, whatever the customer's type.
    const document = await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash", kind: "invoice" });
    expect(document.documentKind).toBe("invoice");
    const invoiced = await call(service, "repairOrders.getRepairOrder", { id: order.id });
    expect(invoiced.status).toBe("invoiced");
    expect(invoiced.customerSaleId).toMatch(/^SAL-/);
    expect(stock()).toBe(18);
    expect(partsTaken()).toBe(1);
    const [sale] = await call(service, "customerSales.listCustomerSales");
    // The sale has the order's total with its VAT (#45).
    expect(sale).toMatchObject({ id: invoiced.customerSaleId, amount: 86.8, netAmount: 70, taxAmount: 16.8, sourceType: "repair_order", sourceId: order.id });
    // The service stores no words about the source: the window words it.
    expect(sale.notes).toBeUndefined();
    expect(db.all("SELECT notes FROM inventory_stock_movements")).toEqual([{ notes: null }, { notes: null }]);

    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    expect(count("customer_sales")).toBe(1);

    expect((await refused(mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id), vehicleId, status: "in_progress", items: [] }))).message).toMatch(/cannot be edited/);
    expect((await refused(mutate(service, "repairOrders.deleteRepairOrder", { id: order.id }))).message).toMatch(/cannot be deleted/);
  });

  it("lets the sale of an invoiced order be corrected without taking its parts again, only those of a line added to it", async () => {
    const { service, stock, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: lines(laborId, partId) });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash", draft: true });
    expect(stock()).toBe(18);
    const pads = await mutate(service, "catalog.upsertCatalogItem", { customName: "Pads", defaultPrice: 10, itemType: "product", unitLabel: "pcs", isMadeInHouse: true, manualTemplate: { templateName: "Pads" } });
    await mutate(service, "productComponents.upsertProductComponent", { productId: pads.id, inventoryItemId: partId, quantityRequired: 1 });

    let [sale] = await call(service, "customerSales.listCustomerSales");
    const own = sale.items.map(({ id, catalogItemId, quantity, unitPrice }: any) => ({ id, ...(catalogItemId ? { catalogItemId } : {}), quantity, unitPrice }));
    const save = async (args: Record<string, unknown>) =>
      (sale = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "card", ...args }));

    await save({ items: own, paidAmount: 40 });
    expect(sale).toMatchObject({ amount: 86.8, netAmount: 70, paymentStatus: "partial", paidAmount: 40 });
    expect(stock()).toBe(18);

    await save({ items: [...own, { catalogItemId: pads.id, quantity: 3 }] });
    expect(stock()).toBe(15);
    const added = sale.items.find((item: any) => item.catalogItemId === pads.id);
    await save({ items: [...own, { id: added.id, catalogItemId: pads.id, quantity: 3 }], notes: "Paid by phone" });
    expect(stock()).toBe(15);
  });

  // Regression: the order's discount was only in the sale lines' totals, so any correction of a line lost it.
  it.each([["a new sale", false], ["a sale kleaf 1.0 recorded", true]])("keeps the order's own discount on %s when a line of it is corrected", async (_, by10) => {
    const { service, path, customerId, vehicleId, partId, laborId } = await workshop();
    const vat13 = { id: "vat-13", label: { en: "VAT 13%" }, codes: ["vat-13"] };
    await changeSettings(service, "settings.updateCountrySettings", {
      ...VAT_24_ON_TOP,
      taxCodes: [...VAT_24_ON_TOP.taxCodes, { id: "vat-13", label: { en: "VAT 13%" }, rate: 13, kind: "standard", note: {}, applyOnTop: false }],
      taxGroups: [...VAT_24_ON_TOP.taxGroups, vat13],
    });
    const [labor, pads] = lines(laborId, partId);
    // 50 + (20 - 2) less 6.80 for the whole order: 5 of it on the labour, 1.80 on the pads.
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId, customerId, status: "in_progress", discountAmount: 6.8, items: [{ ...labor, taxGroupId: "vat-13" }, { ...pads, discountAmount: 2 }],
    });
    const document = await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    expect(document.totals).toMatchObject({ discountAmount: 8.8, netAmount: 61.2, grossAmount: order.totalAmount });
    // kleaf 1.0 kept the line's own discount only.
    if (by10) (await inspect(path, { writable: true })).run("UPDATE customer_sale_items SET discount_amount = CASE unit_price WHEN 50 THEN 0 ELSE 2 END");

    let [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale).toMatchObject({ amount: order.totalAmount, netAmount: 61.2, items: [{ discountAmount: 5, netAmount: 45 }, { discountAmount: 3.8, netAmount: 16.2 }] });
    const save = async (items: unknown[]) =>
      (sale = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items }));
    const own = sale.items.map(({ id, catalogItemId, quantity, unitPrice }: any) => ({ id, ...(catalogItemId ? { catalogItemId } : {}), quantity, unitPrice }));

    // A lower price takes off its difference and no more, whether or not the discount is sent again.
    await save([{ ...own[0], unitPrice: 40 }, own[1]]);
    expect(sale).toMatchObject({ netAmount: 51.2, items: [{ discountAmount: 5, netAmount: 35, taxAmount: 4.55 }, { discountAmount: 3.8, netAmount: 16.2 }] });
    // Automatic (null) works the tax out by the customer's or the item's group again, on the discounted price.
    await save([{ ...own[0], unitPrice: 40, discountAmount: 5, taxGroupId: null }, own[1]]);
    expect(sale).toMatchObject({ amount: 63.49, netAmount: 51.2, items: [{ discountAmount: 5, netAmount: 35, taxAmount: 8.4, taxGroupId: "vat-24" }, { netAmount: 16.2 }] });
    expect((await call(service, "customers.getCustomer", { id: customerId })).totalPurchases).toBe(63.49);
    // The order and its document stay as they were issued.
    expect((await call(service, "invoices.getInvoice", { id: document.id })).totals).toEqual(document.totals);
    expect(await call(service, "repairOrders.getRepairOrder", { id: order.id })).toMatchObject({ discountAmount: 6.8, totalAmount: order.totalAmount });
  });

  it("works a corrected line out from what it leaves out too: its discount and the price list its quantity takes it to", async () => {
    const { service, customerId, vehicleId, laborId } = await workshop();
    const list = await mutate(service, "priceLists.upsertPriceList", { name: "Fleet", pricesIncludeTax: true, items: [{ catalogItemId: laborId, minQuantity: 5, unitPrice: 10 }] });
    const { id, version, fullName, companyName, customerType, country } = await call(service, "customers.getCustomer", { id: customerId });
    await mutate(service, "customers.upsertCustomer", { id, expectedVersion: version, fullName, companyName, customerType, country, priceListId: list.id });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId, customerId, status: "in_progress", discountAmount: 10, items: [{ lineType: "labor", productServiceId: laborId, quantity: 10, unitPrice: 10 }],
    });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale).toMatchObject({ amount: 90, items: [{ quantity: 10, discountAmount: 10 }] });
    const save = (line: Record<string, unknown>) =>
      mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "cash", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId: laborId, ...line }] });
    await expect(save({ quantity: 1, unitPrice: 9 })).rejects.toMatchObject({ status: 400, message: "Discount cannot exceed line total" });
    // Ten at the list's price with tax, as they were sold: not one at a price without it.
    expect(await save({ unitPrice: 9 })).toMatchObject({ amount: 80, items: [{ quantity: 10, discountAmount: 10, netAmount: 64.52 }] });
  });

  it("records the discount an order was completed with last, once it is reopened, changed and completed again", async () => {
    const { service, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", discountAmount: 7, items: lines(laborId, partId) });
    const version = () => versionOf(service, "repairOrders.getRepairOrder", order.id);
    const { items } = await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await version() });
    await mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await version(), vehicleId, customerId, status: "in_progress", discountAmount: 14, items: items.map((item: any) => ({ ...item, id: item.publicId })) });
    await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await version() });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    expect(await call(service, "customerSales.listCustomerSales")).toMatchObject([{ netAmount: 56, amount: 69.44, items: [{ discountAmount: 10 }, { discountAmount: 4 }] }]);
  });

  it("lets the sale of a repair given away be corrected, though it totals nothing", async () => {
    const { service, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", discountAmount: 70, items: lines(laborId, partId) });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash", draft: true });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    const items = sale.items.map(({ id, catalogItemId, quantity, unitPrice, discountAmount }: any) => ({ id, ...(catalogItemId ? { catalogItemId } : {}), quantity, unitPrice, discountAmount }));
    expect(await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "cash", notes: "Goodwill", items })).toMatchObject({
      amount: 0, notes: "Goodwill", items: [{ discountAmount: 50, lineTotal: 0 }, { discountAmount: 20, lineTotal: 0 }],
    });
  });

  it("refuses an edit of a cancelled order until a status change reopens it", async () => {
    const { service, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "draft", items: lines(laborId, partId) });
    const version = () => versionOf(service, "repairOrders.getRepairOrder", order.id);
    await mutate(service, "repairOrders.updateRepairOrderStatus", { id: order.id, expectedVersion: await version(), status: "cancelled" });

    const edit = async () => mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await version(), vehicleId, customerId, items: lines(laborId, partId) });
    expect((await refused(edit())).message).toBe("This record is closed and cannot be edited");
    await mutate(service, "repairOrders.updateRepairOrderStatus", { id: order.id, expectedVersion: await version(), status: "draft" });
    await edit();
  });

  it("keeps the day and the total the customer accepted, whatever the work costs since, until it is an estimate again", async () => {
    const { service, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, items: lines(laborId, partId) });
    expect(order).toMatchObject({ status: "estimate", acceptedAt: null, acceptedTotal: null });
    const version = () => versionOf(service, "repairOrders.getRepairOrder", order.id);
    const move = async (status: "estimate" | "approved" | "in_progress") => mutate(service, "repairOrders.updateRepairOrderStatus", { id: order.id, expectedVersion: await version(), status });
    const edit = async (args: Record<string, unknown>) => mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await version(), vehicleId, customerId, ...args });

    const accepted = { acceptedAt: order.openedAt, acceptedTotal: 86.8 };
    expect(await move("approved")).toMatchObject(accepted);
    expect(await edit({ status: "approved", items: lines(laborId, partId, 4) })).toMatchObject({ totalAmount: 111.6, ...accepted });
    expect(await move("in_progress")).toMatchObject(accepted);
    // Approved once more: the customer said yes to what it comes to now.
    expect(await move("approved")).toMatchObject({ ...accepted, acceptedTotal: 111.6 });
    // So does approving it while it is approved; an edit only sends its status along.
    expect(await edit({ status: "approved", items: lines(laborId, partId, 2) })).toMatchObject({ totalAmount: 86.8, ...accepted, acceptedTotal: 111.6 });
    const renewed = await move("approved");
    expect(renewed).toMatchObject(accepted);
    expect((await move("approved")).version).toBe(renewed.version);
    expect(await move("estimate")).toMatchObject({ acceptedAt: null, acceptedTotal: null });
    expect(await edit({ status: "approved", items: lines(laborId, partId, 1) })).toMatchObject({ totalAmount: 74.4, ...accepted, acceptedTotal: 74.4 });
    expect(await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await version() })).toMatchObject({ status: "completed", ...accepted, acceptedTotal: 74.4 });
  });

  it("takes an order added as approved as accepted at what it comes to, and one added in progress as not", async () => {
    const { service, vehicleId, partId, laborId } = await workshop();
    const add = (status: string) => mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, status, discountAmount: 7, items: lines(laborId, partId) });
    const approved = await add("approved");
    expect(approved).toMatchObject({ totalAmount: 78.12, acceptedAt: approved.openedAt, acceptedTotal: 78.12 });
    expect(await add("in_progress")).toMatchObject({ acceptedAt: null, acceptedTotal: null });
  });

  // Regression: a plain status change once completed or invoiced an order without taking its parts or making its sale.
  it("completes and invoices only through their own actions, never a plain status change", async () => {
    const { service, stock, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: lines(laborId, partId) });

    for (const status of ["completed", "invoiced"]) {
      await expect(mutate(service, "repairOrders.updateRepairOrderStatus", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id), status })).rejects.toMatchObject({ status: 409 });
      await expect(mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id), vehicleId, status, items: lines(laborId, partId) })).rejects.toMatchObject({ status: 409 });
    }
    expect((await call(service, "repairOrders.getRepairOrder", { id: order.id })).status).toBe("in_progress");
    expect(stock()).toBe(20);
  });

  it("under the Greek preset's defaults the line prices include VAT: a 50 service and a 10 part total 60, of which 11.62 is VAT", async () => {
    // The desktop vehicles e2e's order: catalog prices follow the preset's "prices include tax" and its 24% default group.
    const { service } = await freshBusinessFile({}, { country: "GR" });
    await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
    await addLocation(service, "Garage", "garage");
    const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Nikos Papadopoulos", country: "GRC" });
    const vehicle = await mutate(service, "vehicles.upsertVehicle", { make: "Toyota", model: "Corolla", licensePlate: "ABX-1234", customerId: customer.publicId });
    const part = await mutate(service, "inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5, sellingPrice: 10 });
    const service50 = await mutate(service, "catalog.upsertCatalogItem", { customName: "Brake service", defaultPrice: 50, itemType: "service", manualTemplate: { templateName: "Brake service" } });

    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId: vehicle.id,
      customerId: customer.publicId,
      status: "in_progress",
      items: lines(service50.id, part.id, 1),
    });
    // 50 / 1.24 = 40.32 and 10 / 1.24 = 8.06 net, per line; the order's net is their sum.
    expect(order).toMatchObject({ subtotalAmount: 48.38, vatAmount: 11.62, totalAmount: 60 });
    expect(order.items.map((item: any) => [item.lineTotal, item.netAmount, item.taxAmount])).toEqual([[50, 40.32, 9.68], [10, 8.06, 1.94]]);
  });

  it("an order invoiced without being completed takes its parts out when invoiced", async () => {
    const { service, stock, count, customerId, vehicleId, partId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId,
      customerId,
      status: "in_progress",
      items: [{ lineType: "part", inventoryItemId: partId, quantity: 3, unitPrice: 10 }],
    });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card" });
    expect(stock()).toBe(17);
    expect(count("customer_sales")).toBe(1);
  });

  it("takes back a part of an invoiced order through its sale, and only the money for its labour", async () => {
    const { service, stock, customerId, vehicleId, laborId, partId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: lines(laborId, partId, 3) });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card" });
    expect(stock()).toBe(17);
    const [sale] = (await call(service, "customerSales.listCustomerSales")) as any[];
    const [labour, part] = sale.items;
    const back = (await mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date: "2026-12-31", lines: [{ id: labour.id, quantity: 1 }, { id: part.id, quantity: 2 }] })) as any;
    expect(back).toMatchObject({ returnedAmount: 86.8, refundedAmount: 86.8, returns: [{ refundMethod: "card", items: [{ lineTotal: 62 }, { lineTotal: 24.8 }] }] });
    expect(stock()).toBe(19);
    expect(((await call(service, "inventory.listStockMovements", { itemId: partId })) as any[])[0]).toMatchObject({ movementType: "return", quantity: 2, referenceType: "repair_order", referenceId: order.id });
    await mutate(service, "customerSales.deleteReturn", { id: sale.id, expectedVersion: back.version, returnId: back.returnId });
    expect(stock()).toBe(17);
  });

  it("puts parts back by the order's own lines, whatever the sale was corrected to, and never more than left stock", async () => {
    const { service, stock, customerId, vehicleId, partId } = await workshop();
    const version = (id: string) => versionOf(service, "repairOrders.getRepairOrder", id);
    /** An order for `quantity` pads invoiced, or completed first, reopened and raised to `raisedTo`. */
    const invoiced = async (quantity: number, raisedTo?: number) => {
      const part = (n: number, id?: string) => [{ ...(id ? { id } : {}), lineType: "part", inventoryItemId: partId, quantity: n, unitPrice: 10 }];
      const order = (await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: part(quantity) })) as any;
      if (raisedTo) {
        await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await version(order.id) });
        await mutate(service, "repairOrders.updateRepairOrderStatus", { id: order.id, expectedVersion: await version(order.id), status: "in_progress" });
        await mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await version(order.id), vehicleId, customerId, items: part(raisedTo, order.items[0].id) });
      }
      await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card" });
      return ((await call(service, "customerSales.listCustomerSales")) as any[]).find((sale) => sale.sourceId === order.id);
    };
    let sale = await invoiced(4);
    expect(stock()).toBe(16);
    sale = await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "card", paymentStatus: "paid", items: [{ id: sale.items[0].id, quantity: 4, unitPrice: 9 }] } as never);
    const back = (await mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date: "2026-12-31", lines: [{ id: sale.items[0].id, quantity: 4 }] })) as any;
    expect(back).toMatchObject({ returnedAmount: 44.64 });
    expect(stock()).toBe(20);
    // Raised after its parts were taken: two left stock, so two come back.
    const raised = await invoiced(2, 5);
    expect([raised.items[0].quantity, stock()]).toEqual([5, 18]);
    const giveBack = (sale: any) => mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date: "2026-12-31", lines: [{ id: sale.items[0].id, quantity: 5 }] }) as Promise<any>;
    const wrong = await giveBack(raised);
    expect(stock()).toBe(20);
    // Deleted and recorded again, it is still those two.
    await giveBack(await mutate(service, "customerSales.deleteReturn", { id: raised.id, expectedVersion: wrong.version, returnId: wrong.returnId }));
    expect(stock()).toBe(20);
    // The part is on a return: its item stays while deleting that return would need it.
    const item = (await call(service, "inventory.getInventoryItem", { id: partId }))!;
    expect(await refused(mutate(service, "inventory.deleteInventoryItem", { id: partId, expectedVersion: item.version }))).toMatchObject({ status: 409, details: { manual: [{ key: "returned_parts", count: 2 }] } });
  });

  it("leaves a part alone once its line on the sale sells something else", async () => {
    const { service, stock, customerId, vehicleId, partId } = await workshop();
    const filter = await mutate(service, "inventory.upsertInventoryItem", { sku: "FLT", name: "Filter", currentStock: 20 });
    const product = await mutate(service, "catalog.upsertCatalogItem", { customName: "Oil filter", defaultPrice: 10, itemType: "product", inventoryItemId: filter.id, manualTemplate: { templateName: "Oil filter" } } as never);
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: [{ lineType: "part", inventoryItemId: partId, quantity: 4, unitPrice: 10 }] });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card" });
    const [sale] = (await call(service, "customerSales.listCustomerSales")) as any[];
    const swapped = (await mutate(service, "customerSales.upsertCustomerSale", { id: sale.id, expectedVersion: sale.version, customerId, date: sale.date, paymentMethod: "card", paymentStatus: "paid", items: [{ id: sale.items[0].id, catalogItemId: product.id, quantity: 4, unitPrice: 10 }] } as never)) as any;
    await mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: swapped.version, date: "2026-12-31", lines: [{ id: sale.items[0].id, quantity: 3 }] });
    expect([stock(), (await call(service, "inventory.getInventoryItem", { id: filter.id }))!.currentStock]).toEqual([16, 19]);
  });

  it("takes back one of two lines of the same serial part by the serials both share", async () => {
    const { service, customerId, vehicleId } = await workshop();
    const injector = await mutate(service, "inventory.upsertInventoryItem", { sku: "INJ", name: "Injector", currentStock: 0, trackingMode: "serial" });
    await mutate(service, "inventory.createStockMovement", { itemId: injector.id, movementType: "in", quantity: 2, serials: ["S1", "S2"] });
    const part = (description: string) => ({ lineType: "part", inventoryItemId: injector.id, description, quantity: 1, unitPrice: 80 });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: [part("Injector left"), part("Injector right")] });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "card" });
    const [sale] = (await call(service, "customerSales.listCustomerSales")) as any[];
    expect(await call(service, "customerSales.getReturnOptions", { id: sale.id })).toMatchObject({ lines: [{ stock: [{ quantity: 1, serials: ["S1", "S2"], part: true, known: true }] }, { stock: [{ quantity: 1, serials: ["S1", "S2"] }] }] });
    const back = (lines: unknown[]) => mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date: "2026-12-31", lines } as never);
    expect(await refused(back([{ id: sale.items[1].id, quantity: 1 }]))).toMatchObject({ status: 400, message: 'Name the 1 serial numbers of "Injector" that came back, out of S1, S2' });
    // Both come back, and once one is named the other is the one left.
    await back([{ id: sale.items[0].id, quantity: 1, serials: ["S2"] }, { id: sale.items[1].id, quantity: 1 }]);
    expect(((await call(service, "tracking.listSerials", { itemId: injector.id })) as any[]).map((one) => one.status)).toEqual(["in_stock", "in_stock"]);
  });

  it("its invoice records a paid sale in the order's currency, listed in History like any sale", async () => {
    const { service, db, customerId, vehicleId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: [{ lineType: "labor", description: "Work", quantity: 1, unitPrice: 50 }] });
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale).toMatchObject({ sourceType: "repair_order", sourceId: order.id, paymentStatus: "paid", paidAmount: sale.amount, currency: order.currency });
    expect(db.all("SELECT entity_id FROM activity_log WHERE entity_type = 'customer_sale' AND action = 'create'")).toEqual([{ entity_id: sale.id }]);
  });

  it("invoicing an open order completes it on the way: the vehicle leaves the check-in log", async () => {
    const { service, db, customerId, vehicleId } = await workshop();
    await changeSettings(service, "settings.updateCountrySettings", { vehicleCheckInLog: { autoEntries: true } });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: [] });
    expect(db.all("SELECT checked_out_at IS NULL AS open FROM vehicle_check_ins")).toEqual([{ open: 1 }]);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    expect(db.all("SELECT checked_out_at IS NULL AS open FROM vehicle_check_ins")).toEqual([{ open: 0 }]);
  });

  it("the check-in entry follows the order's status: cancelling closes it, reopening and undoing the cancel open it again", async () => {
    const { service, db, customerId, vehicleId } = await workshop();
    await changeSettings(service, "settings.updateCountrySettings", { vehicleCheckInLog: { autoEntries: true } });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: [] });
    const open = () => db.all("SELECT checked_out_at IS NULL AS open FROM vehicle_check_ins WHERE deleted_at IS NULL");
    const move = async (status: string) =>
      mutate(service, "repairOrders.updateRepairOrderStatus", { id: order.id, status, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    await move("cancelled");
    expect(open()).toEqual([{ open: 0 }]);
    await move("in_progress");
    expect(open()).toEqual([{ open: 1 }]);
    await move("cancelled");
    const [cancel] = db.all("SELECT id FROM activity_log WHERE entity_type = 'repair_order' ORDER BY rowid DESC LIMIT 1") as Array<{ id: string }>;
    await mutate(service, "activity.reverse", { id: cancel!.id });
    expect(open()).toEqual([{ open: 1 }]);
  });

  it("a cancelled order is not invoiced: no parts leave stock and no sale is recorded", async () => {
    const { service, stock, count, customerId, vehicleId, partId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId,
      customerId,
      status: "cancelled",
      items: [{ lineType: "part", inventoryItemId: partId, quantity: 3, unitPrice: 10 }],
    });
    await expect(invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" })).rejects.toMatchObject({
      status: 409,
      message: "Only an open or completed repair order can be invoiced",
    });
    expect(stock()).toBe(20);
    expect([count("customer_sales"), count("invoices")]).toEqual([0, 0]);
  });

  it("issues a repair order's invoice once: the parts go out once and a repeated client mutation id or a second request issues nothing new", async () => {
    const { service, stock, count, partsTaken, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: lines(laborId, partId) });

    const args = { id: order.id, expectedVersion: order.version, paymentMethod: "cash", clientMutationId: crypto.randomUUID() };
    const invoice = await call(service, "invoices.createRepairOrderInvoice", args);
    expect(invoice.id).toMatch(/^INV-/);
    expect(invoice).toMatchObject({ documentKind: "invoice", sourceType: "vehicle_repair_order", documentNumber: "INV-00001" });
    expect(invoice.totals.grossAmount).toBe(86.8);
    expect(invoice.lineItems).toHaveLength(2);
    // The labour line's unit is the same code as on the order's sale, and labels are in the
    // business country's language: English for a file with no country.
    expect(invoice.lineItems.map((line: any) => line.unit)).toEqual(["hour", "pcs"]);
    expect(invoice.sourceMetadata[0]).toEqual({ key: "repairOrderId", value: order.id });
    expect((await call(service, "repairOrders.getRepairOrder", { id: order.id })).status).toBe("invoiced");
    expect(stock()).toBe(18);

    // The order's sale counts in the customer's purchases like any other.
    expect(await call(service, "customers.getCustomer", { id: customerId })).toMatchObject({ totalPurchases: 86.8, totalVisits: 1 });

    expect(await call(service, "invoices.createRepairOrderInvoice", args)).toEqual(invoice);
    const again = await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    expect(again.id).toBe(invoice.id);
    expect(count("invoices")).toBe(1);
    expect(count("customer_sales")).toBe(1);
    expect(partsTaken()).toBe(1);
    expect(stock()).toBe(18);
    expect(await call(service, "customers.getCustomer", { id: customerId })).toMatchObject({ totalPurchases: 86.8, totalVisits: 1 });
  });

  it("invoicing a completed order through its document takes nothing out again", async () => {
    const { service, stock, partsTaken, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: lines(laborId, partId) });
    const completion = { id: order.id, expectedVersion: order.version, clientMutationId: crypto.randomUUID() };
    await call(service, "repairOrders.completeRepairOrder", completion);
    await call(service, "repairOrders.completeRepairOrder", completion);
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    expect(stock()).toBe(18);
    expect(partsTaken()).toBe(1);
  });

  it("editing a completed order keeps its consumed parts consumed, so reopening and completing again takes nothing twice", async () => {
    const { service, stock, customerId, vehicleId, partId, laborId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, status: "in_progress", items: lines(laborId, partId) });
    const completed = await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    await mutate(service, "repairOrders.upsertRepairOrder", {
      id: order.id,
      expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id),
      vehicleId,
      customerId,
      status: "in_progress",
      diagnosis: "Pads were fine",
      items: completed.items.map((item: any) => ({ ...item, id: item.publicId })),
    });
    await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    expect(stock()).toBe(18);
  });

  it("sells a part sent without a price at the item's selling price, and one sent at zero for nothing", async () => {
    const { service, customerId, vehicleId } = await workshop();
    const filter = await mutate(service, "inventory.upsertInventoryItem", { sku: "FLT", name: "Filter", currentStock: 5, costPrice: 4, sellingPrice: 14 });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId,
      customerId,
      items: [
        { lineType: "part", inventoryItemId: filter.id, quantity: 1 },
        { lineType: "part", inventoryItemId: filter.id, quantity: 1, unitPrice: 0 },
      ],
    });
    expect(order.items.map((line: any) => line.unitPrice)).toEqual([14, 0]);
  });

  it("starts a new repair order in estimate when no status is given", async () => {
    const { service, customerId, vehicleId } = await workshop();
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, customerId, items: [] });
    expect(order.status).toBe("estimate");
  });

  it("applies the customer's price list and tax-inclusive flag to catalog labor lines", async () => {
    const { service, customerId, vehicleId, laborId, partId } = await workshop();
    const list = await mutate(service, "priceLists.upsertPriceList", {
      name: "Fleet inclusive",
      adjustmentPercent: -10,
      pricesIncludeTax: true,
      items: [{ catalogItemId: laborId, minQuantity: 1, unitPrice: 62 }],
    });
    const cust = await call(service, "customers.getCustomer", { id: customerId });
    await mutate(service, "customers.upsertCustomer", {
      id: customerId,
      expectedVersion: cust.version,
      fullName: cust.fullName,
      customerType: cust.customerType,
      country: cust.country,
      priceListId: list.id,
    });
    // Labor line uses the customer's tax-inclusive price list (62 gross -> 50 net + 12 VAT at 24%),
    // while the part line still uses the business's tax-exclusive default (10 net + 2.4 VAT -> 12.4 gross).
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId,
      customerId,
      items: [
        { lineType: "labor", productServiceId: laborId, quantity: 1 },
        { lineType: "part", inventoryItemId: partId, quantity: 1, unitPrice: 10 },
      ],
    });
    expect(order.items[0]).toMatchObject({ unitPrice: 62, netAmount: 50, taxAmount: 12, lineTotal: 62 });
    expect(order.items[1]).toMatchObject({ unitPrice: 10, netAmount: 10, taxAmount: 2.4, lineTotal: 12.4 });
    expect(order.subtotalAmount).toBe(60);
    expect(order.vatAmount).toBe(14.4);
    expect(order.totalAmount).toBe(74.4);
  });
});
