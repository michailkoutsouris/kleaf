// Seam 1: non-fiscal documents per business country (spec stories 70-72).
// Where the business file's document-validity setting says tax documents need
// certified software or an online channel (Greece), every business document
// issued is marked non-fiscal and carries the preset's bilingual notice; where
// self-issued invoices are valid, documents are ordinary with no notice; under
// Other, a neutral notice the owner can turn off. A document keeps what it was
// issued with.
import { describe, expect, it } from "vitest";

import { call, documentsFile, mutate } from "./document-fixture";
import { changeSettings, versionOf } from "./helpers";

const GREEK_NOTICE = { nonFiscal: true, text: { el: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ", en: "NOT A TAX DOCUMENT" } };

type DocumentsFile = Awaited<ReturnType<typeof documentsFile>>;

/** One issued document of each of the five kinds, as the local service returns them. */
async function issueEveryKind({ service, business, individual, consulting, sale }: DocumentsFile) {
  const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id });
  const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(individual)).id });
  const creditNote = await mutate(service, "invoices.createCreditNote", { id: invoice.id });
  const deliveryNote = await mutate(service, "invoices.createDeliveryNote", { id: (await sale(business)).id });
  const quote = await mutate(service, "quotes.upsertQuote", {
    customerId: business.publicId,
    items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100, vatRate: 24 }],
  });
  return { invoice, receipt, creditNote, deliveryNote, quote };
}

/** Each document's notice as the business file reads it back. */
async function noticesOf(service: DocumentsFile["service"], documents: Awaited<ReturnType<typeof issueEveryKind>>) {
  const { quote, ...invoices } = documents;
  const read = async (doc: { id: string }) => (await call(service, "invoices.getInvoice", { id: doc.id })).notice;
  return {
    ...Object.fromEntries(await Promise.all(Object.entries(invoices).map(async ([kind, doc]) => [kind, await read(doc)]))),
    quote: (await call(service, "quotes.getQuote", { id: quote.id })).notice,
  };
}

const each = (notice: unknown) => ({ invoice: notice, receipt: notice, creditNote: notice, deliveryNote: notice, quote: notice });

describe("with the Greek preset", () => {
  it("issues an invoice, receipt, credit note, delivery note and quote/pro-forma each marked non-fiscal with the preset's notice", async () => {
    const file = await documentsFile();

    const documents = await issueEveryKind(file);

    expect(documents.invoice.notice).toEqual(GREEK_NOTICE);
    expect(documents.quote.notice).toEqual(GREEK_NOTICE);
    expect(await noticesOf(file.service, documents)).toEqual(each(GREEK_NOTICE));
  });
});

describe("with a preset where self-issued invoices are valid", () => {
  it("issues ordinary documents with no notice", async () => {
    const file = await documentsFile({ setup: { country: "DE" } });

    expect(await noticesOf(file.service, await issueEveryKind(file))).toEqual(each(null));
  });
});

const NEUTRAL_NOTICE = { nonFiscal: false, text: { en: "This document has not been registered with or checked by any tax authority." } };

/** Turns Other's neutral notice on or off, as Settings does. */
async function switchNotice(service: DocumentsFile["service"], on: boolean) {
  const { documentValidity } = await call(service, "settings.getSettings");
  await changeSettings(service, "settings.updateCountrySettings", { documentValidity: { ...documentValidity, notice: { ...documentValidity.notice, on } } });
}

describe("under Other", () => {
  it("issues documents with the neutral notice until the owner turns it off; those already issued keep it", async () => {
    const file = await documentsFile({ setup: { country: "OTHER", currency: "USD" } });
    const before = await issueEveryKind(file);
    expect(before.invoice.notice).toEqual(NEUTRAL_NOTICE);

    await switchNotice(file.service, false);
    const after = await issueEveryKind(file);

    expect(await noticesOf(file.service, after)).toEqual(each(null));
    expect(await noticesOf(file.service, before)).toEqual(each(NEUTRAL_NOTICE));
    // Turned back on, it is on new documents again.
    await switchNotice(file.service, true);
    expect((await issueEveryKind(file)).receipt.notice).toEqual(NEUTRAL_NOTICE);
  });

  it("issues a draft without the notice once it is off, though the draft was saved while it was on", async () => {
    const { service, business, sale } = await documentsFile({ setup: { country: "OTHER", currency: "USD" } });
    const draft = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id, draft: true });
    expect(draft.notice).toEqual(NEUTRAL_NOTICE);

    await switchNotice(service, false);

    expect((await mutate(service, "invoices.issueInvoice", { id: draft.id, expectedVersion: await versionOf(service, "invoices.getInvoice", draft.id) })).notice).toBeNull();
  });
});

describe("the business file's document-validity setting alone", () => {
  it("decides, whatever the business country: an edited Greek file issues ordinary documents and an edited German one non-fiscal", async () => {
    const greek = await documentsFile();
    const german = await documentsFile({ setup: { country: "DE" } });
    const { documentValidity: greekValidity } = await call(greek.service, "settings.getSettings");
    const { documentValidity: germanValidity } = await call(german.service, "settings.getSettings");

    await changeSettings(greek.service, "settings.updateCountrySettings", { documentValidity: germanValidity });
    await changeSettings(german.service, "settings.updateCountrySettings", { documentValidity: greekValidity });

    expect(await noticesOf(greek.service, await issueEveryKind(greek))).toEqual(each(null));
    expect(await noticesOf(german.service, await issueEveryKind(german))).toEqual(each(GREEK_NOTICE));
  });

  it("prints no notice where self-issued documents are valid, even with notice wording left in the setting", async () => {
    const { service, business, sale } = await documentsFile({ setup: { country: "DE" } });
    const notice = { text: NEUTRAL_NOTICE.text, canTurnOff: true, on: true };
    await changeSettings(service, "settings.updateCountrySettings", { documentValidity: { requiresCertifiedChannel: false, notice } });

    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).notice).toBeNull();
  });

  it("refuses a setting that needs a certified channel or has no known rule but has no notice wording", async () => {
    const { service } = await documentsFile();

    for (const requiresCertifiedChannel of [true, null]) {
      await expect(
        changeSettings(service, "settings.updateCountrySettings", { documentValidity: { requiresCertifiedChannel, notice: null } }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });

  it("keeps a non-fiscal notice on even when the setting says it is off", async () => {
    const { service, business, sale } = await documentsFile();
    await switchNotice(service, false);

    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).notice).toEqual(GREEK_NOTICE);
  });
});
