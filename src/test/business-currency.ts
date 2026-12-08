// useOrganizationCurrency for a business file whose business currency is pounds
// sterling, for component tests that render without a query client:
//   vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));
import { formatMoney } from "@/lib/formats";
import { getCurrencyInputSuffix } from "@/shared/currency";

export const useOrganizationCurrency = () => ({
  currencyCode: "GBP",
  currencySuffix: getCurrencyInputSuffix("GBP"),
  formatAmount: (amount: number | string | null | undefined) => formatMoney(amount, "GBP"),
});
