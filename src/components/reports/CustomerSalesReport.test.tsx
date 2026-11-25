import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CustomerSalesReport from "@/components/reports/CustomerSalesReport";
import { setLanguage } from "@/lib/i18n";
import type { Customer, CustomerSaleRecord } from "@/lib/storage";

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

const CUSTOMERS_FIXTURES: Customer[] = [
  {
    id: "CUS-AAAABBBB",
    store_id: 1,
    customer_type: "business",
    full_name: "Alice Doe",
    company_name: "Acme SA",
    tax_id: null,
    tax_office: null,
    email: null,
    phone: null,
    address: null,
    city: null,
    postal_code: null,
    country: "GRC",
    customer_since: "2025-01-01",
    last_purchase_date: null,
    total_purchases: 0,
    total_visits: 0,
    average_purchase_value: 0,
    customer_segment: "regular",
    preferred_contact_method: "email",
    marketing_consent: false,
    notes: null,
    is_active: true,
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-01T00:00:00.000Z",
    created_by: 1,
  },
];

const SALES_FIXTURES: CustomerSaleRecord[] = [
  {
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-03-03",
    amount: 120,
    paymentMethod: "cash",
    notes: "Morning sale",
    items: [
      {
        id: "SLI-AAAABBBB",
        catalogItemId: "ITM-AAAABBBB",
        quantity: 2,
        unitPrice: 50,
        discountAmount: 0,
        vatRate: 20,
        lineTotal: 120,
        name: "Premium oil filter",
        unitLabel: "pcs",
      },
    ],
  },
];

describe("CustomerSalesReport", () => {
  beforeEach(() => {
    setLanguage("en");
  });

  it("shows sale notes as persistent secondary text in the customer row entry", () => {
    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
      />,
    );

    expect(screen.getByText("Morning sale")).toBeInTheDocument();
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
  });

  it("exposes the send for invoicing row action when provided", async () => {
    const user = userEvent.setup();
    const onSendForInvoicing = vi.fn();

    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
        onSendForInvoicing={onSendForInvoicing}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Send for invoicing" }),
    );

    expect(onSendForInvoicing).toHaveBeenCalledWith(SALES_FIXTURES[0]);
  });

  it("expands a sale into its product line table from the leading control", async () => {
    const user = userEvent.setup();

    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
      />,
    );

    const expandButton = screen.getByRole("button", { name: "Show details" });
    expect(expandButton).toHaveAttribute("aria-expanded", "false");
    expect(expandButton.closest("td")).not.toHaveAttribute("data-dt-pinned");

    await user.click(expandButton);

    expect(
      screen.getByRole("button", { name: "Hide details" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText("Sale items", { selector: "p" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Product" })).toHaveClass(
      "korvin-dt-head",
      "normal-case",
    );
    expect(screen.getByText("Premium oil filter")).toBeInTheDocument();
    expect(screen.getByText("ITM-AAAABBBB")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide details" }));

    expect(screen.queryByText("Premium oil filter")).not.toBeInTheDocument();
  });
});
