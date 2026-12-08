import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { formatMoney } from "@/lib/formats";
import { getCurrencyInputSuffix, normalizeCurrencyCode } from "@/shared/currency";

/**
 * The business currency, from the business file's settings. It is null until
 * setup or the owner chooses one; amounts then show without a currency.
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
