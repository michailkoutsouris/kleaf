// What an agent is told beside a change that went through (agent-notes.ts), and how the tools keep
// a change to what the agent meant: lines edited by their id, a payment by its amount, a call sent
// twice saved once. Each on a small business of its own.
import { describe, expect, it } from "vitest";

import { mutate } from "./helpers";
import { noted, shop } from "./agent-shop";

describe("the lines of a record", () => {
  it("keep what is left out of a line sent with its id, for an agent that cannot see the price too", async () => {
    const { run, change, update, wash, wax, tokens } = await shop();
    const { result: quote } = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1, unitPrice: 17, notes: "Van" }, { catalogItemId: wax.id, quantity: 1 }] });
    const [first, second] = quote.items;

    const edited = await update("quotes.upsertQuote", quote, { items: [{ id: first.id, quantity: 3 }, { id: second.id }] });
    expect(edited.result.items).toMatchObject([{ quantity: 3, unitPrice: 17, notes: "Van" }, { quantity: 1, unitPrice: 35 }]);
    // Of a long list only the lines that differ are shown.
    expect(edited.changed.items).toMatchObject({ removed: [{ quantity: 1, unitPrice: 17 }], added: [{ quantity: 3, unitPrice: 17 }], unchanged: 1 });

    const blind = await update("quotes.upsertQuote", edited.result, { items: [{ id: edited.result.items[0].id, quantity: 4 }] }, {}, tokens.blind);
    expect(noted(blind)).toContain("items: 1 of the 2 lines there were not sent, so they are removed.");
    expect(JSON.stringify(blind)).not.toMatch(/unitPrice|\b17\b/);
    const after = (await run("read_records", { operation: "quotes.getQuote", arguments: { id: quote.id } })).result;
    expect(after.items).toMatchObject([{ quantity: 4, unitPrice: 17, notes: "Van" }]);
  });

  it("are priced anew when they are for another item, and are never doubled or lost by a mistake", async () => {
    const { change, update, refused, wash, wax } = await shop();
    const { result: quote } = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1, unitPrice: 17 }] });
    const line = quote.items[0].id;

    expect((await update("quotes.upsertQuote", quote, { items: [{ id: line, catalogItemId: wax.id, quantity: 1 }] }, { check: true })).result.items).toMatchObject([{ unitPrice: 35 }]);
    expect(await refused(update("quotes.upsertQuote", quote, { items: [{ id: "QUI-NOTHERE", catalogItemId: wash.id, quantity: 1 }] }))).toMatchObject({
      details: { fields: [{ field: "items[0].id", problem: expect.stringContaining("not a line of this record"), allowed: [line] }] },
    });
    expect(await refused(update("quotes.upsertQuote", quote, { items: [{ catalogItemId: wash.id, quantity: 2 }] }))).toMatchObject({
      details: { fields: [{ field: "items[0].id", problem: expect.stringContaining(line) }] },
    });
  });
});

describe("a sale", () => {
  it("says that it counts as paid, and takes a payment by its amount", async () => {
    const { change, update, wash } = await shop();
    const { result: sale, ...answer } = await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    expect(sale).toMatchObject({ amount: 100, paymentStatus: "paid" });
    expect(noted(answer)).toContain("Recorded as paid in full");

    const part = await update("customerSales.upsertCustomerSale", sale, { paidAmount: 40 });
    expect(part.changed).toEqual({ paymentStatus: { from: "paid", to: "partial" }, paidAmount: { from: 100, to: 40 }, payments: expect.objectContaining({ added: [expect.objectContaining({ amount: 40 })] }) });
    expect(noted(part)).toContain("No customer is on this sale");
    const all = await update("customerSales.upsertCustomerSale", part.result, { paidAmount: 100 });
    expect(all.result).toMatchObject({ paymentStatus: "paid", paidAmount: 100 });

    const more = await update("customerSales.upsertCustomerSale", all.result, { items: [{ id: all.result.items[0].id, quantity: 6 }], date: "2027-02-01" });
    // Paid in full before, it owes the difference now: nobody paid that.
    expect(more.result).toMatchObject({ amount: 120, paidAmount: 100, paymentStatus: "partial" });
    expect(noted(more)).toMatch(/its total went up: 20 is owed now[\s\S]*customerSales\.recordPayment[\s\S]*dated in the future \(2027-02-01\)/);
    const settled = await change("customerSales.recordPayment", { id: sale.id, expectedVersion: more.result.version, date: "2026-12-24", amount: 20, paymentMethod: "card" });
    expect(settled).toMatchObject({ saved: true, result: { paymentStatus: "paid", paidAmount: 120, paymentId: expect.stringMatching(/^PAY-/) } });
    // It is compared with the payment it made, not with the sale it is on.
    expect(noted(settled)).not.toMatch(/Saved otherwise|own form|Not kept/);
  });

  it("takes back goods, and says who hands over the money and what was kept of the return", async () => {
    const { change, wash } = await shop();
    const { result: sale } = await change("customerSales.upsertCustomerSale", { date: "2026-12-20", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const back = await change("customerSales.recordReturn", { id: sale.id, expectedVersion: sale.version, date: "2026-12-24", notes: "Wrong size", lines: [{ id: sale.items[0].id, quantity: 1 }] });
    expect(back).toMatchObject({ saved: true, result: { returnedAmount: 20, returns: [{ date: "2026-12-24", notes: "Wrong size", refundAmount: 20 }] } });
    expect(noted(back)).toContain("20 is recorded as paid back by cash, as the sale was paid (no refundMethod was sent): the person hands it over.");
    // It is compared with the return it made, not with the sale it is on.
    expect(noted(back)).not.toMatch(/own form|Not kept/);
    // Nothing is paid back of an unpaid sale: the way it would have been is not called lost.
    const { result: open } = await change("customerSales.upsertCustomerSale", { date: "2026-12-20", paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const owed = await change("customerSales.recordReturn", { id: open.id, expectedVersion: open.version, date: "2026-12-24", refundMethod: "cash", lines: [{ id: open.items[0].id, quantity: 1 }] });
    expect(noted(owed)).toContain("Nothing is paid back");
    expect(noted(owed)).not.toMatch(/Not kept/);
  });

  it("lowered under what is paid is refused without its amounts for an agent that sees no prices", async () => {
    const { change, failure, tokens, wash } = await shop();
    const { result: sale } = await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const lower = { operation: "customerSales.upsertCustomerSale", id: sale.id, version: sale.version, set: { items: [{ id: sale.items[0].id, quantity: 4 }] }, check: true };
    expect((await failure("update_record", lower)).message).toContain("100.00 EUR is already paid");
    const blind = await failure("update_record", lower, tokens.blind);
    expect(blind.message).toBe("… is already paid, which is more than the total of …. Lower or remove a payment first");
    expect(blind.next).toContain("If you may not");
  });

  it("from a quote says that it is unpaid, and that the quote had run out", async () => {
    const { change, wash } = await shop();
    const { result: quote } = await change("quotes.upsertQuote", { issueDate: "2026-11-01", validUntil: "2026-12-01", items: [{ catalogItemId: wash.id, quantity: 1 }] });
    const answer = await change("quotes.convertToSale", { id: quote.id, expectedVersion: quote.version });
    expect(noted(answer)).toMatch(/is recorded as unpaid, by \w+ \(none was sent\)/);
    expect(noted(answer)).toContain("The quote was only valid until 2026-12-01.");
    // The answer is about the quote and its sale: the quote's own version comes beside it.
    expect(answer.record).toEqual({ id: quote.id, version: quote.version + 1, status: "accepted" });
  });
});

describe("a new record", () => {
  it("that looks like one already there is said to, by what they share", async () => {
    const { change, update } = await shop();
    const { result: first } = await change("customers.upsertCustomer", { fullName: "Eleni Georgiou", phone: "+302101234567", country: "GR" });
    const second = await change("customers.upsertCustomer", { fullName: "E. Georgiou", phone: "210 123 4567", country: "GR" });
    expect(noted(second)).toContain(`This may be a double of a customer that is already there: ${first.id} (Eleni Georgiou) has the same phone.`);
    // An edit is told only of what it changed itself.
    const edited = await update("customers.upsertCustomer", second.result, { notes: "Prefers mornings" });
    expect(edited.notes).toBeUndefined();

    const { result: lead } = await change("crm.upsertLead", { title: "Uniforms", contactName: "Eleni Georgiou", source: "phone" });
    expect(noted(await change("crm.convertLead", { id: lead.id, expectedVersion: lead.version }))).toContain(`${first.id} (Eleni Georgiou) has the same name`);
  });

  it("that will be sold at nothing or never run low is said to be so, but never what a grant hides", async () => {
    const { change, tokens } = await shop();
    const item = { sku: "FLT-1", name: "Cabin filter", unit: "pcs", currentStock: 0 };
    expect(noted(await change("inventory.upsertInventoryItem", item))).toMatch(/no selling price[\s\S]*no minimum stock/);
    const blind = await change("inventory.upsertInventoryItem", { ...item, sku: "FLT-2", name: "Oil filter" }, {}, tokens.blind);
    expect(noted(blind)).toContain("no minimum stock");
    expect(noted(blind)).not.toContain("price:");
  });
});

describe("the calendar", () => {
  it("books what was asked, and says when nobody would be there", async () => {
    const { change } = await shop();
    const hours = Object.fromEntries(["1", "2", "3", "4", "5"].map((day) => [day, { open: true, from: "10:00", to: "18:00", breakFrom: "14:00", breakTo: "15:00" }]));
    const { result: maria } = await change("personnel.upsertPersonnel", { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active", workingHours: hours });
    const book = (scheduledStart: string, more: Record<string, unknown> = {}) =>
      change("serviceAppointments.upsertServiceAppointment", { customerName: "Anna", personnelId: maria.id, scheduledStart, durationMinutes: 60, ...more }, { check: true }).then(noted);

    expect(await book("2026-12-29T09:30")).toContain("outside Maria Papadaki's hours that day (10:00 to 18:00)");
    expect(await book("2026-12-29T13:30")).toContain("falls in Maria Papadaki's break (14:00 to 15:00)");
    expect(await book("2026-12-27T11:00")).toContain("Maria Papadaki does not work on 2026-12-27.");
    expect(await book("2026-12-24T10:30")).toContain("The appointment is in the past (it is 2026-12-24T12:00 now).");
    expect(await book("2026-12-29T11:00", { personnelId: null })).toContain("No staff member is on it");
    expect((await book("2026-12-29T11:00")).split("\n")).toHaveLength(1); // only that it was a check
  });

  it("takes a time only as the business's own", async () => {
    const { change, refused } = await shop();
    expect(await refused(change("serviceAppointments.upsertServiceAppointment", { customerName: "Anna", scheduledStart: "2026-12-29T11:00:00Z" }))).toMatchObject({
      code: "VALIDATION_ERROR",
      details: { fields: [{ field: "scheduledStart", problem: expect.stringContaining("no time zone") }] },
    });
  });

  it("says when a stay or a rental falls on one that is there", async () => {
    const { change, update } = await shop();
    const stay = { propertyName: "Sea view", checkInDate: "2026-12-28", checkOutDate: "2026-12-31", totalPrice: 240 };
    const { result: first } = await change("bookings.upsertBooking", { guestName: "Anna Weber", ...stay });
    const second = await change("bookings.upsertBooking", { guestName: "Nikos", ...stay, checkInDate: "2026-12-30", checkOutDate: "2027-01-02" });
    expect(noted(second)).toContain(`The same nights are already taken at Sea view: ${first.id}, Anna Weber (2026-12-28 to 2026-12-31).`);
    const moved = await update("bookings.upsertBooking", second.result, { checkInDate: "2026-12-31" });
    expect(noted(moved)).not.toContain("already taken"); // one leaves on the day the other comes
    expect(noted(moved)).toContain("The dates changed and the price and tourist tax did not");

    const { result: customer } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    const { result: van } = await change("vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "Ducato", licensePlate: "ABC-1234" });
    const rent = (pickupAt: string, expectedReturnAt: string) => change("rentalAgreements.upsertRentalAgreement", { vehicleId: van.id, customerId: customer.id, pickupAt, expectedReturnAt, dailyRate: 40 });
    const { result: rental } = await rent("2026-12-28", "2027-01-02");
    expect(noted(await rent("2027-01-01", "2027-01-03"))).toContain(`${rental.id} (2026-12-28 to 2027-01-02)`);
    expect(noted(await rent("2027-01-05", "2027-01-06"))).toBe("");
  });
});

describe("orders and stock", () => {
  it("say what is still to come, what was not ordered and what runs low", async () => {
    const { change } = await shop();
    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts", country: "GR" });
    const add = (sku: string, name: string) => change("inventory.upsertInventoryItem", { sku, name, unit: "pcs", sellingPrice: 5, costPrice: 2, minimumStock: 5, currentStock: 0 }).then(({ result }) => result);
    const bolt = await add("B-8", "Bolt M8");
    const nut = await add("N-8", "Nut M8");
    const { result: order } = await change("purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, items: [{ itemId: bolt.id, quantityOrdered: 20, unitPrice: 2 }] });
    const ordered = await change("purchaseOrders.updatePurchaseOrderStatus", { id: order.id, status: "ordered", expectedVersion: order.version });
    expect(noted(ordered)).toContain("the person places the order themselves");

    const draft = await change("purchaseOrders.createReplenishmentDraft", {});
    expect(noted(draft)).toMatch(/Not ordered, for want of a primary supplier: Nut M8\.[\s\S]*enough is on an order already.*: Bolt M8 \(20\)/);

    const some = await change("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: ordered.result.version, items: [{ orderItemId: order.items[0].id, quantityReceived: 12 }] });
    expect(noted(some)).toContain("Still to arrive: 8 of Bolt M8.");
    expect(some.record).toEqual({ id: order.id, version: ordered.result.version + 1, status: "partial" });

    const out = await change("inventory.createStockMovement", { itemId: bolt.id, movementType: "out", quantity: 8 });
    expect(noted(out)).toContain("Bolt M8 is at or under its minimum: 4 pcs left, and the minimum is 5.");
    expect(nut.id).toMatch(/^ITM-/);
  });
});

describe("a rental and a vehicle for sale", () => {
  async function fleet() {
    const kleaf = await shop();
    const { result: customer } = await kleaf.change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    const vehicle = async (ownership: string, licensePlate: string, more: Record<string, unknown> = {}) =>
      (await kleaf.change("vehicles.upsertVehicle", { ownership, make: "Fiat", model: "Ducato", licensePlate, ...more })).result;
    return { ...kleaf, customer, vehicle };
  }

  it("say what closing one leaves to be settled, and that closing it again does nothing", async () => {
    const { change, run, customer, vehicle, tokens } = await fleet();
    const van = await vehicle("rental_fleet", "ABC-1234");
    const { result: rental } = await change("rentalAgreements.upsertRentalAgreement", {
      vehicleId: van.id, customerId: customer.id, pickupAt: "2026-12-20", expectedReturnAt: "2026-12-24", dailyRate: 40, depositAmount: 100, pickupMileage: 5000,
    });
    const close = (more: Record<string, unknown> = {}, input: Record<string, unknown> = {}, token?: string) =>
      change("invoices.createVehicleRentalInvoice", { id: rental.id, expectedVersion: rental.version, actualReturnAt: "2026-12-24", returnMileage: 5400, ...more }, input, token);

    expect(noted(await close({ actualReturnAt: "2026-12-27", returnMileage: 4000 }, { check: true }))).toMatch(
      /recorded as paid in full, by \w+ \(none was sent\)[\s\S]*return is in the future \(2026-12-27\)[\s\S]*at the return \(4000\) is below the one at the pickup \(5000\)[\s\S]*deposit of 100/,
    );
    expect(noted(await close({ actualReturnAt: "2026-12-19" }, { check: true }))).toContain("The return (2026-12-19) is before the pickup (2026-12-20).");
    const blind = noted(await close({}, { check: true }, tokens.blind));
    expect(blind).toContain("if it is still owed, tell the person");
    expect(blind).not.toMatch(/deposit|\b100\b|paymentStatus/);

    const done = await close();
    expect(done).toMatchObject({ saved: true, result: { documentNumber: null } });
    expect(noted(done)).toMatch(new RegExp(`left as a draft with no number[\\s\\S]*The sale ${done.result.sourceSaleId} is recorded as paid in full.*paymentStatus to unpaid on ${done.result.sourceSaleId}`));
    // The sale can be put right as the note says.
    const [sale] = (await run("read_records", { operation: "customerSales.listCustomerSales", where: { id: done.result.sourceSaleId } })).result;
    expect((await run("update_record", { operation: "customerSales.upsertCustomerSale", id: sale.id, version: sale.version, set: { paymentStatus: "unpaid" } })).changed).toMatchObject({ paymentStatus: { from: "paid", to: "unpaid" } });

    const again = await close({ returnMileage: 9999, expectedVersion: rental.version + 1 });
    expect(again).toMatchObject({ saved: false, result: { id: done.result.id } });
    expect(noted(again)).toBe("This was done already: the result is what was there, and nothing you sent was used or saved.");
  });

  it("say when the vehicle is still out, is listed twice, or is there already", async () => {
    const { service, change, refused, customer, vehicle } = await fleet();
    const van = await vehicle("rental_fleet", "ABC-1234");
    const rent = (pickupAt: string, expectedReturnAt: string, more: Record<string, unknown> = {}) =>
      change("rentalAgreements.upsertRentalAgreement", { vehicleId: van.id, customerId: customer.id, pickupAt, expectedReturnAt, dailyRate: 40, ...more });
    const { result: late } = await rent("2026-12-10", "2026-12-20", { agreementStatus: "active" });
    expect(noted(await rent("2026-12-23", "2026-12-26", { dailyRate: 0 }))).toMatch(new RegExp(`${late.id} \\(2026-12-10 to 2026-12-24, late and still out\\)[\\s\\S]*no daily rate`));

    const car = await vehicle("dealer_stock", "XYZ-5678");
    const list = (more: Record<string, unknown>) => change("vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: car.id, listingStatus: "available", ...more });
    const { result: first } = await list({ askingPrice: 9000, minimumPrice: 8500 });
    expect(noted(await list({ askingPrice: 8000, minimumPrice: 8500 }))).toMatch(new RegExp(`already has a listing: ${first.id} \\(available\\)[\\s\\S]*asking price \\(8000\\) is below`));
    const sell = (more: Record<string, unknown>) => change("invoices.createVehicleSaleInvoice", { id: first.id, expectedVersion: first.version, ...more }, { check: true });
    expect(noted(await sell({ soldToCustomerId: customer.id, soldPrice: 8000 }))).toContain("The price (8000) is below the least the listing may sell for (8500).");
    expect(await refused(sell({}))).toMatchObject({ code: "VALIDATION_ERROR", next: expect.stringContaining("soldToCustomerId and soldPrice") });

    const { result: twin, ...answer } = await change("vehicles.upsertVehicle", { ownership: "customer", customerId: customer.id, make: "Fiat", model: "Ducato", licensePlate: "abc 1234" });
    expect(noted(answer)).toContain(`${van.id} (`);
    expect(noted(answer)).toContain("has the same plate");
    expect(twin.id).not.toBe(van.id);
    await service.lock();
  });

  it("say when the vehicle is out on one today or is in for repair, whichever is saved second", async () => {
    const { change, customer, vehicle } = await fleet();
    const van = await vehicle("rental_fleet", "ABC-1234");
    const rent = (pickupAt: string, expectedReturnAt: string, more: Record<string, unknown> = {}) =>
      change("rentalAgreements.upsertRentalAgreement", { vehicleId: van.id, customerId: customer.id, pickupAt, expectedReturnAt, dailyRate: 40, ...more });
    const repair = (openedAt: string, input: Record<string, unknown> = {}) => change("repairOrders.upsertRepairOrder", { vehicleId: van.id, openedAt }, input);

    // Late, so it is not there to be rented out again today; tomorrow it may be.
    const { result: late } = await rent("2026-12-10T10:00", "2026-12-20T10:00", { agreementStatus: "active" });
    const out = `${late.id} (2026-12-10T10:00 to 2026-12-24, late and still out)`;
    expect(noted(await rent("2026-12-24T18:00", "2026-12-26T18:00", { agreementStatus: "cancelled" }))).toBe("");
    const { result: next, ...answer } = await rent("2026-12-24T18:00", "2026-12-26T18:00");
    expect(noted(answer)).toContain(`already rented for some of these days: ${out}. Tell the person.`);

    const { result: order, ...opened } = await repair("2026-12-24");
    expect(noted(opened)).toBe(`The vehicle is out on rental the day the order was opened: ${next.id} (2026-12-24T18:00 to 2026-12-26T18:00); ${out}. Tell the person.`);
    expect(noted(await repair("2027-01-08", { check: true }))).toContain(`The vehicle already has an open repair order: ${order.id} (opened 2026-12-24). Tell the person.`);
    expect(noted(await rent("2027-02-01", "2027-02-04"))).toBe(`The vehicle has an open repair order: ${order.id} (opened 2026-12-24). Tell the person.`);
  });
});

describe("a repair order the customer accepted", () => {
  it("records their yes to a new total by its own operation, which an edit's note names", async () => {
    const { change, update, wash } = await shop();
    const { result: van } = await change("vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "Ducato", licensePlate: "ABC-1234" });
    const { result: order } = await change("repairOrders.upsertRepairOrder", { vehicleId: van.id, status: "approved", items: [{ lineType: "labor", productServiceId: wash.id, quantity: 1 }] });
    expect(order).toMatchObject({ totalAmount: 20, acceptedTotal: 20 });
    const more = await update("repairOrders.upsertRepairOrder", order, { items: [{ id: order.items[0].id, quantity: 2 }] });
    expect(noted(more)).toBe("");

    const edited = await update("repairOrders.upsertRepairOrder", more.result, { status: "approved" });
    expect(edited.result).toMatchObject({ totalAmount: 40, acceptedTotal: 20 });
    expect(noted(edited)).toContain("send approved with repairOrders.updateRepairOrderStatus");
    const again = await change("repairOrders.updateRepairOrderStatus", { id: order.id, status: "approved", expectedVersion: edited.result.version });
    expect(again).toMatchObject({ saved: true, result: { totalAmount: 40, acceptedTotal: 40 } });
    expect(noted(again)).toBe("");
  });
});

describe("the shop's days", () => {
  it("say when a shift falls on another, or on a day off", async () => {
    const { change, refused } = await shop();
    const { result: maria } = await change("personnel.upsertPersonnel", { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active" });
    const shift = (date: string, startTime: string, endTime: string, personnelId = maria.id) => change("shifts.upsertShift", { personnelId, date, startTime, endTime });
    const { result: night } = await shift("2026-12-28", "22:00", "06:00");
    expect(noted(await shift("2026-12-29", "05:00", "13:00"))).toContain(`Maria Papadaki already has a shift then: ${night.id} (2026-12-28, 22:00 to 06:00).`);
    expect((await shift("2026-12-30", "09:00", "17:00")).notes).toBeUndefined();
    expect(noted(await shift("2027-01-03", "09:00", "17:00"))).toContain("Maria Papadaki does not work on 2027-01-03."); // a Sunday
    expect(await refused(shift("2026-12-30", "09:00", "17:00", "Maria"), "shifts.upsertShift")).toMatchObject({ code: "RECORD_NOT_FOUND", message: "Personnel not found" });
  });

  it("say when hours on a job are dated ahead", async () => {
    const { change, tokens } = await shop();
    const { result: maria } = await change("personnel.upsertPersonnel", { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active" });
    const { result: van } = await change("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Fiat", model: "Ducato", licensePlate: "ABC-1234" });
    const { result: order } = await change("repairOrders.upsertRepairOrder", { vehicleId: van.id, openedAt: "2026-12-24" });
    const work = (date: string, token?: string) => change("repairOrders.upsertJobHours", { repairOrderId: order.id, personnelId: maria.id, date, hours: 2 }, {}, token);
    expect((await work("2026-12-24")).notes).toBeUndefined();
    for (const token of [tokens.seeing, tokens.adding]) {
      expect(noted(await work("2027-12-24", token))).toContain("The hours are dated in the future (2027-12-24).");
    }
  });

  it("say when the register does not add up with the day's sales", async () => {
    const { service, change, wash } = await shop();
    const [{ id: locationId }] = (await service.dispatch("locations.listLocations", {}, "desktop")) as Array<{ id: string }>;
    await change("customerSales.upsertCustomerSale", { date: "2026-12-23", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const count = (cashSales: number, closingCash: number) =>
      change("registerClosures.upsertRegisterClosure", { date: "2026-12-23", locationId, openingCash: 50, cashSales, cardSales: 0, totalSales: cashSales, closingCash }, { check: true }).then(noted);
    expect(await count(100, 150)).not.toContain("add up");
    expect(await count(0, 0)).toContain("total takings 0, and 100 expected; cash in the drawer 0, and 150 expected");
  });
});

describe("what a grant hides", () => {
  it("is not told by the notes of a sale", async () => {
    const { change, update, run, wash, tokens } = await shop();
    const { result: sale, ...answer } = await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 5 }] }, {}, tokens.blind);
    expect(noted(answer)).toMatch(/^Recorded as paid in full\. You cannot see or set what was paid/);
    const more = await update("customerSales.upsertCustomerSale", sale, { items: [{ id: sale.items[0].id, quantity: 6 }] }, {}, tokens.blind);
    expect(noted(more)).toContain("ask the person to check what was paid");
    const [now] = (await run("read_records", { operation: "customerSales.listCustomerSales" })).result;
    const owed = await update("customerSales.upsertCustomerSale", now, { paymentStatus: "unpaid" });
    expect(noted(await update("customerSales.upsertCustomerSale", owed.result, { notes: "x" }, {}, tokens.blind))).not.toMatch(/owes|customer is on/);
  });

  it("is said where the task needs it, instead of sending the agent round in circles", async () => {
    const { change, refused, tokens } = await shop();
    const rent = change("recurringExpenses.upsertRecurringExpense", { name: "Rent", nextDueDate: "2027-01-01" }, {}, tokens.blind);
    expect(await refused(rent)).toMatchObject({ code: "AGENT_NOT_ALLOWED", retry: "after_person", message: expect.stringContaining("needs amount") });
    expect(await refused(change("priceLists.upsertPriceList", { name: "Wholesale" }, {}, tokens.blind))).toMatchObject({ code: "AGENT_NOT_ALLOWED", retry: "after_person" });
  });

  it("is every record but its id, where reading is off", async () => {
    const { service, change, update, refused, tokens } = await shop();
    const { result: first } = await change("customers.upsertCustomer", { fullName: "Eleni Georgiou", phone: "+302101234567", country: "GR" });
    const added = await change("customers.upsertCustomer", { fullName: "Eleni Georgiou", phone: "+302101234567", country: "GR" }, {}, tokens.adding);
    expect(added).toEqual({ saved: true, notes: ["Only ids and versions are shown: reading records is off for you."], result: { id: expect.stringMatching(/^CUS-/), version: 1 } });
    // An edit, and one that changes nothing, are answered alike.
    for (const notes of ["Mornings", "Mornings"]) {
      const { version } = (await service.dispatch("customers.getCustomer", { id: first.id }, "desktop")) as { version: number };
      const edited = await update("customers.upsertCustomer", { id: first.id, version }, { notes }, {}, tokens.adding);
      expect(edited).toEqual({ saved: true, notes: [expect.stringContaining("reading records is off")], result: { id: first.id, version: version + 1 } });
    }
    expect(await refused(update("customers.upsertCustomer", { id: first.id, version: 9 }, { notes: "x" }, {}, tokens.adding))).toMatchObject({ code: "VERSION_CONFLICT" });
  });
});

describe("a call sent again", () => {
  it("with its retryKey is answered as the first one was, whatever became of the record", async () => {
    const { service, change, update, refused } = await shop();
    const { result: customer } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    const once = await update("customers.upsertCustomer", customer, { notes: "Mornings" }, { retryKey: "k" });
    // The person edits the record in between.
    await mutate(service, "customers.upsertCustomer", { id: customer.id, expectedVersion: once.result.version, fullName: "Eleni G.", country: "GR", notes: "Evenings" });
    const again = await update("customers.upsertCustomer", customer, { notes: "Mornings" }, { retryKey: "k" });
    expect(again).toEqual({ saved: true, notes: [expect.stringContaining("nothing was done twice")], result: once.result });
    expect(await service.dispatch("customers.getCustomer", { id: customer.id }, "desktop")).toMatchObject({ fullName: "Eleni G.", notes: "Evenings" });
    const [grant] = (await service.dispatch("agentGrants.listGrants", {}, "desktop")) as Array<{ changesTotal?: number }>;
    expect(grant).toBeDefined();

    // Another change under the same key is refused, also when the record moved on; a check takes no notice of it.
    expect(await refused(update("customers.upsertCustomer", customer, { notes: "Noon" }, { retryKey: "k" }))).toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED", next: expect.stringContaining("new retryKey") });
    const { version } = (await service.dispatch("customers.getCustomer", { id: customer.id }, "desktop")) as { version: number };
    expect((await update("customers.upsertCustomer", { id: customer.id, version }, { notes: "Noon" }, { retryKey: "k", check: true })).changed).toEqual({ notes: { from: "Evenings", to: "Noon" } });
  });

  it("without one finds its work done, and says that it did nothing", async () => {
    const { change } = await shop();
    const { result: quote } = await change("crm.upsertLead", { title: "Uniforms", source: "phone" });
    const move = (expectedVersion: number) => change("crm.updateLeadStage", { id: quote.id, stage: "contacted", expectedVersion });
    const first = await move(quote.version);
    expect(first.saved).toBe(true);
    const second = await move(first.result.version);
    expect(second).toMatchObject({ saved: false, notes: [expect.stringContaining("This was done already")] });

    const call = await change("crm.addActivity", { leadId: quote.id, kind: "call", body: "Asked for a price.", expectedVersion: first.result.version });
    expect(call.record).toEqual({ id: quote.id, version: first.result.version + 1, status: "contacted" });
  });

  it("for a record that is gone or was never there says which it is", async () => {
    const { service, change, refused } = await shop();
    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts", country: "GR" });
    const { result: lead } = await change("crm.upsertLead", { title: "Uniforms", source: "phone" });
    await mutate(service, "crm.deleteLead", { id: lead.id, expectedVersion: lead.version });
    expect(await refused(change("crm.updateLeadStage", { id: lead.id, stage: "contacted", expectedVersion: lead.version }))).toMatchObject({ code: "VERSION_CONFLICT", retry: "after_person", next: expect.stringContaining("History") });
    // Sent back whole as it was read, too: the fields only a read has are not what is wrong with it.
    expect(await refused(change("suppliers.upsertSupplier", { ...supplier, id: "SUP-NOTTHERE" }))).toMatchObject({
      code: "RECORD_NOT_FOUND", message: "There is no record with this id.", next: expect.stringContaining("leave the id and expectedVersion out"),
    });
  });
});
