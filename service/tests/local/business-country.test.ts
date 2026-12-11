// Setup's business country (spec stories 7-9): creating a business file with a
// country preset from data/country-presets.json seeds its editable settings.
// The preset only fills settings; it is never applied again.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import presetFile from "../../../data/country-presets.json";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService, type LocalService } from "../../src/local/service";
import { PASSPHRASE, tempFolder, changeSettings } from "./helpers";

const PRESETS: Record<string, any> = presetFile.presets;
const WITH_CURRENCY = Object.keys(PRESETS).filter((key) => PRESETS[key].currency);

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

async function createWith(setup: { country: string; currency?: string }) {
  const path = join(await tempFolder(), "Test business.kleaf");
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await service.create(path, PASSPHRASE, setup);
  onTestFinished(() => service.lock());
  return { service, path };
}

/** What a business file created from `preset` holds: the preset's own values, copied. */
const seededFrom = (preset: any) => ({
  currency: preset.currency,
  pricesIncludeTax: preset.pricesIncludeTax,
  taxCodes: preset.taxCodes,
  taxGroups: preset.taxGroups,
  defaultTaxGroup: preset.defaultTaxGroup,
  taxId: preset.taxId && {
    label: preset.taxId.label,
    prefix: preset.taxId.prefix,
    format: preset.taxId.format,
    checksum: preset.taxId.checksum,
  },
  documentValidity: {
    requiresCertifiedChannel: preset.documentValidity.requiresCertifiedChannel,
    notice: preset.documentValidity.notice && { ...preset.documentValidity.notice, on: true },
  },
  documentTitles: preset.documentTitles,
  touristTax: preset.modules.touristTax,
  businessRegistry: preset.businessRegistry ?? null,
});

describe("creating a business file with a business country", () => {
  it("offers 28 country presets plus Other", () => {
    expect(WITH_CURRENCY).toHaveLength(28);
    expect(Object.keys(PRESETS)).toHaveLength(29);
  });

  it.each(WITH_CURRENCY)("%s records the country and seeds exactly its preset", async (country) => {
    const { service } = await createWith({ country });

    expect(await call(service, "settings.getSettings")).toMatchObject({ country, ...seededFrom(PRESETS[country]) });
  });

  it("seeds Greece's euro, tax-included prices, 24% VAT, AFM and the non-fiscal notice that stays on", async () => {
    const settings = await call((await createWith({ country: "GR" })).service, "settings.getSettings");

    expect(settings).toMatchObject({ country: "GR", currency: "EUR", pricesIncludeTax: true, defaultTaxGroup: "vat-24" });
    expect(settings.taxCodes[0]).toMatchObject({ id: "vat-24", rate: 24, kind: "standard" });
    expect(settings.taxId).toMatchObject({ label: { el: "ΑΦΜ" }, prefix: "EL", format: "^\\d{9}$" });
    expect(settings.documentValidity).toMatchObject({ requiresCertifiedChannel: true, notice: { canTurnOff: false, on: true } });
    expect(settings.documentTitles.el.invoice).toBe("Σημείωμα χρέωσης");
    // The per-stay tourist tax is the climate resilience fee, in Greek and English.
    expect(settings.touristTax).toEqual({
      label: { el: "Τέλος ανθεκτικότητας στην κλιματική κρίση", en: "Climate resilience fee" },
    });
  });

  it("Other stores the currency the owner picked and the neutral defaults, with the neutral notice on", async () => {
    const { service } = await createWith({ country: "OTHER", currency: "chf" });

    expect(await call(service, "settings.getSettings")).toMatchObject({
      country: "OTHER",
      ...seededFrom(PRESETS.OTHER),
      currency: "CHF",
      taxCodes: [],
      taxId: null,
      documentValidity: {
        requiresCertifiedChannel: null,
        notice: { text: { en: "This document has not been registered with or checked by any tax authority." }, canTurnOff: true, on: true },
      },
    });
  });

  it.each([
    [{ country: "OTHER" }, "BUSINESS_CURRENCY_REQUIRED"],
    [{ country: "OTHER", currency: "XYZ" }, "BUSINESS_CURRENCY_REQUIRED"],
    [{ country: "US" }, "UNKNOWN_BUSINESS_COUNTRY"],
    [{ country: "toString" }, "UNKNOWN_BUSINESS_COUNTRY"],
  ])("refuses %o before writing anything", async (setup, code) => {
    const path = join(await tempFolder(), "Refused.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR });

    await expect(service.create(path, PASSPHRASE, setup)).rejects.toMatchObject({ status: 400, code });
    expect(existsSync(path)).toBe(false);
  });
});

const titles = (invoice: string) => ({ invoice, receipt: "Receipt", creditNote: "Credit note", deliveryNote: "Delivery note", quote: "Estimate" });

describe("a business file's seeded settings", () => {
  it("can each be changed, keep the new value across lock and unlock, and the preset is never applied again", async () => {
    const { service, path } = await createWith({ country: "GR" });
    const changed = {
      pricesIncludeTax: false,
      taxCodes: [
        { id: "gst", label: { en: "GST 5%" }, rate: 5, kind: "standard", note: { en: "" }, applyOnTop: false },
        { id: "pst", label: { en: "PST 7%" }, rate: 7, kind: "standard", note: { en: "" }, applyOnTop: true },
      ],
      taxGroups: [{ id: "gst-pst", label: { en: "GST + PST" }, codes: ["gst", "pst"] }],
      defaultTaxGroup: "gst-pst",
      taxId: { label: { en: "Business number" }, prefix: "", format: "^\\d{9}$", checksum: null },
      documentValidity: { requiresCertifiedChannel: false, notice: null },
      documentTitles: { en: titles("Tax invoice") },
      touristTax: { label: { en: "Municipal accommodation tax" } },
      businessRegistry: { number: { label: { en: "Company number" } }, office: { label: { en: "Registrar" } } },
    };

    await changeSettings(service, "settings.updateCountrySettings", changed);
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "CAD" });
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "America/Vancouver" });
    // The business country is chosen at setup: naming another one applies nothing.
    await changeSettings(service, "settings.updateCountrySettings", { country: "DE" });
    await service.lock();
    const restarted = createLocalService({ argon2: ARGON2_FLOOR });
    await restarted.open(path);
    await restarted.unlock({ passphrase: PASSPHRASE });
    onTestFinished(() => restarted.lock());

    expect(await call(restarted, "settings.getSettings")).toMatchObject({
      country: "GR",
      currency: "CAD",
      timeZone: "America/Vancouver",
      ...changed,
    });
  });

  it("change one at a time: Other's neutral notice switches off and nothing else moves", async () => {
    const { service } = await createWith({ country: "OTHER", currency: "USD" });
    const before = await call(service, "settings.getSettings");
    const notice = { ...before.documentValidity.notice, on: false };

    await changeSettings(service, "settings.updateCountrySettings", { documentValidity: { requiresCertifiedChannel: null, notice } });

    expect(await call(service, "settings.getSettings")).toEqual({
      ...before,
      documentValidity: { requiresCertifiedChannel: null, notice },
      version: before.version + 1,
    });
  });

  it.each([
    [{ taxGroups: [{ id: "both", label: { en: "Both" }, codes: ["vat-24", "missing"] }] }, "Tax group both names a tax code that does not exist: missing"],
    [{ defaultTaxGroup: "missing" }, "The default tax group does not exist: missing"],
    [{ taxCodes: [] }, "Tax group vat-24 names a tax code that does not exist: vat-24"],
  ])("refuses %o, which leaves a tax group without its codes", async (change, message) => {
    const { service } = await createWith({ country: "GR" });

    await expect(changeSettings(service, "settings.updateCountrySettings", change)).rejects.toMatchObject({ status: 400, message });
    expect((await call(service, "settings.getSettings")).version).toBe(1);
  });

  it.each([
    { taxCodes: [{ id: "x", label: { en: "X" }, rate: 101, kind: "standard", note: {}, applyOnTop: false }] },
    { taxCodes: [{ id: "x", label: { en: "X" }, rate: 5, kind: "luxury", note: {}, applyOnTop: false }] },
    { taxId: { label: { en: "ID" }, prefix: "", format: "(", checksum: null } },
    { documentTitles: { en: { invoice: "Invoice" } } },
    { pricesIncludeTax: "yes" },
  ])("refuses malformed values: %o", async (change) => {
    const { service } = await createWith({ country: "GR" });

    await expect(changeSettings(service, "settings.updateCountrySettings", change)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("a phone typed without its country code", () => {
  it("is read in the business country, unless the record names its own", async () => {
    const { service } = await createWith({ country: "DE" });

    const lead = await mutate(service, "crm.upsertLead", { title: "Werkstatt", contactName: "Jana", phone: "030 12345678" });
    expect(lead.phone).toBe("+493012345678");

    const customer = await mutate(service, "customers.upsertCustomer", {
      fullName: "Anna Konstantinou",
      country: "GR",
      phone: "6971234567",
    });
    expect(customer.phone).toBe("+306971234567");
  });

  it("is kept as typed in a business with no country (Other)", async () => {
    const { service } = await createWith({ country: "OTHER", currency: "EUR" });

    const lead = await mutate(service, "crm.upsertLead", { title: "Shop", contactName: "Sam", phone: "030 12345678" });
    expect(lead.phone).toBe("030 12345678");
  });
});
