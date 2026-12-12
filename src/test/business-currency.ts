// useOrganizationCurrency for a business file whose business currency is pounds
// sterling, for component tests that render without a query client:
//   vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));
import { currencyFormat } from "@/lib/formats";

const pounds = currencyFormat("GBP");

export const useOrganizationCurrency = () => pounds;
