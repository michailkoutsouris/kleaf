import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/**
 * What the per-stay tourist or city tax is called: the business file's own
 * wording (its country preset's) in the interface language, else the neutral label.
 */
export function useTouristTaxLabel(): string {
  const language = useLanguage();
  const { data } = useRpcQuery<{ touristTax?: { label?: Record<string, string> } | null }>(api.settings.getSettings, {});
  return data?.touristTax?.label?.[language]?.trim() || t("Tourist or city tax");
}
