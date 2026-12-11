import { t, useLanguage } from "@/lib/i18n";
import { useSettings } from "@/context/BusinessContext";

/**
 * What the per-stay tourist or city tax is called: the business file's own
 * wording (its country preset's) in the interface language, else the neutral label.
 */
export function useTouristTaxLabel(): string {
  const language = useLanguage();
  const { data } = useSettings();
  return data?.touristTax?.label?.[language]?.trim() || t("Tourist or city tax");
}
