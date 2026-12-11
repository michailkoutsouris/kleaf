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

  return {
    currencyCode,
    currencySuffix: getCurrencyInputSuffix(currencyCode),
    formatAmount: (amount: number | string | null | undefined) => formatMoney(amount, currencyCode),
  };
}
