// Tax codes, tax groups and whether catalog prices include tax: business-file
// settings the country preset seeded. Read them with useTaxSettings()
// (src/hooks/use-tax-settings.ts); a save adds or replaces one code or group by
// its id, and saved sales keep their snapshot.

import { saveSettingsChange } from "@/lib/settings-storage";
import type { TaxCode, TaxGroup } from "@/shared/tax-engine";
import { api } from "@/lib/rpc-api";

export const saveTaxCode = async (code: TaxCode) => {
  await saveSettingsChange(api.settings.saveTaxCode, code);
};

export const saveTaxGroup = async (group: TaxGroup, { isDefault = false } = {}) => {
  await saveSettingsChange(api.settings.saveTaxGroup, { ...group, isDefault });
};

/** The business default for base catalog prices; it decides the prices the oracle resolves from the catalog. */
export const savePricesIncludeTax = async (pricesIncludeTax: boolean) => {
  await saveSettingsChange(api.settings.updateCountrySettings, { pricesIncludeTax });
};
