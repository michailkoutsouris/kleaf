import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Customer } from "@/features/customers/customers-storage";
import type { CustomerSaleRecord } from "@/features/sales/sales-storage";
import { renderInApp } from "@/test/render";
import { saleFixture } from "@/test/sale-fixture";
import { refusal, serveRpc } from "@/test/service";
import PurchaseHistoryDialog from "./PurchaseHistoryDialog";

const SALES_FIXTURES: CustomerSaleRecord[] = [
  saleFixture({
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Acme SA",
    customerOtherName: "Alice Doe",
    date: "2026-03-03",
    amount: 700,
    currency: "USD",
    paymentMethod: "card",
    notes: "Priority delivery",
    items: [],
  }),
];

const customer = { id: "CUS-AAAABBBB", customerType: "business", companyName: "Acme SA" } as Customer;

describe("a customer's purchase history", () => {
  it("lists the sales with their notes, in the currency each was made in", async () => {
    serveRpc({ "customerSales.listCustomerSales": SALES_FIXTURES });
    renderInApp(<PurchaseHistoryDialog customer={customer} onClose={() => {}} />, { business: { currency: "GBP" } });

    expect(await screen.findByText("Priority delivery")).toBeInTheDocument();
    expect(screen.getAllByText(/\$700\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/£700/)).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Date/ })).toBeInTheDocument();
  });

  it("says the read failed instead of claiming there is no history", async () => {
    serveRpc({ "customerSales.listCustomerSales": refusal("INTERNAL_ERROR", "boom", 500) });
    renderInApp(<PurchaseHistoryDialog customer={customer} onClose={() => {}} />);

    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("No purchase history found for this customer")).not.toBeInTheDocument();
  });
});
