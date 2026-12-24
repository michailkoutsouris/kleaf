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
    expect(noted(done)).toBe("The person invoices it, in kleaf.");
    expect((await finish(done.result.version)).saved).toBe(false);
    const repeated = await finish(done.result.version);
    expect(repeated).toMatchObject({ saved: false });
    expect(noted(repeated)).toContain("it found this done, and saved nothing");
  });

  it("is a draft order for items that need none, which are named", async () => {
    const { change, refused } = await shop();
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
    const rest = await change("purchaseOrders.createReplenishmentDraft", {});
    expect(rest).toMatchObject({ saved: false, result: { notLow: [], alreadyOrdered: [{ itemId: low.id }] } });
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
    expect(JSON.stringify(blind)).not.toMatch(/Antifreeze|28|getInventoryItem/);

    const eleni = (await mutate(service, "customers.upsertCustomer", { fullName: "Eleni", country: "GR" })) as { id: string; version: number };
    const guess = (totalPurchases: number) =>
      change("customers.upsertCustomer", { id: eleni.id, version: eleni.version, fullName: "Eleni", country: "GR", totalPurchases }, { check: true }, tokens.adding).then(noted);
    expect(await guess(0)).toBe(await guess(51));
    expect(await guess(0)).toContain("Not saved: totalPurchases.");
  });

  it("is given no next step that reads", async () => {
    const { service, change, run, failure, tokens } = await shop();
    const eleni = (await mutate(service, "customers.upsertCustomer", { fullName: "Eleni", country: "GR" })) as { id: string; version: number };
    const next = async (operation: string, args: Record<string, unknown>, token = tokens.adding) => (await failure("change_records", { operation, arguments: args }, token)).next as string;
    expect(await next("quotes.convertToSale", { id: "QUO-NOTTHERE", expectedVersion: 1 })).toContain("ask the person to look in kleaf");
    expect(await next("quotes.convertToSale", { id: "QUO-NOTTHERE", expectedVersion: 1 }, tokens.seeing)).toContain("find_records");
    const edit = { id: eleni.id, fullName: "Eleni G.", country: "GR" };
    expect(await next("customers.upsertCustomer", edit)).toBe("Send your change with version 1.");
    await change("customers.upsertCustomer", { ...edit, expectedVersion: 1 }, {}, tokens.adding);
    expect(await next("customers.upsertCustomer", { ...edit, expectedVersion: 1 })).toMatch(/ask the person whether your change still fits, then send it with version 2/);

    const { guide } = await run("business_overview", {}, tokens.adding);
    expect(guide[0]).toContain("You may not read records");
    expect(guide.join("\n")).not.toMatch(/find_records|read_records/);
    expect((await run("business_overview", {})).guide.join("\n")).toMatch(/find_records[\s\S]*read_records/);
  });
});

describe("a narrowed answer of several lists", () => {
  it("says which list has no match and what the search does not touch, and gives one part by its name", async () => {
    const { change, run, wash } = await shop();
    const { result: eleni } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    await change("customerSales.upsertCustomerSale", { date: "2026-12-01", customerId: eleni.id, paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const aging = (more: Record<string, unknown>) => run("read_records", { operation: "receivables.getAging", ...more });
    const missed = await aging({ where: { customerName: "Nobody" } });
    expect(missed.result.rows).toEqual([]);
    expect(noted(missed)).toMatch(/None of the 1 records in rows matches your where\.[\s\S]*It holds "Eleni"/);
    expect(noted(missed)).toMatch(/Your where does not narrow [^:]*totals/);
    expect(noted(await aging({}))).not.toMatch(/narrow/);

    const settings = await run("read_records", { operation: "settings.getSettings", fields: ["currency", "timeZone"] });
    expect(settings.result).toEqual({ currency: "EUR", timeZone: "Europe/Athens" });
  });
});
