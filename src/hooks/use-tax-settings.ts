import { useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { pickWording, type TaxSettings, type Wording } from "@/shared/tax-engine";

/**
 * The business file's tax codes, tax groups and default group (from
 * settings.getSettings), whether its catalog prices include tax, and `wording`
 * showing a code's or group's label in the interface language.
 */
export function useTaxSettings() {
  const language = useLanguage();
  const { data } = useRpcQuery<TaxSettings & { pricesIncludeTax?: boolean | null }>(api.settings.getSettings, {});
  const settings: TaxSettings = {
    taxCodes: data?.taxCodes ?? [],
    taxGroups: data?.taxGroups ?? [],
    defaultTaxGroup: data?.defaultTaxGroup ?? null,
  };
  return {
    settings,
    // A business file from before setup asked keeps them tax-included, as the local service does.
    pricesIncludeTax: data?.pricesIncludeTax !== false,
    loaded: data !== undefined,
    language,
    wording: (text: Wording | null | undefined) => pickWording(text, language),
  };
}
