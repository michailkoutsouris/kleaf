import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import type { CustomerSaleRecord } from "@/features/sales/sales-storage";

const useRpcQueryMock = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

import { PurchaseHistory } from "./PurchaseHistory";
import { saleFixture } from "@/test/sale-fixture";

const SALES_FIXTURES: CustomerSaleRecord[] = [
  saleFixture({
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-03-03",
    amount: 700,
    paymentMethod: "card",
    notes: "Priority delivery",
    items: [],
  }),
];

describe("PurchaseHistory", () => {
  beforeEach(() => {
    setLanguage("en");
    useRpcQueryMock.mockReset();
    useRpcQueryMock.mockReturnValue({ data: SALES_FIXTURES, isPending: false });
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
