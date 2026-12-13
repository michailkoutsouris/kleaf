import { useMemo } from "react";

import { t, useLanguage } from "@/lib/i18n";
import { computeLineTaxes, lineTaxGroupId, pickWording, type TaxSettings, type Wording } from "@/shared/tax-engine";
import { roundMoney } from "@/shared/rounding";
import { useSettings } from "@/context/BusinessContext";

/**
 * The business file's tax codes, tax groups and default group (from
 * settings.getSettings), whether its catalog prices include tax, and `wording`
 * showing a code's or group's label in the interface language.
 */
export function useTaxSettings() {
  const language = useLanguage();
  const { data } = useSettings();
  const settings: TaxSettings = useMemo(
    () => ({
      taxCodes: data?.taxCodes ?? [],
      taxGroups: data?.taxGroups ?? [],
      defaultTaxGroup: data?.defaultTaxGroup ?? null,
    }),
    [data?.taxCodes, data?.taxGroups, data?.defaultTaxGroup],
  );
  const wording = (text: Wording | null | undefined) => pickWording(text, language);
  return {
    settings,
    // As the business country's preset seeded it (false only until the settings load).
    pricesIncludeTax: data?.pricesIncludeTax === true,
    language,
    wording,
    /** A tax group's name in the interface language, or "No tax" for none. */
    groupLabel: (id: string | null) => wording(settings.taxGroups?.find((group) => group.id === id)?.label) || t("No tax"),
    /**
     * A document line's taxes as the local service saves them: its group is
     * the first of `groups` that names one (line, customer, item), else the
     * business default.
     */
    lineTaxes: (
      amount: number,
      pricesIncludeTax: boolean,
      groups: Array<string | null | undefined>,
      currency: string | null = data?.currency ?? null,
    ) =>
      computeLineTaxes(settings, {
        amount: Math.max(0, roundMoney(amount, currency)),
        pricesIncludeTax,
        taxGroupId: lineTaxGroupId(settings, ...groups),
        currency,
      }),
  };
}
