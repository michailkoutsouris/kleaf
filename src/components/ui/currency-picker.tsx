import * as React from "react";

import { EntityPicker, type EntityPickerProps } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import {
  getAllCurrencies,
  getCurrencyDisplayLabel,
  getCurrencySearchAliases,
  normalizeCurrencyCode,
} from "@/shared/currency";

type CurrencyPickerProps = Omit<EntityPickerProps, "options" | "searchPlaceholder" | "emptyLabel" | "renderValue">;

/** Picks a currency: its value is the ISO code; each row reads code, symbol and name. */
export function CurrencyPicker({ value, placeholder, ...props }: CurrencyPickerProps) {
  const options = React.useMemo(
    () =>
      getAllCurrencies().map((currency) => ({
        value: currency.code,
        label: getCurrencyDisplayLabel(currency.code),
        keywords: getCurrencySearchAliases(currency.code),
      })),
    [],
  );
  return (
    <EntityPicker
      {...props}
      options={options}
      value={normalizeCurrencyCode(value) ?? ""}
      placeholder={placeholder ?? t("Select a currency")}
      searchPlaceholder={t("Search currency")}
      emptyLabel={t("No currency found")}
    />
  );
}
