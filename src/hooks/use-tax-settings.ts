import { useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { pickWording, type TaxSettings, type Wording } from "@/shared/tax-engine";

/**
 * The business file's tax codes, tax groups and default group (from
 * settings.getSettings), with `wording` showing a code's or group's label in
 * the interface language.
 */
export function useTaxSettings() {
  const language = useLanguage();
  const { data } = useRpcQuery<TaxSettings>(api.settings.getSettings, {});
  const settings: TaxSettings = {
    taxCodes: data?.taxCodes ?? [],
    taxGroups: data?.taxGroups ?? [],
    defaultTaxGroup: data?.defaultTaxGroup ?? null,
  };
  return {
    settings,
    loaded: data !== undefined,
    language,
    wording: (text: Wording | null | undefined) => pickWording(text, language),
  };
}
