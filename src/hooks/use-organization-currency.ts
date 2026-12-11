import { useCallback } from "react";

import { formatMoney } from "@/lib/formats";
import { getCurrencyInputSuffix, normalizeCurrencyCode } from "@/shared/currency";
import { useSettings } from "@/context/BusinessContext";

/**
 * The business currency, from the business file's settings, where setup
 * chose it. It is null only while the settings load; amounts then show
 * without a currency.
 */
export function useOrganizationCurrency() {
  const { data } = useSettings();
  const currencyCode = normalizeCurrencyCode(data?.currency) ?? null;

  // One function per currency, so a table's column memo can list it.
  const formatAmount = useCallback(
    (amount: number | string | null | undefined) => formatMoney(amount, currencyCode),
    [currencyCode],
  );
  return { currencyCode, currencySuffix: getCurrencyInputSuffix(currencyCode), formatAmount };
}
