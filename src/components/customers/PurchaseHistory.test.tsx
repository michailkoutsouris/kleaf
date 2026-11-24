import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import type { CustomerSaleRecord } from "@/lib/storage";

const getCustomerSalesMock = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
  }),
}));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>(
    "@/lib/storage",
  );

  return {
    ...actual,
    getCustomerSales: (...args: unknown[]) => getCustomerSalesMock(...args),
  };
});

import PurchaseHistory from "@/components/customers/PurchaseHistory";

const SALES_FIXTURES: CustomerSaleRecord[] = [
  {
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-03-03",
    amount: 700,
    paymentMethod: "card",
    notes: "Priority delivery",
    items: [],
  },
];

describe("PurchaseHistory", () => {
  beforeEach(() => {
    setLanguage("en");
    getCustomerSalesMock.mockReset();
    getCustomerSalesMock.mockResolvedValue(SALES_FIXTURES);
  });

  it("shows sale notes as always-visible secondary text in the purchase row", async () => {
    render(<PurchaseHistory customerId="CUS-AAAABBBB" />);

    expect(await screen.findByText("Priority delivery")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
  });
});
