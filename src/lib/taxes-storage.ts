// Tax codes, tax groups and whether catalog prices include tax: business-file
// settings the country preset seeded. Read them with useTaxSettings()
// (src/hooks/use-tax-settings.ts); a save adds or replaces one code or group by
// its id, and saved sales keep their snapshot.
import { rpcApi } from "@/lib/rpc-client";
import { saveSettingsChange } from "@/lib/settings-storage";
import type { TaxCode, TaxGroup } from "@/shared/tax-engine";

export const saveTaxCode = async (code: TaxCode) => {
  await saveSettingsChange(rpcApi.settings.saveTaxCode, code);
};

export const saveTaxGroup = async (group: TaxGroup, { isDefault = false } = {}) => {
  await saveSettingsChange(rpcApi.settings.saveTaxGroup, { ...group, isDefault });
};

/** The business default for base catalog prices; it decides the prices the oracle resolves from the catalog. */
export const savePricesIncludeTax = async (pricesIncludeTax: boolean) => {
  await saveSettingsChange(rpcApi.settings.updateCountrySettings, { pricesIncludeTax }, [rpcApi.priceLists.getResolvedPrices]);
};
