import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { formatMoney } from "@/lib/formats";
import { getCurrencyInputSuffix, normalizeCurrencyCode } from "@/shared/currency";

/**
 * The business currency, from the business file's settings, where setup
 * chose it. It is null only while the settings load; amounts then show
 * without a currency.
 */
export function useOrganizationCurrency() {
  const { data } = useRpcQuery<{ currency?: string | null }>(api.settings.getSettings, {});
  const currencyCode = normalizeCurrencyCode(data?.currency) ?? null;

  return {
    currencyCode,
    currencySuffix: getCurrencyInputSuffix(currencyCode),
    formatAmount: (amount: number | string | null | undefined) => formatMoney(amount, currencyCode),
  };
}
