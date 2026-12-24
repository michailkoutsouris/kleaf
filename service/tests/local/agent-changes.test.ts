// What becomes of a change an agent sends (agent-changes.ts, agent-calls.ts): nothing it left out
// is lost, `saved` says whether anything was, and a refusal names what to do in the words the
// agent's own grant can follow.
import { describe, expect, it } from "vitest";

import { mutate } from "./helpers";
import { noted, shop } from "./agent-shop";

describe("what an edit leaves out", () => {
  it("is kept in a supplier's contacts and a price list's prices, each by its id", async () => {
    const { change, update, refused, wash, wax } = await shop();
    const { result: supplier } = await change("suppliers.upsertSupplier", {
      name: "Aegean Parts",
      contacts: [{ name: "Maria", role: "Orders", phone: "2101234567", isPrimary: true }, { name: "Nikos" }],
    });
    const [maria, nikos] = supplier.contacts;
    const edited = await update("suppliers.upsertSupplier", supplier, { contacts: [{ id: maria.id, email: "maria@example.test" }] });
    expect(edited.result.contacts).toMatchObject([{ name: "Maria", role: "Orders", email: "maria@example.test", isPrimary: true }]);
    expect(noted(edited)).toContain("contacts: 1 of the 2 lines there were not sent, so they are removed.");
    expect(await refused(update("suppliers.upsertSupplier", edited.result, { contacts: [{ id: nikos.id, phone: "1" }] }))).toMatchObject({
      details: { fields: [{ field: "contacts[0].id", problem: expect.stringContaining("not a line of this record") }] },
    });
    // The same name with no id would lose the rest of what is known of her.
    expect(await refused(update("suppliers.upsertSupplier", edited.result, { contacts: [{ name: "Maria", phone: "1" }] }))).toMatchObject({
      details: { fields: [{ field: "contacts[0].id", problem: expect.stringContaining("send that id") }] },
    });
    // The service skips an empty contact; one that says something and has no name is refused.
    expect(await refused(change("suppliers.upsertSupplier", { name: "Ionian Parts", contacts: [{ phone: "2101234567" }] }))).toMatchObject({
      code: "VALIDATION_ERROR", details: { fields: [{ field: "contacts[0].name", problem: expect.stringMatching(/required/i) }] },
    });

    const { result: list } = await change("priceLists.upsertPriceList", { name: "Fleet", items: [{ catalogItemId: wash.id, minQuantity: 5, unitPrice: 15 }, { catalogItemId: wax.id, unitPrice: 30 }] });
    const five = list.items.find((item: any) => item.minQuantity === 5);
    const other = list.items.find((item: any) => item.id !== five.id);
    const cheaper = await update("priceLists.upsertPriceList", list, { items: [{ id: five.id, unitPrice: 14 }, { id: other.id }] });
    expect(cheaper.result.items).toHaveLength(2);
    expect(cheaper.result.items).toEqual(expect.arrayContaining([expect.objectContaining({ minQuantity: 5, unitPrice: 14 }), expect.objectContaining({ catalogItemId: wax.id, unitPrice: 30 })]));
  });

  it("is the quantity when a line is for another item, and every other weekday when one changes", async () => {
    const { change, update, wash, wax } = await shop();
    const { result: sale } = await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 3, notes: "Van", unitPrice: 18 }] });
    expect((await update("customerSales.upsertCustomerSale", sale, { items: [{ id: sale.items[0].id, catalogItemId: wax.id }] }, { check: true })).result.items).toMatchObject([
      { catalogItemId: wax.id, quantity: 3, notes: "Van", unitPrice: 35 },
    ]);

    const day = (from: string) => ({ open: true, from, to: "17:00" });
    const { result: maria } = await change("personnel.upsertPersonnel", { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active", workingHours: { "1": day("09:00"), "3": { open: false, from: "09:00", to: "17:00" } } });
    const later = await update("personnel.upsertPersonnel", maria, { workingHours: { "1": day("10:00") } });
    expect(later.result.workingHours).toMatchObject({ "1": { from: "10:00" }, "3": { open: false } });
    expect((await update("personnel.upsertPersonnel", later.result, { workingHours: null })).changed.workingHours.to).toBeNull();
  });

  it("is the rest of a weekday that is sent, while a null takes one out and a field it does not have is refused", async () => {
    const { change, update, refused } = await shop();
    const { result: maria } = await change("personnel.upsertPersonnel", {
      firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active",
      workingHours: { "1": { open: true, from: "09:00", to: "17:00", breakFrom: "13:00", breakTo: "13:30" }, "2": { open: false, from: "09:00", to: "17:00" } },
    });
    const later = await update("personnel.upsertPersonnel", maria, { workingHours: { "1": { from: "10:00" }, "2": null } });
    expect(later.result.workingHours).toEqual({ "1": { open: true, from: "10:00", to: "17:00", breakFrom: "13:00", breakTo: "13:30" } });
    expect(await refused(update("personnel.upsertPersonnel", later.result, { workingHours: { "1": { start: "10:00" } } }))).toMatchObject({ details: { fields: [{ field: "workingHours.1.start" }] } });
  });

  it("is not that a recurring sale has ended, once its repeat says it goes on", async () => {
    const { change, update, refused, tokens, wash } = await shop();
    const { result: customer } = await change("customers.upsertCustomer", { fullName: "Anna", country: "GRC" });
    const monthly = { frequency: "monthly", interval: 1 };
    const { result: contract } = await change("recurringSales.upsertRecurringSale", {
      customerId: customer.id, paymentMethod: "transfer", nextDueDate: "2026-12-01", recurrence: { ...monthly, count: 1 }, items: [{ catalogItemId: wash.id, unitPrice: 15 }],
    });
    const { record: ended } = await change("recurringSales.generateSale", { id: contract.id, expectedVersion: contract.version });
    expect(ended).toMatchObject({ version: 2 });
    expect(await refused(change("recurringSales.generateSale", { id: contract.id, expectedVersion: 2 }))).toMatchObject({ next: expect.stringContaining("later until"), retry: "after_person" });
    const longer = await update("recurringSales.upsertRecurringSale", { id: contract.id, version: 2 }, { recurrence: { ...monthly, count: 2 } });
    expect(longer.result).toMatchObject({ isActive: true, postedCount: 1, nextDueDate: "2027-01-01", items: [{ unitPrice: 15 }] });
    // Its lines have no ids to keep their prices by, so an agent that cannot see them leaves them alone.
    expect(await refused(update("recurringSales.upsertRecurringSale", longer.result, { items: [{ catalogItemId: wash.id, quantity: 2 }] }, {}, tokens.blind))).toMatchObject({ code: "AGENT_NOT_ALLOWED" });
    expect((await update("recurringSales.upsertRecurringSale", longer.result, { notes: "Van" }, {}, tokens.blind)).saved).toBe(true);
  });

  it("is an appointment's length when it moves, and its end follows the minutes; a calendar event's end is told", async () => {
    const { change, update } = await shop();
    const { result: visit } = await change("serviceAppointments.upsertServiceAppointment", { customerName: "Anna", scheduledStart: "2026-12-28T10:00", scheduledEnd: "2026-12-28T11:30" });
    const moved = await update("serviceAppointments.upsertServiceAppointment", visit, { scheduledStart: "2026-12-29T12:00" });
    expect(moved.result).toMatchObject({ scheduledStart: "2026-12-29T12:00", scheduledEnd: "2026-12-29T13:30", durationMinutes: 90 });
    const shorter = await update("serviceAppointments.upsertServiceAppointment", moved.result, { durationMinutes: 30 });
    expect(shorter.result).toMatchObject({ scheduledEnd: "2026-12-29T12:30", durationMinutes: 30 });
    expect((await update("serviceAppointments.upsertServiceAppointment", shorter.result, { scheduledEnd: "2026-12-29T14:00" })).result.durationMinutes).toBe(120);

    const { result: event, ...added } = await change("calendar.upsertCalendarEvent", { title: "Accountant", startAt: "2026-12-29T10:00", endAt: "2026-12-29T15:00" });
    // Full minutes and their seconds are the same time.
    expect(noted(added)).not.toContain("own form");
    expect(noted(await update("calendar.upsertCalendarEvent", event, { startAt: "2026-12-29T11:00" }))).toContain("the event still ends when it did");
  });

  it("is not an appointment's price when it is for another service, and that its length stayed is told", async () => {
    const { change, update, tokens, wash, wax } = await shop();
    const { result: visit } = await change("serviceAppointments.upsertServiceAppointment", { customerName: "Anna", serviceId: wash.id, scheduledStart: "2026-12-28T10:00", durationMinutes: 45 });
    expect(visit.totalPrice).toBe(20);
    const other = await update("serviceAppointments.upsertServiceAppointment", visit, { serviceId: wax.id });
    expect(other.result).toMatchObject({ serviceId: wax.id, totalPrice: 35, durationMinutes: 45 });
    expect(noted(other)).toContain("it still takes 45 minutes");
    // An agent that sees no prices cannot see that one went, so it is told.
    const { result: agreedOn } = await change("serviceAppointments.upsertServiceAppointment", { customerName: "Nikos", serviceId: wash.id, scheduledStart: "2026-12-28T14:00", totalPrice: 15 });
    const unseen = await update("serviceAppointments.upsertServiceAppointment", agreedOn, { serviceId: wax.id }, {}, tokens.blind);
    expect(noted(unseen)).toContain("the price is now the new one's");
    expect(noted(unseen)).not.toMatch(/15|35/);
    // The same service sent again, or a price of its own, keeps what was agreed.
    const agreed = await update("serviceAppointments.upsertServiceAppointment", other.result, { serviceId: wash.id, totalPrice: 15 });
    expect((await update("serviceAppointments.upsertServiceAppointment", agreed.result, { serviceId: wash.id, notes: "Van" })).result.totalPrice).toBe(15);
  });

  it("is no line sent twice, and an order's lines are never all of them", async () => {
    const { change, update, refused } = await shop();
    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts", contacts: [{ name: "Maria" }, { name: "Nikos" }] });
    const [maria] = supplier.contacts;
    expect(await refused(update("suppliers.upsertSupplier", supplier, { contacts: [{ id: maria.id }, { id: maria.id, name: "Mary" }] }))).toMatchObject({
      code: "VALIDATION_ERROR", details: { fields: [{ field: "contacts[1].id", problem: expect.stringContaining("is the id of contacts[0] too") }] },
    });
    const { result: item } = await change("inventory.upsertInventoryItem", { sku: "FLT-1", name: "Cabin filter", unit: "pcs", currentStock: 0 });
    const { result: order } = await change("purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, items: [{ itemId: item.id, quantityOrdered: 2, unitPrice: 6 }] });
    expect((await refused(update("purchaseOrders.upsertPurchaseOrder", order, { items: [] }))).message).toBe("At least one item is required");
  });
});

describe("what kleaf saved otherwise", () => {
  it("is told: a phone it could not read, a number rounded in a line, an order for none", async () => {
    const { change, update, run, tokens, wash } = await shop();
    const { result: eleni, ...answer } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR", phone: "call later" });
    expect(eleni.phone).toBeNull();
    expect(noted(answer)).toContain('Not kept, because kleaf could not read it: phone (you sent "call later").');
    expect(noted(await update("customers.upsertCustomer", eleni, { phone: "call later" }))).not.toContain("Nothing you sent differs");
    // An agent that may not read is told of what it sent, and of nothing else.
    const { result: added, ...blindly } = await change("customers.upsertCustomer", { fullName: "Nikos", country: "GR", phone: "call later" }, {}, tokens.adding);
    expect(added).toEqual({ id: expect.any(String), version: 1 });
    expect(noted(blindly)).toContain('phone (you sent "call later")');

    const quoted = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1.23456, unitPrice: 9.999 }] });
    expect(noted(quoted)).toContain("Saved otherwise than sent: items[0].quantity is 1.235 (you sent 1.23456), items[0].unitPrice is 10 (you sent 9.999).");

    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts" });
    const { result: item } = await change("inventory.upsertInventoryItem", { sku: "FLT-1", name: "Cabin filter", unit: "pcs", currentStock: 0 });
    const ordered = await change("purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, items: [{ itemId: item.id, unitPrice: 6 }] });
    expect(noted(ordered)).toContain("Ordered 0 of: Cabin filter. Send quantityOrdered for how many.");
    expect((await run("list_operations", { operations: ["personnel.upsertPersonnel"] })).operations[0].arguments["workingHours?"]).toContain("1 Monday to 7 Sunday");
  });

  it("is told of the line it was sent in, whatever order the lines are saved in", async () => {
    const { change, update, wash, wax } = await shop();
    const { result: sale } = await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", items: [{ catalogItemId: wash.id, quantity: 3 }] });
    const added = await update("customerSales.upsertCustomerSale", sale, { items: [{ catalogItemId: wax.id, quantity: 2, unitPrice: 30.999 }, { id: sale.items[0].id, quantity: 4 }] });
    expect(added.result.items.map((line: any) => line.quantity)).toEqual([4, 2]);
    expect(noted(added)).toContain("Saved otherwise than sent: items[0].unitPrice is 31 (you sent 30.999).");
    // Of two lines for the same thing the first sent is the first saved, and a name of its own tells one apart.
    const twice = [{ catalogItemId: wax.id, quantity: 1, unitPrice: 9.999 }, { catalogItemId: wax.id, quantity: 5, unitPrice: 30 }];
    const first = "Saved otherwise than sent: items[0].unitPrice is 10 (you sent 9.999).";
    expect(noted(await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", items: twice }))).toContain(first);
    expect(noted(await change("quotes.upsertQuote", { items: [twice[0], { ...twice[1], name: "Big wax" }] }))).toContain(first);
    // What marks a line may itself be trimmed or rounded by the save, and a price list is saved by quantity.
    expect(noted(await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, name: " Wash  ", quantity: 1.23456, unitPrice: 20 }] }))).toContain("items[0].quantity is 1.235");
    const listed = await change("priceLists.upsertPriceList", { name: "Fleet", items: [{ catalogItemId: wash.id, minQuantity: 10.00049, unitPrice: 9 }, { catalogItemId: wash.id, unitPrice: 10.005 }] });
    expect(noted(listed)).toContain("Saved otherwise than sent: items[0].minQuantity is 10 (you sent 10.00049), items[1].unitPrice is 10.01 (you sent 10.005).");
  });

  // Regression: the save fills in an item's name and puts the primary contact first, and lines alike were paired the wrong way round.
  it("is not told of lines for the same thing that were saved as they were sent", async () => {
    const { change, update, tokens, wash } = await shop();
    const clean = (answer: { notes?: string[] }) => expect(noted(answer)).not.toMatch(/Not kept|Saved otherwise/);
    const { result: quote, ...quoted } = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1, unitPrice: 20, notes: "Front car" }, { catalogItemId: wash.id, name: "Wash", quantity: 2, unitPrice: 15 }] });
    clean(quoted);
    clean(await update("quotes.upsertQuote", quote, { items: [{ catalogItemId: wash.id, quantity: 7, unitPrice: 10, notes: "Van" }, ...quote.items.map(({ id }: { id: string }) => ({ id }))] }));
    const contacts = [{ name: "Orders", phone: "+302101234567" }, { name: "Orders", email: "orders@aegean.test", isPrimary: true }];
    for (const token of [tokens.seeing, tokens.adding]) clean(await change("suppliers.upsertSupplier", { name: "Aegean Parts", contacts }, {}, token));
  });

  it("is told of a text in a line too, one that is gone and one in another form", async () => {
    const { change, update, tokens } = await shop();
    const { result: supplier, ...added } = await change("suppliers.upsertSupplier", { name: "Aegean Parts", country: "GR", contacts: [{ name: "Maria", phone: "2101234567" }, { name: "Nikos", phone: "call later" }] });
    expect(noted(added)).toContain('Not kept, because kleaf could not read it: contacts[1].phone (you sent "call later").');
    expect(noted(added)).toContain('Kept in kleaf\'s own form: contacts[0].phone is "+302101234567" (you sent "2101234567").');
    const [maria, nikos] = supplier.contacts;
    // The number that was there is wiped by one kleaf cannot read, which an agent that may not read hears as well.
    const blindly = await update("suppliers.upsertSupplier", supplier, { contacts: [{ id: maria.id, phone: "nope" }, { id: nikos.id }] }, {}, tokens.adding);
    expect(noted(blindly)).toContain('contacts[0].phone (you sent "nope")');
    expect(noted(blindly)).not.toContain("210");
  });
});

describe("an action that finds its work done", () => {
  it("saves nothing and says so, on the first call and on its repeat", async () => {
    const { change, run, wash } = await shop();
    /** Runs an action on a record, and again with the version its answer gave. */
    const twice = async (operation: string, { id, version }: { id: string; version: number }) => {
      const first = await change(operation, { id, expectedVersion: version });
      expect(first).toMatchObject({ saved: true });
      const now = first.record?.version ?? first.result.version;
      expect(now).toBeGreaterThan(version);
      const again = await change(operation, { id, expectedVersion: now });
      expect(again).toMatchObject({ saved: false });
      expect(noted(again)).toContain("This was done already");
      return again;
    };
    const { result: quote } = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1 }] });
    await twice("quotes.convertToSale", quote);
    // A status it has already is no change, and writes nothing in History.
    const { result: offer } = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1 }] });
    const { result: sent } = await change("quotes.updateQuoteStatus", { id: offer.id, status: "sent", expectedVersion: offer.version });
    expect(await change("quotes.updateQuoteStatus", { id: offer.id, status: "sent", expectedVersion: sent.version })).toMatchObject({ saved: false, result: { version: sent.version } });
    const { result: lead } = await change("crm.upsertLead", { title: "Uniforms", contactName: "Eleni", source: "phone" });
    const won = await twice("crm.convertLead", lead);
    expect(won.result.version).toBe(lead.version + 1);

    const { result: customer } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    const { result: van } = await change("vehicles.upsertVehicle", { ownership: "customer", customerId: customer.id, make: "Fiat", model: "Ducato", licensePlate: "ABC-1234" });
    const { result: visit } = await change("serviceAppointments.upsertServiceAppointment", { customerId: customer.id, vehicleId: van.id, scheduledStart: "2026-12-29T10:00", durationMinutes: 60 });
    const { result: converted } = await twice("serviceAppointments.convertAppointmentToRepairOrder", visit);

    const { result: order } = await run("read_records", { operation: "repairOrders.getRepairOrder", arguments: { id: converted.repairOrderPublicId } });
    const finish = (expectedVersion: number) => change("repairOrders.completeRepairOrder", { id: order.id, expectedVersion }, { retryKey: `at ${expectedVersion}` });
    const done = await finish(order.version);
    expect(done.saved).toBe(true);
    // The order has no parts, so nothing is said about stock.
    expect(noted(done)).toBe("When the person wants it invoiced, invoices.createRepairOrderInvoice leaves a draft that only they issue.");
    expect((await finish(done.result.version)).saved).toBe(false);
    const repeated = await finish(done.result.version);
    expect(repeated).toMatchObject({ saved: false });
    expect(noted(repeated)).toContain("it found this done, and saved nothing");
  });

  it("is a draft order for items that need none, which are named", async () => {
    const { change, refused, tokens } = await shop();
    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts" });
    const item = async (sku: string, currentStock: number) =>
      (await change("inventory.upsertInventoryItem", { sku, name: sku, unit: "pcs", currentStock, minimumStock: 5, reorderQuantity: 10, primarySupplierId: supplier.id })).result;
    const [low, plenty] = [await item("Low", 2), await item("Plenty", 50)];
    const none = await change("purchaseOrders.createReplenishmentDraft", { itemIds: [plenty.id] });
    expect(none).toMatchObject({ saved: false, result: { ordersCreated: 0, notLow: [{ itemId: plenty.id }] } });
    expect(noted(none)).toContain("Not ordered, for there is more than the minimum of them: Plenty.");
    expect(noted(none)).not.toMatch(/done already|Nothing is at or under/);
    expect(await refused(change("purchaseOrders.createReplenishmentDraft", { itemIds: ["ITM-NOPE0000"] }))).toMatchObject({ code: "RECORD_NOT_FOUND" });
    expect(await change("purchaseOrders.createReplenishmentDraft", { itemIds: [low.id, plenty.id] })).toMatchObject({ saved: true, result: { ordersCreated: 1, notLow: [{ itemId: plenty.id }] } });
    const rest = await change("purchaseOrders.createReplenishmentDraft", {}, { retryKey: "low" });
    expect(rest).toMatchObject({ saved: false, result: { notLow: [], alreadyOrdered: [{ itemId: low.id }] } });
    expect(await change("purchaseOrders.createReplenishmentDraft", {}, { retryKey: "low" })).toMatchObject({ saved: false });
    // Which item, and why, is in the records.
    expect(noted(await change("purchaseOrders.createReplenishmentDraft", {}, {}, tokens.adding))).toMatch(/^Nothing was ordered: ask the person[^\n]*\nOnly ids/);
  });

  it("is told apart from another change sent at the same moment under the same key", async () => {
    const { change } = await shop();
    const add = (fullName: string) => change("customers.upsertCustomer", { fullName, country: "GR" }, { retryKey: "z" });
    const [first, second] = await Promise.all([add("Anna"), add("Vasilis")]);
    expect([(await add("Anna")).result.id, (await add("Vasilis")).result.id]).toEqual([first.result.id, second.result.id]);
  });
});

describe("a refusal", () => {
  it("of a text that is no id, or of a day or time that cannot be, names the field", async () => {
    const { change, run, refused } = await shop();
    const fields = async (call: Promise<unknown>) => {
      const error = await refused(call);
      expect(error).toMatchObject({ code: "VALIDATION_ERROR", retry: "after_fixing" });
      return error.details.fields;
    };
    expect(await fields(run("read_records", { operation: "customers.getCreditStatus", arguments: { customerId: "DOC 1" } }))).toEqual([{ field: "customerId", problem: expect.stringContaining("is not an id") }]);
    expect(await fields(change("customers.upsertCustomer", { id: "eleni", fullName: "Eleni", country: "GR" }))).toEqual([{ field: "id", problem: expect.stringContaining("is not an id") }]);
    expect(await fields(change("purchaseOrders.createReplenishmentDraft", { itemIds: ["ITM-00000001", "filter"] }))).toEqual([{ field: "itemIds[1]", problem: expect.stringContaining("CUS-1A2B3C4D") }]);

    expect(await fields(change("calendar.upsertCalendarEvent", { title: "Party", startAt: "0000-01-01", allDay: true }))).toMatchObject([{ field: "startAt" }]);
    expect(await fields(change("checkInLog.addEntry", { vehiclePlate: "ABC-1234", entryType: "wash", checkedInAt: 1e300 }))).toMatchObject([{ field: "checkedInAt" }]);
    const book = (scheduledStart: string) => change("serviceAppointments.upsertServiceAppointment", { customerName: "Anna", scheduledStart, durationMinutes: 60 });
    expect(await fields(book("2026-12-28"))).toEqual([{ field: "scheduledStart", problem: "must be a real date written YYYY-MM-DDTHH:MM" }]);
    expect(await fields(book("2027-03-28T03:30"))).toEqual([{ field: "scheduledStart", problem: expect.stringContaining("the clocks go forward") }]);
    expect((await book("2027-03-28T04:30")).saved).toBe(true);
    // What a read needs is never shown as a thing to leave out.
    const { operations } = await run("list_operations", { operations: ["customers.getCustomer", "tracking.listSerials"] });
    expect(operations.map((one: any) => Object.keys(one.arguments)[0])).toEqual(["id", "itemId"]);
  });

  it("of a status names an operation only where that one would go through", async () => {
    const { change, refused, wash } = await shop();
    const { result: quote } = await change("quotes.upsertQuote", { items: [{ catalogItemId: wash.id, quantity: 1 }] });
    const { result: sent } = await change("quotes.updateQuoteStatus", { id: quote.id, status: "sent", expectedVersion: quote.version });
    const accept = (record: { id: string; version: number }) => refused(change("quotes.updateQuoteStatus", { id: record.id, status: "accepted", expectedVersion: record.version }));
    expect((await accept(sent)).next).toContain("quotes.convertToSale");
    const { result: declined } = await change("quotes.updateQuoteStatus", { id: quote.id, status: "declined", expectedVersion: sent.version });
    expect(await accept(declined)).toMatchObject({ next: expect.stringMatching(/^(This status is final|From here)/) });

    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts" });
    const { result: item } = await change("inventory.upsertInventoryItem", { sku: "FLT-1", name: "Cabin filter", unit: "pcs", currentStock: 0 });
    const fresh = await refused(change("purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, status: "received", items: [{ itemId: item.id, quantityOrdered: 2 }] }));
    expect(fresh.next).toMatch(/^A new one may be: draft/);
  });

  it("of free times says what does not fit, instead of answering that there are none", async () => {
    const { change, run, refused, wash, wax } = await shop();
    const { result: maria } = await change("personnel.upsertPersonnel", { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active", bookableServiceIds: [wash.id] });
    const free = (args: Record<string, unknown>) => run("read_records", { operation: "serviceAppointments.getAvailableSlots", arguments: { staffId: maria.id, from: "2026-12-28", to: "2026-12-31", ...args } });
    expect((await free({ serviceId: wash.id })).result.days.length).toBeGreaterThan(0);
    expect(await refused(free({ serviceId: wax.id }))).toMatchObject({ code: "BUSINESS_RULE", next: expect.stringContaining("bookableServiceIds") });
    expect((await refused(free({ to: "2026-12-01" }))).message).toContain("End date must be on or after the start date");
    expect((await refused(free({ to: "2027-12-01" }))).message).toContain("at most 92 days at once");
    for (const operation of ["shifts.listShifts", "calendar.listCalendarPageData"]) {
      expect(await refused(run("read_records", { operation, arguments: { from: "2026-12-31", to: "2026-12-01" } })), operation).toMatchObject({ details: { fields: [{ field: "to" }] } });
    }
  });
});

describe("an agent that may not read", () => {
  it("is told no item's name, no stock and no guess about a record", async () => {
    const { service, change, failure, tokens } = await shop();
    const { result: item } = await change("inventory.upsertInventoryItem", { sku: "AF-1", name: "Antifreeze", unit: "pcs", currentStock: 28 });
    const take = { operation: "inventory.createStockMovement", arguments: { itemId: item.id, movementType: "out", quantity: 5000, expectedVersion: item.version }, check: true };
    expect((await failure("change_records", take)).message).toBe('Insufficient stock for "Antifreeze"');
    const blind = await failure("change_records", take, tokens.adding);
    expect(blind).toMatchObject({ code: "BUSINESS_RULE", message: 'Insufficient stock for "…"', reason: expect.stringContaining("more out of stock"), retry: "after_person" });
    expect(JSON.stringify(blind)).not.toMatch(/Antifreeze|\b28\b|getInventoryItem/);

    // A whole record is refused alike whether there is something to lose or not.
    const replaced = async (more: Record<string, unknown>) => {
      const { id, version } = (await mutate(service, "customers.upsertCustomer", { fullName: "Eleni", country: "GR", ...more })) as { id: string; version: number };
      return failure("change_records", { operation: "customers.upsertCustomer", arguments: { id, expectedVersion: version, fullName: "Eleni", country: "GR" }, check: true }, tokens.adding);
    };
    const empty = await replaced({});
    expect(empty).toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [{ field: "operation", problem: expect.stringContaining("use update_record") }] } });
    expect(await replaced({ phone: "2101234567", notes: "Pays late" })).toEqual(empty);
  });

  it("is answered alike whether the value it tries is the one there or not", async () => {
    const { change, update, failure, tokens, wash, wax } = await shop();
    const { result: sale } = await change("customerSales.upsertCustomerSale", { date: "2026-12-24", paymentMethod: "cash", notes: "Secret", items: [{ catalogItemId: wash.id, quantity: 2 }] });
    const tried = (set: Record<string, unknown>) => update("customerSales.upsertCustomerSale", sale, set, { check: true }, tokens.adding);
    for (const [right, wrong] of [[{ notes: "Secret" }, { notes: "Other" }], [{ paymentMethod: "cash" }, { paymentMethod: "card" }], [{ items: [{ id: sale.items[0].id, quantity: 2 }] }, { items: [{ id: sale.items[0].id, quantity: 3 }] }]]) {
      expect(await tried(right!)).toEqual(await tried(wrong!));
    }
    // A new line beside unsent ones is refused by the ids of those, which it may have, and not by what they are for.
    const added = (catalogItemId: string) =>
      failure("update_record", { operation: "customerSales.upsertCustomerSale", id: sale.id, version: sale.version, set: { items: [{ catalogItemId, quantity: 1 }] }, check: true }, tokens.adding);
    expect(await added(wash.id)).toEqual(await added(wax.id));
    expect(await added(wax.id)).toMatchObject({ details: { fields: [{ field: "items[0].id", problem: expect.stringContaining("send the id of every line to keep"), allowed: [sale.items[0].id] }] } });
    const both = await update("customerSales.upsertCustomerSale", sale, { items: [{ id: sale.items[0].id }, { catalogItemId: wax.id, quantity: 1 }] }, {}, tokens.adding);
    expect(both).toMatchObject({ saved: true, result: { version: 2 } });
  });

  it("is told no price, count, status or reason for time off that it did not know", async () => {
    const { service, change, failure, tokens } = await shop();
    const told = (error: { retry: string }) => {
      expect(error.retry).toBe("after_person");
      return JSON.stringify(error);
    };
    const blindly = async (operation: string, args: Record<string, unknown>) => told(await failure("change_records", { operation, arguments: args }, tokens.adding));
    // What came in is not confirmed by a guess of it: the price here is the count.
    const { result: supplier } = await change("suppliers.upsertSupplier", { name: "Aegean Parts" });
    const { result: item } = await change("inventory.upsertInventoryItem", { sku: "FLT-1", name: "Cabin filter", unit: "pcs", currentStock: 0 });
    const { result: order } = await change("purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, status: "ordered", items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 3 }] });
    const [line] = order.items;
    const came = await change("purchaseOrders.receivePurchaseOrder", { id: order.id, expectedVersion: order.version, items: [{ orderItemId: line.id, quantityReceived: 3 }] });
    const less = told(await failure("update_record", { operation: "purchaseOrders.upsertPurchaseOrder", id: order.id, version: came.record.version, set: { items: [{ id: line.id, quantityOrdered: 2 }] } }, tokens.adding));
    expect(less).toContain('Already received of \\"…\\": ….');

    const status = (to: string) => blindly("purchaseOrders.updatePurchaseOrderStatus", { id: order.id, status: to, expectedVersion: came.record.version });
    expect(await status("draft")).toContain("cannot move from … to draft");
    expect(await status("draft")).not.toMatch(/partial|allowed/);

    const { result: maria } = await change("personnel.upsertPersonnel", { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active" });
    await mutate(service, "staffAvailability.upsertStaffAvailability", { personnelIds: [maria.id], everyone: false, kind: "off", startDate: "2026-12-28", endDate: "2026-12-28", allDay: true, notes: "Surgery" });
    const off = await blindly("serviceAppointments.upsertServiceAppointment", { customerName: "Anna", personnelId: maria.id, scheduledStart: "2026-12-28T10:00", durationMinutes: 60 });
    expect(off).toContain("off at that time");
    expect(off).not.toContain("Surgery");
  });

  it("is told the same of a closure that adds up and of one that does not", async () => {
    const { change, tokens } = await shop();
    const close = async (cashSales: number) =>
      noted(await change("registerClosures.upsertRegisterClosure", { date: "2026-12-23", openingCash: 0, cashSales, cardSales: 0, totalSales: cashSales, closingCash: cashSales }, { check: true }, tokens.adding));
    expect(await close(0)).toBe(await close(70));
    expect(await close(0)).toContain("Ask the person to look at the closure in kleaf");
  });

  it("is given no next step that reads", async () => {
    const { service, update, run, failure, tokens } = await shop();
    const eleni = (await mutate(service, "customers.upsertCustomer", { fullName: "Eleni", country: "GR" })) as { id: string; version: number };
    const next = async (operation: string, args: Record<string, unknown>, token = tokens.adding) => (await failure("change_records", { operation, arguments: args }, token)).next as string;
    expect(await next("quotes.convertToSale", { id: "QUO-NOTTHERE", expectedVersion: 1 })).toContain("ask the person to look in kleaf");
    expect(await next("quotes.convertToSale", { id: "QUO-NOTTHERE", expectedVersion: 1 }, tokens.seeing)).toContain("find_records");
    await update("customers.upsertCustomer", eleni, { fullName: "Eleni G." }, {}, tokens.adding);
    const late = { operation: "customers.upsertCustomer", id: eleni.id, version: eleni.version, set: { fullName: "Eleni P." } };
    expect((await failure("update_record", late, tokens.adding)).next).toMatch(/ask the person whether your change still fits, then send it with version 2/);
    expect(await next("crm.convertLead", { id: "LED-NOTTHERE", expectedVersion: 1 })).toContain("ask the person to look in kleaf");

    const { guide } = await run("business_overview", {}, tokens.adding);
    expect(guide[0]).toContain("You may not read records");
    expect(guide.join("\n")).not.toMatch(/find_records|read_records/);
    expect((await run("business_overview", {})).guide.join("\n")).toMatch(/find_records[\s\S]*read_records/);
  });
});

describe("a narrowed answer of several lists", () => {
  it("says which list has no match and what the search does not touch, and gives one part by its name", async () => {
    const { change, run, failure, wash } = await shop();
    const { result: eleni } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    await change("customerSales.upsertCustomerSale", { date: "2026-12-01", customerId: eleni.id, paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const aging = (more: Record<string, unknown>) => run("read_records", { operation: "receivables.getAging", ...more });
    const missed = await aging({ where: { customerName: "Nobody" } });
    expect(missed.result.rows).toEqual([]);
    expect(noted(missed)).toMatch(/None of the 1 records in rows matches your where\.[\s\S]*It holds "Eleni"/);
    expect(noted(missed)).toMatch(/Your where does not narrow [^:]*totals/);
    expect(noted(await aging({}))).not.toMatch(/narrow/);

    // Naming the lists and parts to give changes neither: what is of everybody is still said to be.
    const named = await aging({ fields: ["rows", "totals"], where: { customerName: "Eleni" } });
    expect(Object.keys(named.result).sort()).toEqual(["rows", "totals"]);
    expect(noted(named)).toMatch(/Your where does not narrow totals/);
    const events = (more: Record<string, unknown>) => ({ operation: "calendar.listCalendarPageData", arguments: { from: "2026-12-01", to: "2026-12-31" }, ...more });
    const { result: calendar } = await run("read_records", events({}));
    expect(calendar.events.length && calendar.calendars.length).toBeGreaterThan(0);
    for (const wrong of [{ fields: ["events"], where: { defaultVisible: true } }, { fields: ["events.title"], sort: "defaultVisible" }]) {
      expect((await failure("read_records", events(wrong))).details.fields[0]).toMatchObject({ field: expect.stringMatching(/^(where|sort)\.defaultVisible$/), problem: expect.stringContaining("is not a field of these records") });
    }

    const settings = await run("read_records", { operation: "settings.getSettings", fields: ["currency", "timeZone"] });
    expect(settings.result).toEqual({ currency: "EUR", timeZone: "Europe/Athens" });
  });
});
