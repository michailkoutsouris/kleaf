// Invoices and receipts saved as drafts, by the person or by an agent, and the one document a sale
// has: only a person numbers, replaces or removes it, and a draft that copied what was corrected
// since is never issued. Each on a fresh business file through the service's dispatch and the agent's tools.
import { describe, expect, it } from "vitest";

import { RPC_NAMES, isWriteRpc } from "../../../src/shared/rpc-catalogue";
import { operationPolicy } from "../../src/local/agent-policy";
import { noted, shop } from "./agent-shop";
import { documentsFile, seedSecondDocument, VAT_24_ON_TOP } from "./document-fixture";
import { call, changeSettings, inspect, invoiceSource, mutate, refused, versionOf } from "./helpers";

/** The document suites' business, with a fleet car, a customer's car and a wash to sell. */
async function draftsFile() {
  const file = await documentsFile();
  const { service, individual } = file;
  const wash = await mutate(service, "catalog.upsertCatalogItem", { customName: "Wash", defaultPrice: 100, itemType: "service", manualTemplate: { templateName: "Wash" } });
  const fleet = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "VW", model: "Golf" });
  const golf = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: individual.publicId, make: "Fiat", model: "Panda", licensePlate: "ABC-1234" });
  const sales = async () => (await call(service, "customerSales.listCustomerSales")) as any[];
  const documents = async () => (await call(service, "invoices.listInvoices")) as any[];
  /** A rental of four days, closed with its document left as a draft. */
  const closedRental = async () => {
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: fleet.id, customerId: individual.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-05", dailyRate: 50 });
    return invoiceSource(service, "invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05", draft: true });
  };
  /** A repair of a labour line and one nobody named, invoiced as a draft. */
  const repaired = async () => {
    const order = await mutate(service, "repairOrders.upsertRepairOrder", {
      vehicleId: golf.id, customerId: individual.publicId, status: "in_progress", discountAmount: 10,
      items: [{ lineType: "labor", productServiceId: wash.id, quantity: 1, unitPrice: 100 }, { lineType: "misc", quantity: 1, unitPrice: 20 }],
    });
    return { order, draft: await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, draft: true }) };
  };
  /** Undoes what History says was last done to `id` with `action`. */
  const undo = async (id: string, action: string) => {
    const entry = ((await call(service, "activity.list")).entries as any[]).find((one) => one.entityId === id && one.action === action);
    return mutate(service, "activity.reverse", { id: entry.id });
  };
  /** What an agent leaves, whatever it sends. */
  const agentDrafts = (id: string, more: Record<string, unknown> = {}) => mutate(service, "invoices.createCustomerSaleInvoice", { id, draft: true, ...more }, "mcp:Codex");
  const recordTax = (invoiceId: string) => mutate(service, "fiscalDocuments.upsertFiscalDocument", { invoiceId, channel: "authority_app", documentNumber: "A 1", authorityMark: "400001" });
  const taxOf = async (invoiceId: string) => ((await call(service, "fiscalDocuments.listFiscalDocuments", { invoiceId })) as any[]).map((one) => one.documentNumber);
  const issue = async (id: string) => mutate(service, "invoices.issueInvoice", { id, expectedVersion: await versionOf(service, "invoices.getInvoice", id) });
  /** Saves the sale with `change` over it, as its dialog does. */
  const correct = async (id: string, change: Record<string, unknown>) => {
    const sale = (await sales()).find((one) => one.id === id);
    const items = sale.items.map((line: any) => ({ id: line.id, ...(line.catalogItemId ? { catalogItemId: line.catalogItemId } : {}), quantity: line.quantity, unitPrice: line.unitPrice, discountAmount: line.discountAmount, notes: line.notes }));
    return mutate(service, "customerSales.upsertCustomerSale", { id, expectedVersion: sale.version, customerId: sale.customerId, date: sale.date, paymentMethod: sale.paymentMethod, items, ...change });
  };
  const db = await inspect(file.path);
  const numbersUsed = () => db.all("SELECT coalesce(sum(last_number), 0) AS n FROM invoice_sequences")[0].n as number;
  return { ...file, wash, fleet, golf, sales, documents, closedRental, repaired, issue, correct, undo, agentDrafts, recordTax, taxOf, numbersUsed };
}

describe("a sale's draft", () => {
  it("is given back to an agent, whichever of the sale and its rental or repair is drafted again", async () => {
    const { service, closedRental, repaired, documents, issue, agentDrafts } = await draftsFile();
    const rental = await closedRental();
    const { order, draft: repair } = await repaired();
    for (const draft of [rental, repair]) {
      expect(draft).toMatchObject({ documentNumber: null, sourceSaleId: expect.stringMatching(/^SAL-/) });
      expect(await agentDrafts(draft.sourceSaleId, { kind: "invoice" })).toEqual({ ...draft, existed: true });
    }
    expect(await documents()).toHaveLength(2);
    // What it copied, for its issue to compare, is the service's own.
    for (const one of await documents()) expect(one).not.toHaveProperty("draftedFrom");
    // Once issued, it is still the sale's document.
    const issued = await issue(rental.id);
    expect(issued.documentNumber).toBe("RCT-00001");
    expect(await agentDrafts(rental.sourceSaleId)).toEqual({ ...issued, existed: true });

    // The other way round: the repair is given the one its sale has.
    await mutate(service, "invoices.deleteInvoice", { id: repair.id });
    const own = await agentDrafts(repair.sourceSaleId);
    expect(await mutate(service, "invoices.createRepairOrderInvoice", { id: order.id, draft: true }, "mcp:Codex")).toEqual({ ...own, existed: true });
    expect(await documents()).toHaveLength(2);
  });

  // Regression: issuing gave back the draft that waited, unnumbered, and Save draft the same, without what the person chose.
  it.each([
    ["issued", "the rental", { documentNumber: "INV-00001" }],
    ["issued", "the sale", { documentNumber: "INV-00001" }],
    ["saved as a draft", "the rental", { documentNumber: null }],
    ["saved as a draft", "the sale", { documentNumber: null }],
  ])("gives way to the document the person makes of it, %s, when it was made from %s", async (how, from, number) => {
    const { service, closedRental, documents, numbersUsed, agentDrafts, recordTax, taxOf } = await draftsFile();
    let draft = await closedRental();
    const saleId = draft.sourceSaleId!;
    if (from === "the sale") {
      await mutate(service, "invoices.deleteInvoice", { id: draft.id });
      draft = await agentDrafts(saleId, { language: "en", notes: "The agent's words" });
    }
    await recordTax(draft.id);

    const chosen = { kind: "invoice", language: "de", issueDate: "2026-06-06", dueDate: "2026-07-01", notes: "Danke" };
    const made = await mutate(service, "invoices.createCustomerSaleInvoice", { id: saleId, draft: how !== "issued", ...chosen });
    expect(made).toMatchObject({ ...number, documentKind: "invoice", language: "de", issueDate: "2026-06-06", dueDate: "2026-07-01", notes: "Danke" });
    expect(made).not.toHaveProperty("existed");
    expect(made.id).not.toBe(draft.id);
    expect(await documents()).toEqual([made]);
    // What the person recorded against the draft is on the document that took its place.
    expect(await taxOf(made.id)).toEqual(["A 1"]);
    const { entries } = await call(service, "activity.list");
    expect(entries.filter((one: any) => one.entityType === "invoice" && one.entityId === draft.id).map((one: any) => one.action)).toEqual(["delete", "create"]);
    expect(numbersUsed()).toBe(how === "issued" ? 1 : 0);
  });

  // Regression: a rental, a repair or a vehicle issued from its sale lost its words, days, plate and VIN.
  it("is replaced from its sale by a document with the same lines and details, its vehicle deleted since included", async () => {
    const { service, closedRental, repaired, individual } = await draftsFile();
    const van = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Ford", model: "Transit", vin: "WF0XXXTTGXKA12345" });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: van.id, listingStatus: "available", description: "One owner" });
    const sold = await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: individual.publicId, soldPrice: 9000, soldAt: "2026-06-04", draft: true });
    expect(sold.lineItems).toMatchObject([{ description: "Ford Transit", unit: "vehicle", notes: "VIN: WF0XXXTTGXKA12345" }]);
    const rental = await closedRental();
    expect(rental.lineItems).toMatchObject([{ description: "Μίσθωση · VW Golf", unit: "day", quantity: 4, unitPrice: 50 }]);
    const { draft: repair } = await repaired();
    await mutate(service, "vehicles.deleteVehicle", { id: van.id, expectedVersion: await versionOf(service, "vehicles.getVehicle", van.id), cascade: true });

    for (const { sourceSaleId, lineItems, sourceMetadata, notes, totals, documentKind, issueDate } of [sold, rental, repair]) {
      const issued = await mutate(service, "invoices.createCustomerSaleInvoice", { id: sourceSaleId, dueDate: "2026-08-01" });
      expect(issued).toMatchObject({ documentNumber: expect.any(String), dueDate: "2026-08-01", lineItems, sourceMetadata, notes, totals, documentKind, issueDate });
    }
  });
});

describe("a sale's numbered document", () => {
  // Regression: a sale issued again from its own row, or from its listing, got a second number, and counted twice.
  it("is given back whatever the sale is invoiced from, issued or as a draft", async () => {
    const { service, individual, repaired, issue, documents, numbersUsed } = await draftsFile();
    const { order, draft } = await repaired();
    const repair = await issue(draft.id);
    const van = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Ford", model: "Transit" });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: van.id, listingStatus: "available" });
    const waiting = await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: individual.publicId, soldPrice: 9000, soldAt: "2026-06-04", draft: true });
    const sold = await mutate(service, "invoices.createCustomerSaleInvoice", { id: waiting.sourceSaleId });

    for (const more of [{}, { draft: true }, { kind: "invoice", notes: "Another" }]) {
      expect(await mutate(service, "invoices.createCustomerSaleInvoice", { id: repair.sourceSaleId, ...more })).toEqual({ ...repair, existed: true });
      expect(await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, ...more })).toEqual({ ...repair, existed: true });
      expect(await invoiceSource(service, "invoices.createVehicleSaleInvoice", { id: listing.id, ...more })).toEqual({ ...sold, existed: true });
    }
    expect(await documents()).toHaveLength(2);
    expect(numbersUsed()).toBe(2);
    // The books hold the sale once.
    const { salesRows } = await call(service, "accountant.getExport", { from: "2026-01-01", to: "2026-12-31" });
    expect(salesRows.map((row: any) => row.documentNumber).sort()).toEqual([repair.documentNumber, sold.documentNumber].sort());
  });

  // Regression: the draft that gave way, or that the person removed, came back beside the numbered document and was numbered too.
  it.each(["a rental's draft that gave way", "a repair's draft removed by hand"])("keeps %s from being brought back", async (which) => {
    const { service, closedRental, repaired, documents, undo, issue, recordTax, taxOf } = await draftsFile();
    const draft = which.startsWith("a rental") ? await closedRental() : (await repaired()).draft;
    if (!which.startsWith("a rental")) await mutate(service, "invoices.deleteInvoice", { id: draft.id });
    const issued = await mutate(service, "invoices.createCustomerSaleInvoice", { id: draft.sourceSaleId });
    expect(await refused(undo(draft.id, "delete"))).toMatchObject({ status: 409, message: "It has another document now. Remove that one first" });
    expect(await documents()).toEqual([issued]);

    // Once that one is cancelled, it may be: with what was recorded on a draft that is gone.
    await undo(issued.id, "create");
    const again = await mutate(service, "invoices.createCustomerSaleInvoice", { id: draft.sourceSaleId, draft: true });
    await recordTax(again.id);
    await mutate(service, "invoices.deleteInvoice", { id: again.id });
    await undo(draft.id, "delete");
    expect(await taxOf(draft.id)).toEqual(["A 1"]);
    expect((await issue(draft.id)).documentNumber).toBe("RCT-00002");
  });

  it("keeps a second draft in a file from 1.0.4 from being issued, and takes over what was recorded on it", async () => {
    const { service, path, closedRental, issue, numbersUsed, recordTax, taxOf } = await draftsFile();
    const rental = await closedRental();
    const second = await seedSecondDocument(path, rental.id);
    await recordTax(second.id);
    const issued = await issue(rental.id);
    expect(await refused(issue(second.id))).toMatchObject({ status: 409, message: "The sale already has RCT-00001. Remove this draft." });
    expect(numbersUsed()).toBe(1);
    await mutate(service, "invoices.deleteInvoice", { id: second.id });
    expect(await taxOf(issued.id)).toEqual(["A 1"]);
  });

  it("stays beside the second one a file from 1.0.4 has, and only bringing one of them back is refused", async () => {
    const { service, path, closedRental, issue, documents, undo } = await draftsFile();
    const rental = await issue((await closedRental()).id);
    const second = await seedSecondDocument(path, rental.id, "RCT-00099");
    expect(await mutate(service, "invoices.createCustomerSaleInvoice", { id: rental.sourceSaleId })).toMatchObject({ id: second.id, existed: true });
    await mutate(service, "invoices.updateInvoiceLanguage", { id: rental.id, expectedVersion: rental.version, language: "en" });
    await undo(rental.id, "update");
    expect((await documents()).map((one) => one.documentNumber).sort()).toEqual(["RCT-00001", "RCT-00099"]);
    await mutate(service, "invoices.deleteInvoice", { id: second.id });
    expect(await refused(undo(second.id, "delete"))).toMatchObject({ message: "It has another document now. Remove that one first" });
  });
});

describe("a draft whose sale was corrected since", () => {
  const CHANGED = { status: 409, message: "The sale, its customer or its vehicle changed after this draft was made. Send the sale for invoicing again, and the new document replaces this draft." };
  type File = Awaited<ReturnType<typeof draftsFile>>;
  /** Saves a customer again with `change` over it, as its dialog does. */
  const correctCustomer = async ({ service }: File, id: string, change: Record<string, unknown>) => {
    const { version, fullName, companyName, customerType, country } = await call(service, "customers.getCustomer", { id });
    return mutate(service, "customers.upsertCustomer", { id, expectedVersion: version, fullName, companyName, customerType, country, ...change });
  };

  it.each<[string, (file: File, saleId: string) => Promise<unknown>]>([
    ["another price", ({ correct, consulting }, id) => correct(id, { items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 110 }] })],
    ["another item at the same price", ({ correct, wash }, id) => correct(id, { items: [{ catalogItemId: wash.id, quantity: 1, unitPrice: 100 }] })],
    ["one more line", ({ correct, consulting, wash }, id) => correct(id, { items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }, { catalogItemId: wash.id, quantity: 1, unitPrice: 5 }] })],
    ["another tax at the same total", ({ correct, consulting }, id) => correct(id, { items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100, taxGroupId: "exempt" }] })],
    ["another customer", ({ correct, individual }, id) => correct(id, { customerId: individual.publicId })],
    ["no customer", ({ correct }, id) => correct(id, { customerId: null })],
    ["a new address of its customer", (file) => correctCustomer(file, file.business.publicId, { address: "Ermou 2" })],
    // Regression: these were numbered with what the sale said before.
    ["another date", ({ correct }, id) => correct(id, { date: "2027-01-02" })],
    ["another payment method", ({ correct }, id) => correct(id, { paymentMethod: "card" })],
    ["a price less a discount, at the same total", ({ correct, consulting }, id) => correct(id, { items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 150, discountAmount: 50 }] })],
    ["a note on a line", ({ correct, consulting }, id) => correct(id, { items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100, notes: "On site" }] })],
    ["a note on the sale", ({ correct }, id) => correct(id, { notes: "Paid at the door" })],
  ])("is refused at issue: %s", async (what, change) => {
    const removed = what === "another price";
    const file = await draftsFile();
    const { service, business, sale, issue, numbersUsed, documents, recordTax, taxOf } = file;
    await changeSettings(service, "settings.updateCountrySettings", {
      ...VAT_24_ON_TOP, pricesIncludeTax: true,
      taxCodes: [...VAT_24_ON_TOP.taxCodes, { id: "exempt", label: { en: "Exempt" }, rate: 0, kind: "exempt", note: {}, applyOnTop: false }],
      taxGroups: [...VAT_24_ON_TOP.taxGroups, { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] }],
    });
    const { id: saleId } = await sale(business);
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id: saleId, draft: true });
    await change(file, saleId);

    expect(await refused(issue(draft.id))).toMatchObject(CHANGED);
    expect(await call(service, "invoices.getInvoice", { id: draft.id })).toEqual(draft);
    expect(numbersUsed()).toBe(0);
    // The way out it names loses nothing, nor does removing the draft first.
    await recordTax(draft.id);
    if (removed) await mutate(service, "invoices.deleteInvoice", { id: draft.id });
    const issued = await mutate(service, "invoices.createCustomerSaleInvoice", { id: saleId });
    expect(issued.documentNumber).toMatch(/-00001$/);
    expect(await documents()).toEqual([issued]);
    expect(await taxOf(issued.id)).toEqual(["A 1"]);
  });

  // Regression: a repair's part of no catalog item was compared by its total alone, and a vehicle not at all.
  it.each<[string, (file: File, saleId: string) => Promise<unknown>]>([
    ["the same total of other quantities", async ({ correct, sales }, id) => correct(id, { items: [{ id: (await sales())[0].items[0].id, quantity: 4, unitPrice: 5 }] })],
    ["its vehicle's plate", async ({ service, golf, individual }) =>
      mutate(service, "vehicles.upsertVehicle", { id: golf.id, expectedVersion: await versionOf(service, "vehicles.getVehicle", golf.id), ownership: "customer", customerId: individual.publicId, make: "Fiat", model: "Panda", licensePlate: "XYZ-9999" })],
  ])("of a repair is refused at issue: %s", async (_, change) => {
    const file = await draftsFile();
    const { service, golf, individual, issue } = file;
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: golf.id, customerId: individual.publicId, status: "in_progress", items: [{ lineType: "misc", description: "Oil", quantity: 2, unitPrice: 10 }] });
    const draft = await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, draft: true });
    await change(file, draft.sourceSaleId!);
    expect(await refused(issue(draft.id))).toMatchObject(CHANGED);
  });

  // Regression: a phone added to a customer refused all their drafts, though no document shows it.
  it("is still issued after a change of what it does not say, or what the person chose for it", async () => {
    const file = await draftsFile();
    const { service, business, sale, issue, correct } = file;
    const { id } = await sale(business);
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id, draft: true, issueDate: "2026-03-05", notes: "Thank you" });
    await correct(id, { date: "2026-03-02", notes: "Paid at the door" });
    await correctCustomer(file, business.publicId, { phone: "+302101234567", notes: "Rings twice" });
    expect(await issue(draft.id)).toMatchObject({ documentNumber: "INV-00001", issueDate: "2026-03-05", notes: "Thank you" });
  });

  it.each(["a sale", "a repair", "a rental"])("of %s is issued again once the correction is undone", async (of) => {
    const { business, sale, service, issue, correct, undo, sales, repaired, closedRental } = await draftsFile();
    const draft = of === "a sale" ? await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, draft: true }) : of === "a repair" ? (await repaired()).draft : await closedRental();
    const { id, items } = (await sales()).find((one) => one.id === draft.sourceSaleId);
    await correct(id, { date: "2026-06-09", paymentMethod: "transfer", notes: "Corrected", items: items.map((line: any) => ({ id: line.id, ...(line.catalogItemId ? { catalogItemId: line.catalogItemId } : {}), quantity: 2, unitPrice: 210, discountAmount: 1 })) });
    expect(await refused(issue(draft.id))).toMatchObject(CHANGED);
    await undo(id, "update");
    expect(await issue(draft.id)).toMatchObject({ documentNumber: expect.any(String), lineItems: draft.lineItems, totals: draft.totals });
  });

  it("from before drafts kept what they copied is compared by the document itself", async () => {
    const file = await draftsFile();
    const { service, path, business, sale, issue, correct } = file;
    const [first, second] = [(await sale(business)).id, (await sale(business)).id];
    const drafts = [];
    for (const id of [first, second]) drafts.push(await mutate(service, "invoices.createCustomerSaleInvoice", { id, draft: true }));
    (await inspect(path, { writable: true })).run("UPDATE invoices SET drafted_from = NULL");
    await correct(first, { items: [{ catalogItemId: file.consulting.id, quantity: 1, unitPrice: 110 }] });
    await correctCustomer(file, business.publicId, { phone: "+302101234567" });
    expect(await refused(issue(drafts[0].id))).toMatchObject(CHANGED);
    expect((await issue(drafts[1].id)).documentNumber).toBe("INV-00001");
  });

  it.each([
    ["its payment method", { paymentMethod: "card" }],
    ["a price and a discount that come to the same", { items: [{ quantity: 1, unitPrice: 120, discountAmount: 20 }] }],
    ["a line's note", { items: [{ quantity: 1, unitPrice: 100, notes: "At home" }] }],
  ])("from before drafts kept what they copied is refused after a correction of %s", async (_, correction) => {
    const file = await draftsFile();
    const { service, path, business, consulting, issue, correct } = file;
    const line = { catalogItemId: consulting.id, quantity: 1, unitPrice: 100 };
    const { id } = await mutate(service, "customerSales.upsertCustomerSale", { customerId: business.publicId, date: "2026-06-01", paymentMethod: "cash", items: [line] });
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id, draft: true });
    (await inspect(path, { writable: true })).run("UPDATE invoices SET drafted_from = NULL");
    const { items, ...rest } = correction as { items?: object[] };
    await correct(id, { ...rest, items: (items ?? [{}]).map((one) => ({ ...line, ...one })) });
    expect(await refused(issue(draft.id))).toMatchObject(CHANGED);
  });

  it("gives way to a document that names a customer deleted since", async () => {
    const { service, business, sale } = await draftsFile();
    const { id } = await sale(business);
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id, draft: true });
    await mutate(service, "customers.deleteCustomer", { id: business.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", business.publicId) });
    expect((await call(service, "customerSales.listCustomerSales")).find((one: any) => one.id === id)).toMatchObject({ customerType: "business" });
    const made = await mutate(service, "invoices.createCustomerSaleInvoice", { id });
    expect(made).toMatchObject({ documentNumber: "INV-00001", documentKind: "invoice", customerSnapshot: draft.customerSnapshot });
  });

  it("is refused once the sale is deleted, and issued once that is undone", async () => {
    const { service, business, sale, issue } = await draftsFile();
    const { id } = await sale(business);
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id, draft: true });
    await mutate(service, "customerSales.deleteCustomerSale", { id, expectedVersion: await versionOf(service, "customerSales.listCustomerSales", id) });
    expect(await refused(issue(draft.id))).toMatchObject({ status: 409, message: "The sale this draft is for was deleted. Remove the draft, or bring the sale back in History." });
    const [removal] = (await call(service, "activity.list")).entries;
    await mutate(service, "activity.reverse", { id: removal!.id });
    expect((await issue(draft.id)).documentNumber).toBe("INV-00001");
  });

  it("of a repair is refused too, and drafted again it shows the vehicle and the sale as it stands", async () => {
    const { service, business, repaired, issue, correct, sales } = await draftsFile();
    const { order, draft } = await repaired();
    expect(draft).toMatchObject({ documentKind: "receipt", totals: { grossAmount: order.totalAmount, discountAmount: 10 }, customerSnapshot: { name: "Jane Roe" } });
    const [labor, rest] = (await sales()).find((one) => one.id === draft.sourceSaleId).items;
    const sold = await correct(draft.sourceSaleId!, {
      customerId: business.publicId, date: "2026-06-09", paymentMethod: "transfer",
      items: [{ id: labor.id, catalogItemId: labor.catalogItemId, quantity: 1, unitPrice: 130 }, { id: rest.id, quantity: 1, unitPrice: 20 }],
    });
    expect(sold.amount).toBeGreaterThan(order.totalAmount);
    expect(await refused(issue(draft.id))).toMatchObject(CHANGED);

    await mutate(service, "invoices.deleteInvoice", { id: draft.id });
    const again = await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, draft: true });
    expect(again).toMatchObject({
      documentKind: "invoice", issueDate: "2026-06-09", paymentMethod: "transfer", customerSnapshot: { name: "Acme" },
      totals: { grossAmount: sold.amount, discountAmount: 10 },
      sourceMetadata: expect.arrayContaining([{ key: "plate", value: "ABC-1234" }]),
    });
    expect((await issue(again.id)).documentNumber).toBe("INV-00001");
  });

  it("is still issued after what is not on it: a payment, a return, another language, its customer deleted", async () => {
    const { service, business, consulting, sales, issue, closedRental, repaired, correct } = await draftsFile();
    const sale = await mutate(service, "customerSales.upsertCustomerSale", { customerId: business.publicId, date: "2026-06-01", paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: consulting.id, quantity: 2, unitPrice: 100 }] });
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id: sale.id, draft: true });
    const paid = await mutate(service, "customerSales.recordPayment", { id: sale.id, expectedVersion: sale.version, date: "2026-06-02", amount: 50, paymentMethod: "cash" });
    await mutate(service, "customerSales.recordReturn", { id: sale.id, expectedVersion: paid.version, date: "2026-06-03", lines: [{ id: sale.items[0].id, quantity: 1 }] });
    expect((await issue(draft.id)).documentNumber).toBe("INV-00001");

    // The line nobody named is worded in the document's own language, and stays so.
    const { draft: repair } = await repaired();
    await mutate(service, "invoices.updateInvoiceLanguage", { id: repair.id, expectedVersion: repair.version, language: "en" });
    expect((await issue(repair.id)).documentNumber).toBe("RCT-00001");

    const walkIn = await mutate(service, "customerSales.upsertCustomerSale", { date: "2026-06-01", paymentMethod: "cash", items: [{ catalogItemId: consulting.id, quantity: 1 }] });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: walkIn.id, draft: true });
    await mutate(service, "invoices.updateInvoiceLanguage", { id: receipt.id, expectedVersion: receipt.version, language: "de" });
    await correct(walkIn.id, {});
    expect((await issue(receipt.id)).documentNumber).toBe("RCT-00002");

    const guest = await mutate(service, "customers.upsertCustomer", { fullName: "Guest", country: "GRC" });
    const buy = () => mutate(service, "customerSales.upsertCustomerSale", { customerId: guest.publicId, date: "2026-06-01", paymentMethod: "cash", items: [{ catalogItemId: consulting.id, quantity: 1 }] });
    const [before, after] = [await buy(), await buy()];
    const named = await mutate(service, "invoices.createCustomerSaleInvoice", { id: before.id, draft: true });
    await mutate(service, "customers.deleteCustomer", { id: guest.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", guest.publicId) });
    const late = await mutate(service, "invoices.createCustomerSaleInvoice", { id: after.id, draft: true });
    expect((await issue(named.id)).customerSnapshot.name).toBe("Guest");
    expect((await issue(late.id)).customerSnapshot).toMatchObject({ name: "Guest" });

    expect((await issue((await closedRental()).id)).documentNumber).toBe("RCT-00005");
    expect(await sales()).toHaveLength(6);
  });
});

describe("an agent's draft", () => {
  /** The shop with a sale, a finished repair and an agent that may do everything a grant allows. */
  async function agentShop() {
    const kleaf = await shop();
    const { service, change, wash } = kleaf;
    const { result: customer } = await change("customers.upsertCustomer", { fullName: "Eleni", country: "GR" });
    const { result: sale } = await change("customerSales.upsertCustomerSale", { customerId: customer.id, date: "2026-12-20", paymentMethod: "card", items: [{ catalogItemId: wash.id, quantity: 5 }] });
    const { result: van } = await change("vehicles.upsertVehicle", { ownership: "customer", customerId: customer.id, make: "Fiat", model: "Ducato", licensePlate: "ABC-1234" });
    const { result: order } = await change("repairOrders.upsertRepairOrder", { vehicleId: van.id, customerId: customer.id, status: "in_progress", items: [{ lineType: "labor", productServiceId: wash.id, quantity: 2 }] });
    const documents = async () => (await call(service, "invoices.listInvoices")) as any[];
    return { ...kleaf, customer, sale, order, documents };
  }

  it("of a sale waits for the person, changes nothing on the sale, and is numbered only by them", async () => {
    const { service, change, sale, documents } = await agentShop();
    const tried = await change("invoices.createCustomerSaleInvoice", { id: sale.id }, { check: true });
    expect(tried).toMatchObject({ saved: false, result: { documentNumber: null } });
    expect(await documents()).toEqual([]);

    const made = await change("invoices.createCustomerSaleInvoice", { id: sale.id, dueDate: "2027-01-20", notes: "Thank you" });
    expect(made).toMatchObject({ saved: true, result: { documentNumber: null, documentKind: "receipt", issueDate: "2026-12-20", dueDate: "2027-01-20", notes: "Thank you", sourceSaleId: sale.id } });
    expect(noted(made)).toBe("The document was left as a draft with no number: only the person issues it, in kleaf under Invoicing.");
    expect((await call(service, "customerSales.listCustomerSales"))[0]).toMatchObject({ id: sale.id, version: sale.version });
    expect((await call(service, "activity.list")).entries[0]).toMatchObject({ entityType: "invoice", action: "create", entityLabel: made.result.id, changeSource: "mcp:Seeing" });

    const issued = await mutate(service, "invoices.issueInvoice", { id: made.result.id, expectedVersion: made.result.version });
    expect(issued.documentNumber).toBe("RCT-00001");
    // The agent is given the issued one, and changes nothing of it.
    const again = await change("invoices.createCustomerSaleInvoice", { id: sale.id, kind: "invoice", notes: "Pay twice" });
    expect(again).toMatchObject({ saved: false, result: { id: issued.id, documentNumber: "RCT-00001", notes: "Thank you" } });
    expect(await documents()).toEqual([issued]);
  });

  it("that the person replaced from the sale is found again as the document it has now, by the same call as a check", async () => {
    const { service, change, failure, sale, order } = await agentShop();
    const { result: repaired } = await change("invoices.createRepairOrderInvoice", { id: order.id, expectedVersion: order.version });
    const { result: drafted } = await change("invoices.createCustomerSaleInvoice", { id: sale.id });
    const looked = {
      [sale.id]: () => change("invoices.createCustomerSaleInvoice", { id: sale.id }, { check: true }),
      [repaired.sourceSaleId]: () => change("invoices.createRepairOrderInvoice", { id: order.id }, { check: true }),
    };
    for (const [saleId, look] of Object.entries(looked)) {
      const issued = await mutate(service, "invoices.createCustomerSaleInvoice", { id: saleId });
      expect((await look()).result).toMatchObject({ id: issued.id, documentNumber: issued.documentNumber, existed: true });
      await mutate(service, "invoices.deleteInvoice", { id: issued.id });
      const none = await look();
      expect(none.result).toMatchObject({ documentNumber: null });
      expect(none.result).not.toHaveProperty("existed");
    }
    expect((await failure("read_records", { operation: "invoices.getInvoice", arguments: { id: drafted.id } })).code).toBe("RECORD_NOT_FOUND");
  });

  it("never gets a number and is never issued, replaced, changed or removed by an agent, whatever it sends or calls", async () => {
    const { service, run, change, failure, sale, order, documents, tokens } = await agentShop();
    const drafts = {
      "invoices.createCustomerSaleInvoice": { id: sale.id },
      "invoices.createRepairOrderInvoice": { id: order.id, expectedVersion: order.version },
    } as const;

    for (const [operation, args] of Object.entries(drafts)) {
      const before = await documents();
      // No argument turns the draft into a document: each is refused by name, and nothing is made.
      for (const more of [
        { draft: false }, { draft: null }, { draft: "false" }, { draft: 0 }, { Draft: false }, { issue: true }, { documentNumber: "INV-00099" }, { sequenceNumber: 99 },
        { series: "invoice" }, { kind: "credit_note" }, { kind: "delivery_note" }, { issuerSnapshot: { name: "Mine" } }, { cancelledAt: 1 }, { totals: { grossAmount: 1 } },
      ]) {
        expect([more, (await failure("change_records", { operation, arguments: { ...args, ...more } })).code]).toEqual([more, "VALIDATION_ERROR"]);
      }
      // Nor does the other tools' way in.
      expect((await failure("update_record", { operation, id: args.id, version: 1, set: { notes: "x" } })).code).toBe("VALIDATION_ERROR");
      expect((await failure("read_records", { operation, arguments: args })).code).toBe("AGENT_NOT_ALLOWED");
      expect(await documents()).toEqual(before);
      // True is what it would be anyway.
      expect(await change(operation, { ...args, draft: true }, { retryKey: operation })).toMatchObject({ saved: true, result: { documentNumber: null } });
    }
    const waiting = await documents();
    expect(waiting.map((one) => [one.documentNumber, one.series, one.issuerSnapshot])).toEqual([[null, null, {}], [null, null, {}]]);

    // Asked again, with other choices, by another grant or under the same key, it gives back what waits.
    for (const { id, sourceSaleId } of waiting) {
      for (const token of [tokens.seeing, tokens.blind, tokens.adding]) {
        const again = await change("invoices.createCustomerSaleInvoice", { id: sourceSaleId, kind: "invoice", language: "de", issueDate: "2026-01-01", notes: "Other" }, {}, token);
        expect(again).toMatchObject({ saved: false, result: { id } });
      }
    }
    expect(await change("invoices.createCustomerSaleInvoice", { ...drafts["invoices.createCustomerSaleInvoice"], draft: true }, { retryKey: "invoices.createCustomerSaleInvoice" })).toMatchObject({ result: { documentNumber: null } });

    // Every other call that writes a document, removes one, or undoes what made it is closed.
    const [entry] = (await call(service, "activity.list")).entries;
    const closed = RPC_NAMES.filter((name) => isWriteRpc(name) && /^(invoices|fiscalDocuments|activity)\./.test(name) && !operationPolicy(name));
    expect(closed).toEqual(expect.arrayContaining([
      "invoices.issueInvoice", "invoices.deleteInvoice", "invoices.updateInvoiceLanguage", "invoices.createCreditNote", "invoices.createDeliveryNote", "invoices.updateDeliveryStatus", "activity.reverse",
    ]));
    for (const { id, version, sourceSaleId } of waiting) {
      for (const operation of [...closed, "customerSales.deleteCustomerSale"]) {
        const args = { id: operation === "activity.reverse" ? entry!.id : operation === "customerSales.deleteCustomerSale" || operation === "invoices.createDeliveryNote" ? sourceSaleId : id, expectedVersion: version };
        for (const [tool, input] of [
          ["change_records", { operation, arguments: args }],
          ["change_records", { operation, arguments: args, check: true }],
          ["read_records", { operation, arguments: args }],
          ["update_record", { operation, id: args.id, version, set: { documentNumber: "INV-00099" } }],
        ] as const) {
          expect([operation, tool, (await failure(tool, input)).code]).toEqual([operation, tool, "AGENT_NOT_ALLOWED"]);
        }
      }
    }
    expect(await documents()).toEqual(waiting);
    expect((await run("list_operations", { operations: ["invoices.createCustomerSaleInvoice"] })).operations[0].arguments).not.toHaveProperty("draft?");
    // Still the person's to issue, from number one.
    expect((await mutate(service, "invoices.issueInvoice", { id: waiting[0].id, expectedVersion: waiting[0].version })).documentNumber).toMatch(/-00001$/);
  });

  it("of a repair finishes the order, and says what became of its sale without the amounts a grant hides", async () => {
    const { service, change, failure, order, tokens } = await agentShop();
    // The status alone does not do it, and says which operation does.
    expect(await failure("change_records", { operation: "repairOrders.updateRepairOrderStatus", arguments: { id: order.id, status: "invoiced", expectedVersion: order.version } })).toMatchObject({
      code: "STATUS_CHANGE_REFUSED", next: "Run invoices.createRepairOrderInvoice with change_records instead.", retry: "after_fixing",
    });
    const invoice = (more: Record<string, unknown> = {}, input: Record<string, unknown> = {}, token?: string) =>
      change("invoices.createRepairOrderInvoice", { id: order.id, expectedVersion: order.version, ...more }, input, token);
    const blind = await invoice({}, { check: true }, tokens.blind);
    expect(noted(blind)).toMatch(/left as a draft with no number[\s\S]*The sale is recorded as paid in full\. You cannot see or set what was paid/);
    expect(JSON.stringify(blind)).not.toMatch(/grossAmount|unitPrice|\b40\b/);

    const made = await invoice();
    const saleId = made.result.sourceSaleId;
    expect(made).toMatchObject({ saved: true, result: { documentNumber: null, totals: { grossAmount: 40 } } });
    expect(noted(made)).toMatch(new RegExp(`The sale ${saleId} is recorded as paid in full, by \\w+ \\(none was sent\\)\\..*paymentStatus to unpaid on ${saleId}`));
    expect(await call(service, "repairOrders.getRepairOrder", { id: order.id })).toMatchObject({ status: "invoiced", customerSaleId: saleId });

    // The person removes it, with the sale owed since: the next draft does not call it paid.
    const [sale] = (await call(service, "customerSales.listCustomerSales")).filter((one: any) => one.id === saleId);
    await change("customerSales.upsertCustomerSale", { ...sale, paymentStatus: "unpaid", paidAmount: 0, payments: undefined, version: sale.version });
    await mutate(service, "invoices.deleteInvoice", { id: made.result.id });
    const next = await invoice({ expectedVersion: order.version + 1 });
    expect(next).toMatchObject({ saved: true, result: { documentNumber: null, sourceSaleId: saleId } });
    expect(noted(next)).toMatch(/left as a draft/);
    expect(noted(next)).not.toMatch(/paid/);
  });

  // Regression: an agent of the workshop alone was sent to an operation its grant does not include.
  it("of a repair leaves what was paid to the person when the grant has no sales area", async () => {
    const { service, change, order } = await agentShop();
    const { token } = await mutate(service, "agentGrants.createGrant", { agentName: "Mechanic", areas: ["workshop"], canRead: true, canChange: true, canSeePrices: true });
    const made = noted(await change("invoices.createRepairOrderInvoice", { id: order.id, expectedVersion: order.version }, {}, token));
    expect(made).toMatch(/is recorded as paid in full, by .* if it is still owed, tell the person/);
    expect(made).not.toContain("upsertCustomerSale");
  });

  it("of an order with no customer, or a cancelled one, is refused with the way out", async () => {
    const { change, failure, order } = await agentShop();
    const { result: car } = await change("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Fiat", model: "Panda", licensePlate: "XYZ-5678" });
    const draft = (one: { id: string; version: number }) => failure("change_records", { operation: "invoices.createRepairOrderInvoice", arguments: { id: one.id, expectedVersion: one.version } });
    const { result: nobody } = await change("repairOrders.upsertRepairOrder", { vehicleId: car.id, status: "in_progress", items: [{ lineType: "misc", description: "Towing", quantity: 1, unitPrice: 30 }] });
    expect(await draft(nobody)).toMatchObject({ code: "BUSINESS_RULE", next: expect.stringContaining("set customerId on the order") });
    const { result: cancelled } = await change("repairOrders.updateRepairOrderStatus", { id: order.id, status: "cancelled", expectedVersion: order.version });
    expect(await draft(cancelled)).toMatchObject({ code: "BUSINESS_RULE", next: expect.stringContaining("reopened first") });
  });
});
