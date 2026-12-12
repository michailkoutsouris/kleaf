import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { CustomerSaleRecord } from "@/features/sales/sales-storage";
import { renderInApp } from "@/test/render";
import { saleFixture } from "@/test/sale-fixture";
import { serveRpc } from "@/test/service";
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

describe("PurchaseHistory", () => {
  it("shows sale notes as always-visible secondary text in the purchase row", async () => {
    serveRpc({ "customerSales.listCustomerSales": SALES_FIXTURES });
    renderInApp(<PurchaseHistory customerId="CUS-AAAABBBB" />);

    expect(await screen.findByText("Priority delivery")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
  });
});
