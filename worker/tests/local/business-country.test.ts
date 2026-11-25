// Setup's business country (spec stories 7-9): creating a business file with a
// country preset from data/country-presets.json seeds its editable settings.
// The preset only fills settings; it is never applied again.
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import presetFile from "../../../data/country-presets.json";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService, type LocalService } from "../../src/local/service";
import { PASSPHRASE, tempFolder } from "./helpers";

const PRESETS: Record<string, any> = presetFile.presets;
const WITH_CURRENCY = Object.keys(PRESETS).filter((key) => PRESETS[key].currency);

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

async function createWith(setup: { country: string; currency?: string }) {
  const path = join(await tempFolder(), "Test business.korvin");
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
  });
});
