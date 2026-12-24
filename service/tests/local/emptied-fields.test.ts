// A field the person empties is saved empty. A form sends an emptied field left out (or null, for a
// save that also makes smaller changes); an update that leaves the column out keeps the old value.
import { describe, expect, it } from "vitest";

import { addLocation, freshBusinessFile, mutate, call } from "./helpers";
import type { RpcName } from "../../../src/shared/rpc-catalogue";

type Fields = Record<string, unknown>;

async function filledFile() {
  const { service } = await freshBusinessFile();
  await addLocation(service);
  const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Anna", country: "GRC" });
  const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Parts Co" });
  const owned = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: customer.publicId, make: "Fiat", model: "Panda" });
  const stock = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A3" });
  const rental = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Kia", model: "Rio" });
  const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "P-1", name: "Part", costPrice: 1 });
  const wash = await mutate(service, "catalog.upsertCatalogItem", { customName: "Wash", itemType: "service", manualTemplate: { templateName: "Wash" } });
  return { service, wash: wash.id, customer: customer.publicId, supplier: supplier.id, owned: owned.publicId, stock: stock.publicId, rental: rental.publicId, item: item.id };
}
type File = Awaited<ReturnType<typeof filledFile>>;

/** Each save with what it needs and every optional text, date and choice its form can empty. */
const FORMS: Array<[save: RpcName, read: RpcName, needs: (file: File) => Fields, optional: Fields]> = [
  ["suppliers.upsertSupplier", "suppliers.getSupplier", () => ({ name: "Mill" }), {
    legalName: "Mill SA", taxId: "123", taxOffice: "A", email: "a@example.com", phone: "+302101234567", mobile: "+306912345678", website: "https://example.com",
    address: "Street 1", city: "Athens", postalCode: "10431", region: "Attica", country: "GRC", bankName: "Bank", bankIban: "GR1601101250000000012300695",
    creditLimit: 50, rating: 4, notes: "Note",
  }],
  ["vehicles.upsertVehicle", "vehicles.getVehicle", () => ({ make: "Opel", model: "Corsa" }), {
    vin: "W0L00000000000001", licensePlate: "ABC-1234", year: 2020, trim: "GT", bodyType: "sedan", fuelType: "petrol", transmission: "manual", color: "Red",
    engineSizeCc: 1200, enginePowerKw: 60, driveType: "fwd", mileage: 10, firstRegistrationDate: "2020-01-01", nextServiceDueDate: "2027-01-01",
    nextServiceDueMileage: 20, inspectionDueDate: "2027-02-01", insuranceExpiryDate: "2027-03-01", notes: "Note",
  }],
  ["bookings.upsertBooking", "bookings.getBooking", () => ({ guestName: "Eva", checkInDate: "2026-12-01", checkOutDate: "2026-12-03", totalPrice: 100 }), {
    platformBookingId: "HM1", propertyName: "Flat", guestEmail: "e@example.com", guestPhone: "+302101234567", guestCountry: "GRC", guestTaxId: "123",
    guestServiceFee: 1, hostServiceFee: 2, grossRevenue: 3,
  }],
  ["personnel.upsertPersonnel", "personnel.getPersonnel", () => ({ firstName: "Nia", lastName: "Doe", employmentType: "full_time", employmentStatus: "active" }), {
    preferredName: "N", department: "Shop", startDate: "2020-01-01", endDate: "2027-01-01", calendarColor: "#112233", payType: "salary", salaryAmount: 900,
    email: "n@example.com", phone: "+302101234567", taxId: "123", socialInsuranceNumber: "456", emergencyContactName: "Max", emergencyContactPhone: "+302101234568", notes: "Note",
  }],
  ["repairOrders.upsertRepairOrder", "repairOrders.getRepairOrder", (file) => ({ vehicleId: file.owned }), {
    mileageAtService: 10, complaint: "Noise", diagnosis: "Belt", recommendation: "Replace", serialNumber: "SN1", notes: "Note",
  }],
  ["vehicleSalesListings.upsertVehicleSalesListing", "vehicleSalesListings.getVehicleSalesListing", (file) => ({ vehicleId: file.stock }), {
    acquisitionCost: 1, acquisitionDate: "2026-01-01", acquisitionSource: "auction", askingPrice: 9, minimumPrice: 8, description: "Clean", featurePoints: ["ABS"],
  }],
  ["rentalAgreements.upsertRentalAgreement", "rentalAgreements.getRentalAgreement", (file) => ({
    vehicleId: file.rental, customerId: file.customer, pickupAt: "2026-12-01T10:00", expectedReturnAt: "2026-12-02T10:00", dailyRate: 10,
  }), { pickupMileage: 5, depositAmount: 6, pickupLocation: "Shop", returnLocation: "Airport", damageNotes: "Scratch", notes: "Note" }],
  ["serviceAppointments.upsertServiceAppointment", "serviceAppointments.getServiceAppointment", () => ({ scheduledStart: "2026-12-01T10:00", scheduledEnd: "2026-12-01T11:00" }), {
    customerName: "Walk in", customerPhone: "+302101234567", customerEmail: "w@example.com", bayLabel: "Bay 1", notes: "Note",
  }],
  ["inventory.upsertInventoryItem", "inventory.getInventoryItem", () => ({ sku: "X-1", name: "X" }), {
    barcode: "123", description: "Text", weightKg: 1, wholesalePrice: 2, sellingPrice: 3, warrantyMonths: 12, notes: "Note",
  }],
  ["catalog.upsertCatalogItem", "catalog.getCatalogItem", () => ({ customName: "Wash", itemType: "service", manualTemplate: { categoryCode: "45", categoryLabel: "Cars", templateName: "Wash" } }), {
    notes: "Note",
  }],
  ["customers.upsertCustomer", "customers.getCustomer", () => ({ fullName: "Bo", country: "GRC" }), {
    email: "b@example.com", phone: "+302101234567", taxId: "123", address: "Street 1", city: "Athens", postalCode: "10431", companyName: "Bo Ltd", notes: "Note", creditLimit: 5,
  }],
  ["quotes.upsertQuote", "quotes.getQuote", (file) => ({ issueDate: "2026-12-01", items: [{ catalogItemId: file.wash, quantity: 1 }] }), { validUntil: "2026-12-31", notes: "Note" }],
];

/** The window always sends these, null for none; left out, they stay. */
const KEPT_LEFT_OUT = ["warrantyMonths"];

describe("a field the person empties", () => {
  it.each(FORMS)("%s saves it empty, left out or null", async (save, read, needs, optional) => {
    const file = await filledFile();
    const required = needs(file);
    for (const emptied of [{}, Object.fromEntries(Object.keys(optional).map((name) => [name, null]))]) {
      const added = await mutate(file.service, save, { ...required, ...optional });
      const id = added.publicId ?? added.id;
      const before = await call(file.service, read, { id });
      expect(before).toMatchObject(optional);

      await mutate(file.service, save, { ...required, ...emptied, id, expectedVersion: before.version });

      const after = await call(file.service, read, { id });
      const kept = Object.keys(optional).filter((name) => (name in emptied || !KEPT_LEFT_OUT.includes(name)) && after[name] != null && after[name] !== "" && !(Array.isArray(after[name]) && !after[name].length));
      expect(kept).toEqual([]);
      await mutate(file.service, `${save.split(".")[0]}.${RPC_DELETES[save.split(".")[0]!]}` as RpcName, { id });
    }
  });

  it("empties a calendar event's end, place, texts and colour", async () => {
    const { service } = await filledFile();
    const optional = { endAt: "2026-12-01T11:00", description: "Text", location: "Office", color: "#112233" };
    const added = await mutate(service, "calendar.upsertCalendarEvent", { title: "Meeting", startAt: "2026-12-01T10:00", ...optional });
    const event = async () =>
      (await call(service, "calendar.listCalendarPageData", { from: "2026-11-30", to: "2026-12-02" })).events.find((one: { title: string }) => one.title === "Meeting");
    const { endAt, ...shown } = optional;
    expect(await event()).toMatchObject({ ...shown, end: expect.stringContaining(endAt) });

    await mutate(service, "calendar.upsertCalendarEvent", { id: added.recordId, title: "Meeting", startAt: "2026-12-01T10:00", expectedVersion: added.version });

    const after = await event();
    expect([after.end, after.description, after.location]).toEqual([undefined, undefined, undefined]);
    expect(after.color).not.toBe("#112233"); // its calendar's colour again
  });

  // An order's save also makes smaller changes (its payment), so there a field left out stays.
  it("empties an order's date and notes sent as null, and keeps those left out", async () => {
    const { service, supplier, item } = await filledFile();
    const optional = { expectedDate: "2026-12-20", notes: "Note", internalNotes: "Inner", paymentReference: "Ref", shippingAddress: "Dock", paymentMethod: "cash" };
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier, items: [{ itemId: item, quantityOrdered: 1, unitPrice: 5 }], ...optional });

    const paid = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: order.id, paymentStatus: "paid", expectedVersion: order.version });
    expect(paid).toMatchObject({ ...optional, paymentStatus: "paid" });

    const emptied = Object.fromEntries(Object.keys(optional).map((name) => [name, null]));
    const after = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: order.id, ...emptied, paymentStatus: null, expectedVersion: paid.version });
    expect(Object.keys(optional).filter((name) => after[name] != null)).toEqual([]);
    expect(after.paymentStatus).toBe("paid"); // an order always has one
  });
});

const RPC_DELETES: Record<string, string> = {
  suppliers: "deleteSupplier", vehicles: "deleteVehicle", bookings: "deleteBooking", personnel: "deletePersonnel", repairOrders: "deleteRepairOrder",
  vehicleSalesListings: "deleteVehicleSalesListing", rentalAgreements: "deleteRentalAgreement", serviceAppointments: "deleteServiceAppointment",
  inventory: "deleteInventoryItem", catalog: "deleteCatalogItem", customers: "deleteCustomer", quotes: "deleteQuote",
};

describe("a choice the form does not show", () => {
  it("stays through an edit: an inactive supplier or item, an appointment's source", async () => {
    const { service, item } = await filledFile();
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Old", status: "inactive" });
    await mutate(service, "suppliers.upsertSupplier", { id: supplier.id, name: "Old Co", expectedVersion: supplier.version });
    expect(await call(service, "suppliers.getSupplier", { id: supplier.id })).toMatchObject({ name: "Old Co", status: "inactive" });

    const off = await mutate(service, "inventory.upsertInventoryItem", { id: item, sku: "P-1", name: "Part", status: "inactive", expectedVersion: 1 });
    await mutate(service, "inventory.upsertInventoryItem", { id: item, sku: "P-1", name: "Part 1", expectedVersion: off.version });
    expect(await call(service, "inventory.getInventoryItem", { id: item })).toMatchObject({ name: "Part 1", status: "inactive" });

    const at = { scheduledStart: "2026-12-01T10:00", scheduledEnd: "2026-12-01T11:00", customerName: "Walk in" };
    const booked = await mutate(service, "serviceAppointments.upsertServiceAppointment", { ...at, source: "phone" });
    const saved = await mutate(service, "serviceAppointments.upsertServiceAppointment", { ...at, id: booked.publicId, expectedVersion: booked.version });
    expect(saved.source).toBe("phone");
  });
});

describe("a document's lines", () => {
  it("stay in the order they were entered, through every edit", async () => {
    const { service, supplier, owned } = await filledFile();
    const names = Array.from({ length: 8 }, (_, n) => `Line ${n}`);
    const catalog: string[] = [];
    const parts: string[] = [];
    for (const name of names) {
      catalog.push((await mutate(service, "catalog.upsertCatalogItem", { customName: name, itemType: "service", defaultPrice: 1, manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: name } })).id);
      parts.push((await mutate(service, "inventory.upsertInventoryItem", { sku: name, name, costPrice: 1 })).id);
    }
    const quote = await mutate(service, "quotes.upsertQuote", { items: catalog.map((catalogItemId) => ({ catalogItemId, quantity: 1 })) });
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier, items: parts.map((itemId) => ({ itemId, quantityOrdered: 1 })) });
    const repair = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId: owned, items: catalog.map((productServiceId, n) => ({ lineType: "labor", productServiceId, description: names[n], quantity: 1 })),
    });

    const quoteLines = async () => (await call(service, "quotes.getQuote", { id: quote.id })).items.map((line: { name: string }) => line.name);
    expect(await quoteLines()).toEqual(names);
    expect((await call(service, "quotes.listQuotes"))[0].itemNames).toEqual(names);
    expect((await call(service, "purchaseOrders.getPurchaseOrder", { id: order.id })).items.map((line: { itemId: string }) => line.itemId)).toEqual(parts);
    expect((await call(service, "repairOrders.getRepairOrder", { id: repair.publicId })).items.map((line: { description: string }) => line.description)).toEqual(names);

    const turned = [...catalog].reverse();
    await mutate(service, "quotes.upsertQuote", { id: quote.id, items: turned.map((catalogItemId) => ({ catalogItemId, quantity: 1 })), expectedVersion: quote.version });
    expect(await quoteLines()).toEqual([...names].reverse());
  });
});
