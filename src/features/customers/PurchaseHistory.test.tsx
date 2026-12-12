import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CustomerSaleRecord } from "@/features/sales/sales-storage";
import { queryClient } from "@/lib/query-client";
import { saleFixture } from "@/test/sale-fixture";
import { PurchaseHistory } from "./PurchaseHistory";

const SALES_FIXTURES: CustomerSaleRecord[] = [
  saleFixture({
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Acme SA",
    customerOtherName: "Alice Doe",
    date: "2026-03-03",
    amount: 700,
    paymentMethod: "card",
    notes: "Priority delivery",
    items: [],
  }),
];

afterEach(() => queryClient.clear());

describe("PurchaseHistory", () => {
  it("shows sale notes as always-visible secondary text in the purchase row", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.endsWith("customerSales.listCustomerSales") ? SALES_FIXTURES : [])));
    render(
      <QueryClientProvider client={queryClient}>
        <PurchaseHistory customerId="CUS-AAAABBBB" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Priority delivery")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
  });
});
