import { useMemo } from "react";

import { currencyFormat } from "@/lib/formats";
import { normalizeCurrencyCode } from "@/shared/currency";
import { useSettings } from "@/context/BusinessContext";

/**
 * The business currency, from the business file's settings, where setup
 * chose it. It is null only while the settings load; amounts then show
 * without a currency.
 */
export function useOrganizationCurrency() {
  const { data } = useSettings();
  const currencyCode = normalizeCurrencyCode(data?.currency) ?? null;
  // One formatter per currency, so a table's column memo can list it.
  return useMemo(() => currencyFormat(currencyCode), [currencyCode]);
}
