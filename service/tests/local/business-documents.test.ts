// Seam 1: business documents as the owner issues them (spec stories 13, 14,
// 69, 75 and 80). A draft saves while the business profile is incomplete and
// is issued once it is filled in; issuing numbers the document and copies the
// issuer details onto it; a customer sale's document is an invoice or a
// receipt by the customer's type unless the owner picks the other; titles come
// from the business file's country preset in the document's language.
import { describe, expect, it } from "vitest";

import { call, documentsFile, mutate, PROFILE } from "./document-fixture";
import { inspect, changeSettings, versionOf } from "./helpers";

describe("a draft", () => {
  it("saves while the business profile is empty, and issuing it is refused naming the missing details", async () => {
    const { service, path, business, sale } = await documentsFile({ profile: false });
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, draft: true });
    expect(draft).toMatchObject({ documentKind: "invoice", series: null, documentNumber: null, issuerSnapshot: {} });

    const refusal = {
      code: "BUSINESS_PROFILE_INCOMPLETE",
      message: "Fill in the business profile before issuing: Company Name, Tax ID, Street, City, Postal code",
      details: { missing: ["companyName", "taxId", "street", "city", "postalCode"] },
    };
    await expect(mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: await versionOf(service, "invoices.getInvoice", draft.id) })).rejects.toMatchObject(refusal);
    // Issuing a document straight away is refused the same way, writing nothing.
    await expect(mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).rejects.toMatchObject(refusal);
    expect(await call(service, "invoices.listInvoices")).toEqual([draft]);
    expect((await inspect(path)).all("SELECT * FROM invoice_sequences")).toEqual([]);
  });

  it("names only the details still missing", async () => {
    const { service, business, sale } = await documentsFile({ profile: false });
    await mutate(service, "businessProfile.saveBusinessProfile", { ...PROFILE, taxId: "", postalCode: " " });

    await expect(mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).rejects.toMatchObject({
      message: "Fill in the business profile before issuing: Tax ID, Postal code",
      details: { missing: ["taxId", "postalCode"] },
    });
  });

  it("issues once the business profile is filled in, numbered then and carrying the issuer details", async () => {
    const { service, path, business, sale } = await documentsFile({ profile: false });
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, draft: true });
    await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);

    const issued = await mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: await versionOf(service, "invoices.getInvoice", draft.id) });
    expect(issued).toMatchObject({
      id: draft.id,
      series: "invoice",
      documentNumber: "INV-00001",
      issuerSnapshot: expect.objectContaining({ name: "Κήπος ΑΕ", taxId: "094014201", address: "Ερμού 1", city: "Αθήνα", postalCode: "10563" }),
    });
    // Issuing it again changes nothing and takes no other number.
    expect(await mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: await versionOf(service, "invoices.getInvoice", draft.id) })).toEqual(issued);
    expect((await inspect(path)).all("SELECT series, last_number FROM invoice_sequences")).toEqual([{ series: "invoice", last_number: 1 }]);
  });

  it("of any kind issues the same way, and a credit note waits until its document is issued", async () => {
    const { service, business, sale } = await documentsFile();
    const delivery = await mutate(service, "invoices.createDeliveryNote", { id: (await sale(business)).id, draft: true });
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, draft: true });

    await expect(mutate(service, "invoices.createCreditNote", { id: invoice.id })).rejects.toMatchObject({
      message: "Issue the document before crediting it",
    });
    await mutate(service, "invoices.issueInvoice", { id: invoice.id, expectedVersion: await versionOf(service, "invoices.getInvoice", invoice.id) });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id, draft: true });
    expect(credit.documentNumber).toBeNull();
    expect((await mutate(service, "invoices.issueInvoice", { id: credit.id, expectedVersion: await versionOf(service, "invoices.getInvoice", credit.id) })).documentNumber).toBe("CRN-00001");
    expect((await mutate(service, "invoices.issueInvoice", { id: delivery.id, expectedVersion: await versionOf(service, "invoices.getInvoice", delivery.id) })).documentNumber).toBe("DLN-00001");
  });
});

describe("an issued document", () => {
  it("keeps the issuer details it was issued with after the business profile's address changes", async () => {
    const { service, business, sale } = await documentsFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id });

    await mutate(service, "businessProfile.saveBusinessProfile", { ...PROFILE, street: "Σταδίου", streetNumber: "20", postalCode: "10564", expectedVersion: 1 });

    expect((await call(service, "invoices.getInvoice", { id: invoice.id })).issuerSnapshot).toEqual(invoice.issuerSnapshot);
    expect(invoice.issuerSnapshot).toMatchObject({ address: "Ερμού 1", postalCode: "10563" });
    // A document issued after the change carries the new address.
    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).issuerSnapshot).toMatchObject({
      address: "Σταδίου 20",
      postalCode: "10564",
    });
  });
});

describe("a customer sale's document", () => {
  it("is an invoice for a business customer and a receipt for anyone else, unless the owner picks the other", async () => {
    const { service, business, individual, sale } = await documentsFile();
    const issue = async (customer: { publicId: string }, kind?: string) => {
      const doc = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(customer)).id, ...(kind ? { kind } : {}) });
      return [doc.documentKind, doc.documentNumber];
    };

    expect(await issue(business)).toEqual(["invoice", "INV-00001"]);
    expect(await issue(individual)).toEqual(["receipt", "RCT-00001"]);
    expect(await issue(business, "receipt")).toEqual(["receipt", "RCT-00002"]);
    expect(await issue(individual, "invoice")).toEqual(["invoice", "INV-00002"]);
  });
});

describe("document titles", () => {
  it("come from the country preset in the document's language", async () => {
    const { service, business, individual, sale } = await documentsFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, language: "el" });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(individual)).id, language: "en" });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    const delivery = await mutate(service, "invoices.createDeliveryNote", { id: (await sale(business)).id, language: "en" });

    expect([invoice, receipt, credit, delivery].map((d) => d.labels.title)).toEqual([
      "Σημείωμα χρέωσης",
      "Sales record",
      "Σημείωμα πίστωσης",
      "Packing list",
    ]);
    expect((await mutate(service, "invoices.updateInvoiceLanguage", { id: invoice.id, expectedVersion: await versionOf(service, "invoices.getInvoice", invoice.id), language: "en" })).labels).toMatchObject({
      title: "Statement of charges",
      issueDate: "Issue date",
    });
  });

  it("follow the business file's titles once the owner edits them", async () => {
    const { service, business, sale } = await documentsFile();
    const { documentTitles } = await call(service, "settings.getSettings");
    await changeSettings(service, "settings.updateCountrySettings", {
      documentTitles: { ...documentTitles, el: { ...documentTitles.el, invoice: "Τιμολόγιο παροχής" } },
    });

    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).labels.title).toBe("Τιμολόγιο παροχής");
  });
});

describe("the business registry number's label", () => {
  it("is the business file's registry wording in the document's language, and absent where it names no registry", async () => {
    const { service, business, sale } = await documentsFile();
    const issue = async (language: string) =>
      (await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, language })).labels.registryNumber;

    expect(await issue("el")).toBe("Αριθμός ΓΕΜΗ");
    // A Greek GEMI number on a German document is still called a GEMI number.
    expect(await issue("de")).toBe("GEMI-Nummer");
    await changeSettings(service, "settings.updateCountrySettings", { businessRegistry: null });
    expect(await issue("de")).toBeUndefined();
  });
});

describe("History", () => {
  it("undoes issuing a draft by cancelling it, keeping its number in the series", async () => {
    const { service, business, sale } = await documentsFile();
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, draft: true });
    await mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: await versionOf(service, "invoices.getInvoice", draft.id) });
    const [issue] = ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "invoice");
    expect(issue).toMatchObject({ action: "update", entityLabel: "INV-00001", changeSource: "desktop" });

    expect(await mutate(service, "activity.reverse", { id: issue.id })).toMatchObject({ reversed: true });
    expect(await call(service, "invoices.getInvoice", { id: draft.id })).toMatchObject({ documentNumber: "INV-00001", cancelledAt: expect.any(Number) });
  });
});
