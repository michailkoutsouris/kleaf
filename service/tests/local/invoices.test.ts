// Invoices of customer sales with their per-kind numbering series, the document
// language, credit notes and delivery notes, on a fresh business file through
// the local service's dispatch. The documents are the five business document
// kinds, numbered in their document series, titled from the Greek preset.
// Repair-order, vehicle-sale and rental invoices are tested with those modules.
import { describe, expect, it, vi } from "vitest";

import presetFile from "../../../data/country-presets.json";

import type { LocalService } from "../../src/local/service";
import { documentWording } from "../../../src/shared/document-wording";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf, addLocation } from "./helpers";

/**
 * A business file with a business customer's sale SAL-INV00001 (2 hours of
 * consulting at 100) and an individual's sale SAL-INV00002 (1 hour at 50).
 */
async function invoicingFile() {
  // A Greek business, whose documents default to Greek, in euros.
  const file = await freshBusinessFile({}, { country: "GR" });
  const { service } = file;
  await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0 });
  await changeSettings(service, "settings.updateCountrySettings", {
    taxCodes: [{ id: "vat-24", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
    taxGroups: [{ id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] }],
    defaultTaxGroup: "vat-24",
    documentTitles: presetFile.presets.GR.documentTitles,
  });
  await mutate(service, "businessProfile.saveBusinessProfile", { companyName: "Test Co", taxId: "094014201", address: "Ermou 1", city: "Athens", postalCode: "10563" });
  await addLocation(service, "Test HQ", "warehouse");
  const business = await mutate(service, "customers.upsertCustomer", {
    customerType: "business",
    fullName: "Acme LLC",
    companyName: "Acme LLC",
    email: "buyer@acme.example",
    address: "1 Main Street",
    city: "Athens",
    postalCode: "10431",
    country: "GRC",
  });
  const individual = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane Roe", country: "GRC" });
  const consulting = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consulting",
    defaultPrice: 100,
    unitLabel: "hour",
    itemType: "service",
    manualTemplate: { templateName: "Consulting" },
  });
  await mutate(service, "customerSales.upsertCustomerSale", {
    id: "SAL-INV00001",
    customerId: business.publicId,
    date: "2026-03-01",
    paymentMethod: "transfer",
    items: [{ catalogItemId: consulting.id, quantity: 2, unitPrice: 100 }],
  });
  await mutate(service, "customerSales.upsertCustomerSale", {
    id: "SAL-INV00002",
    customerId: individual.publicId,
    date: "2026-03-02",
    paymentMethod: "cash",
    items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 50 }],
  });
  return { ...file, individual, consulting };
}

describe("invoicing a customer sale", () => {
  it("issues a business customer's sale as an invoice, numbered in its series", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });

    expect(invoice).toMatchObject({
      id: expect.stringMatching(/^INV-/),
      documentKind: "invoice",
      series: "invoice",
      documentNumber: "INV-00001",
      sourceType: "customer_sale",
      sourceId: "SAL-INV00001",
      currency: "EUR",
      customerSnapshot: expect.objectContaining({ name: "Acme LLC", email: "buyer@acme.example" }),
      totals: expect.objectContaining({ grossAmount: 200, currency: "EUR" }),
      labels: expect.objectContaining({ title: "Σημείωμα χρέωσης" }),
    });
    expect(await call(service, "invoices.getInvoice", { id: invoice.id })).toEqual(invoice);
    expect(await call(service, "invoices.listInvoices")).toEqual([invoice]);
  });

  it("carries the tax each sale line saved from its tax group", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });

    // 200 tax-included under the 24% default group.
    expect(invoice.totals).toMatchObject({ netAmount: 161.29, vatAmount: 38.71, grossAmount: 200 });
    expect(invoice.lineItems).toEqual([expect.objectContaining({ vatRate: 24, netAmount: 161.29, vatAmount: 38.71, grossAmount: 200 })]);
  });

  it("copies each sale line's quantity as sold, half an hour included", async () => {
    const { service, individual, consulting } = await invoicingFile();
    await mutate(service, "customerSales.upsertCustomerSale", {
      id: "SAL-INV00003",
      customerId: individual.publicId,
      date: "2026-03-03",
      paymentMethod: "cash",
      items: [{ catalogItemId: consulting.id, quantity: 0.5, unitPrice: 50 }],
    });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00003" });

    expect(receipt.lineItems).toEqual([expect.objectContaining({ quantity: 0.5, grossAmount: 25 })]);
  });

  it("issues an individual's sale as a receipt in its own series", async () => {
    const { service } = await invoicingFile();
    await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00002" });

    expect(receipt).toMatchObject({
      documentKind: "receipt",
      series: "receipt",
      documentNumber: "RCT-00001",
      labels: expect.objectContaining({ title: "Σημείωμα πώλησης" }),
    });
  });

  it("twice with the same client mutation id returns the same invoice and uses no new document number", async () => {
    const { service, path } = await invoicingFile();
    const args = { id: "SAL-INV00001", clientMutationId: "invoice-1" };
    const first = await call(service, "invoices.createCustomerSaleInvoice", args);

    expect(await call(service, "invoices.createCustomerSaleInvoice", args)).toEqual(first);
    const db = await inspect(path);
    expect(db.all("SELECT document_number FROM invoices")).toEqual([{ document_number: "INV-00001" }]);
    expect(db.all("SELECT series, last_number FROM invoice_sequences")).toEqual([{ series: "invoice", last_number: 1 }]);
  });

  it("again with a fresh client mutation id returns the sale's live invoice", async () => {
    const { service, path } = await invoicingFile();
    const first = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });

    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" })).id).toBe(first.id);
    expect((await inspect(path)).all("SELECT last_number FROM invoice_sequences")).toEqual([{ last_number: 1 }]);
  });

  it("is refused by the unique constraint when its document number is already taken, writing nothing", async () => {
    const { service, path } = await invoicingFile();
    await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const seed = await inspect(path, { writable: true });
    // A business file whose counter fell behind: the next number is one already issued.
    seed.run("UPDATE customer_sales SET customer_id = ? WHERE public_id = 'SAL-INV00002'",
      ...Object.values(seed.all("SELECT customer_id FROM customer_sales WHERE public_id = 'SAL-INV00001'")[0]));
    seed.run("UPDATE invoice_sequences SET last_number = 0 WHERE series = 'invoice'");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00002" })).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(seed.all("SELECT document_number FROM invoices")).toEqual([{ document_number: "INV-00001" }]);
    expect(seed.all("SELECT last_number FROM invoice_sequences")).toEqual([{ last_number: 0 }]);
  });
});

describe("a credit note", () => {
  it("credits a business invoice in full, referencing it, in the credit note series", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id });

    expect(credit).toMatchObject({
      documentKind: "credit_note",
      series: "credit_note",
      documentNumber: "CRN-00001",
      sourceType: "invoice_credit",
      sourceId: invoice.publicId,
      relatedInvoiceId: invoice.publicId,
      totals: expect.objectContaining({ grossAmount: 200 }),
      customerSnapshot: invoice.customerSnapshot,
      lineItems: invoice.lineItems,
      labels: expect.objectContaining({ title: "Σημείωμα πίστωσης" }),
      sourceMetadata: [{ key: "creditsDocument", value: "INV-00001" }],
    });
    // One credit note per document.
    expect((await mutate(service, "invoices.createCreditNote", { id: invoice.id })).id).toBe(credit.id);
  });

  it("of a receipt is a credit note too, sharing the credit note series", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00002" });

    expect(await mutate(service, "invoices.createCreditNote", { id: receipt.id })).toMatchObject({
      documentNumber: "CRN-00002",
      labels: expect.objectContaining({ title: "Σημείωμα πίστωσης" }),
    });
  });

  it("cannot be credited, nor can a delivery note or a cancelled document", async () => {
    const { service, path } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    const delivery = await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00001" });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00002" });
    (await inspect(path, { writable: true })).run("UPDATE invoices SET cancelled_at = 1 WHERE public_id = ?", receipt.publicId);

    await expect(mutate(service, "invoices.createCreditNote", { id: credit.id })).rejects.toMatchObject({ message: "Only an invoice or a receipt can be credited." });
    await expect(mutate(service, "invoices.createCreditNote", { id: delivery.id })).rejects.toMatchObject({ message: "Only an invoice or a receipt can be credited." });
    await expect(mutate(service, "invoices.createCreditNote", { id: receipt.id })).rejects.toMatchObject({ message: "Cancelled documents cannot be credited" });
  });
});

describe("a delivery note", () => {
  it("lists the sale's quantities without money, with its transport details", async () => {
    const { service } = await invoicingFile();
    const delivery = await mutate(service, "invoices.createDeliveryNote", {
      id: "SAL-INV00001",
      vehiclePlate: "ABX-1234",
      purpose: "sale",
      dispatchDate: "2026-03-01",
    });

    expect(delivery).toMatchObject({
      documentKind: "delivery_note",
      series: "delivery_note",
      documentNumber: "DLN-00001",
      lineItems: [expect.objectContaining({ description: "Consulting", quantity: 2, unitPrice: 0, grossAmount: 0 })],
      totals: expect.objectContaining({ grossAmount: 0 }),
      labels: expect.objectContaining({ title: "Λίστα συσκευασίας" }),
      deliveryDetails: {
        vehiclePlate: "ABX-1234",
        loadingAddress: "Ermou 1, 10563 Athens", // the business profile issuing needs
        unloadingAddress: "1 Main Street, 10431 Athens",
        purpose: "sale",
        dispatchDate: "2026-03-01",
        dispatchTime: null,
        status: "issued",
        deliveredAt: null,
      },
    });
    // One delivery note per sale.
    expect((await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00001" })).id).toBe(delivery.id);
  });

  it("moves from issued to in transit to delivered, stamping the delivery", async () => {
    const { service } = await invoicingFile();
    const delivery = await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00001" });

    const moving = await mutate(service, "invoices.updateDeliveryStatus", { id: delivery.id, expectedVersion: await versionOf(service, "invoices.getInvoice", delivery.id), status: "in_transit" });
    expect(moving.deliveryDetails).toMatchObject({ status: "in_transit", deliveredAt: null });
    const done = await mutate(service, "invoices.updateDeliveryStatus", { id: delivery.id, expectedVersion: await versionOf(service, "invoices.getInvoice", delivery.id), status: "delivered" });
    expect(done.deliveryDetails).toMatchObject({ status: "delivered", deliveredAt: expect.any(Number) });
  });

  it("moves one step forward at a time and stays delivered (DELIVERY_MACHINE)", async () => {
    const { service } = await invoicingFile();
    const delivery = await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00001" });
    const move = async (status: string) =>
      mutate(service, "invoices.updateDeliveryStatus", { id: delivery.id, expectedVersion: await versionOf(service, "invoices.getInvoice", delivery.id), status });

    await expect(move("delivered")).rejects.toThrow("cannot move from issued to delivered");
    await move("in_transit");
    await move("delivered");
    await expect(move("issued")).rejects.toThrow("cannot move from delivered to issued");
  });

  it("is the only document with a delivery status", async () => {
    const { service } = await invoicingFile();
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00002" });

    await expect(mutate(service, "invoices.updateDeliveryStatus", { id: receipt.id, expectedVersion: await versionOf(service, "invoices.getInvoice", receipt.id), status: "delivered" })).rejects.toMatchObject({
      message: "Only delivery notes carry a delivery status",
    });
  });

  it("refuses advancing delivery status on a draft or cancelled delivery note", async () => {
    const { service } = await invoicingFile();
    const draft = await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00001", draft: true });
    await expect(
      mutate(service, "invoices.updateDeliveryStatus", { id: draft.id, expectedVersion: draft.version, status: "in_transit" }),
    ).rejects.toMatchObject({ status: 409, message: "Issue the delivery note before updating its delivery status" });

    const issuedNote = await mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: draft.version });
    const moved = await mutate(service, "invoices.updateDeliveryStatus", { id: issuedNote.id, expectedVersion: issuedNote.version, status: "in_transit" });
    expect(moved.deliveryDetails).toMatchObject({ status: "in_transit" });

    // Cancelling an issued delivery note via History reversal locks further status changes.
    const issuedDirect = await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00002" });
    const entry = ((await call(service, "activity.list")).entries as any[]).find(
      (e) => e.entityType === "invoice" && e.entityId === issuedDirect.id,
    );
    await mutate(service, "activity.reverse", { id: entry.id });
    const cancelled = await call(service, "invoices.getInvoice", { id: issuedDirect.id });
    expect(cancelled.cancelledAt).not.toBeNull();
    await expect(
      mutate(service, "invoices.updateDeliveryStatus", { id: cancelled.id, expectedVersion: cancelled.version, status: "in_transit" }),
    ).rejects.toMatchObject({ status: 409, message: "Cancelled delivery notes cannot change delivery status" });
  });
});

describe("the document language", () => {
  it("relabels the document in the new language; its source details are wording keys, worded when shown", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    expect(invoice.sourceMetadata).toEqual([{ key: "saleId", value: "SAL-INV00001" }]);
    const english = await mutate(service, "invoices.updateInvoiceLanguage", { id: invoice.id, expectedVersion: await versionOf(service, "invoices.getInvoice", invoice.id), language: "en" });

    expect(english).toMatchObject({
      language: "en",
      labels: expect.objectContaining({ title: "Statement of charges", grandTotal: "Amount due" }),
      sourceMetadata: [{ key: "saleId", value: "SAL-INV00001" }],
      documentNumber: "INV-00001",
    });
  });

  it("re-words a walk-in customer's name, the one wording a document stores", async () => {
    const { service, consulting } = await invoicingFile();
    await mutate(service, "customerSales.upsertCustomerSale", {
      id: "SAL-WALKIN01",
      date: "2026-03-03",
      paymentMethod: "cash",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 10 }],
    });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-WALKIN01" });
    expect(receipt.customerSnapshot).toMatchObject({ name: documentWording("el").source.walkInCustomer, walkIn: true });

    const english = await mutate(service, "invoices.updateInvoiceLanguage", { id: receipt.id, expectedVersion: await versionOf(service, "invoices.getInvoice", receipt.id), language: "en" });
    expect(english.customerSnapshot).toMatchObject({ name: "Walk-in customer", walkIn: true });
  });
});

describe("a document in any of the interface's languages (SPE-9)", () => {
  it.each([
    ["de", { issueDate: "Ausstellungsdatum", grandTotal: "Zu zahlen", paymentMethods: expect.objectContaining({ cash: "Bar" }) }, "Verkaufs-Nr."],
    ["fr", { issueDate: "Date d'émission", grandTotal: "Montant à payer", paymentMethods: expect.objectContaining({ cash: "Espèces" }) }, "N° de vente"],
    ["es", { issueDate: "Fecha de emisión", grandTotal: "Importe a pagar", paymentMethods: expect.objectContaining({ cash: "Efectivo" }) }, "N.º de venta"],
    ["it", { issueDate: "Data di emissione", grandTotal: "Importo dovuto", paymentMethods: expect.objectContaining({ cash: "Contanti" }) }, "N. vendita"],
  ] as const)("is issued in %s, its fixed wording and source details included", async (language, labels, saleId) => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001", language });

    expect(invoice).toMatchObject({ language, labels: expect.objectContaining(labels), sourceMetadata: [{ key: "saleId", value: "SAL-INV00001" }] });
    // The source detail is worded in the document's language when shown.
    expect(documentWording(language).source.saleId).toBe(saleId);
    // And back: relabelled in English.
    expect(await mutate(service, "invoices.updateInvoiceLanguage", { id: invoice.id, expectedVersion: await versionOf(service, "invoices.getInvoice", invoice.id), language: "en" })).toMatchObject({
      language: "en",
      sourceMetadata: [{ key: "saleId", value: "SAL-INV00001" }],
    });
  });

  it("refuses a language the app has no wording for", async () => {
    const { service } = await invoicingFile();
    await expect(mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001", language: "pt" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});

describe("removing a document", () => {
  it("takes it out of the list and leaves the other documents", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    await mutate(service, "invoices.createDeliveryNote", { id: "SAL-INV00001" });
    await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00002" });

    expect(await mutate(service, "invoices.deleteInvoice", { id: invoice.id })).toEqual({ success: true });
    expect(await call(service, "invoices.getInvoice", { id: invoice.id })).toBeNull();
    expect((await call(service, "invoices.listInvoices")).map((d: any) => d.documentNumber).sort()).toEqual(["CRN-00001", "DLN-00001", "RCT-00001"]);
  });
});

describe("History", () => {
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "invoice");

  it("records issuing and removing invoices and credit notes from the desktop app", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    await mutate(service, "invoices.deleteInvoice", { id: credit.id });

    expect((await history(service)).map((e) => [e.action, e.entityLabel, e.changeSource]).reverse()).toEqual([
      ["create", "INV-00001", "desktop"],
      ["create", "CRN-00001", "desktop"],
      ["delete", "CRN-00001", "desktop"],
    ]);
  });

  it("undoes issuing a document by cancelling it, keeping its number in the series", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const [issue] = await history(service);

    expect(await mutate(service, "activity.reverse", { id: issue.id })).toMatchObject({ reversed: true });
    expect(await call(service, "invoices.getInvoice", { id: invoice.id })).toMatchObject({
      documentNumber: "INV-00001",
      cancelledAt: expect.any(Number),
    });
    await expect(mutate(service, "invoices.createCreditNote", { id: invoice.id })).rejects.toMatchObject({
      message: "Cancelled documents cannot be credited",
    });
  });

  it("undoes removing a credit note by bringing it back", async () => {
    const { service } = await invoicingFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-INV00001" });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    await mutate(service, "invoices.deleteInvoice", { id: credit.id });
    const [removal] = await history(service);

    expect(await mutate(service, "activity.reverse", { id: removal.id })).toMatchObject({ reversed: true });
    expect(await call(service, "invoices.getInvoice", { id: credit.id })).toMatchObject({ documentNumber: "CRN-00001", cancelledAt: null });
    expect((await history(service))[0]).toMatchObject({ action: "reverse", changeSource: "desktop" });
  });
});
