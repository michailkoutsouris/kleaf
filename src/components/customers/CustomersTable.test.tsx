import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import CustomersTable from "@/components/customers/CustomersTable";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Customer } from "@/lib/storage";

vi.mock("@/components/DeleteConfirmDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/customers/PurchaseHistory", () => ({
  default: () => null,
}));

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

const customers: Customer[] = [
  {
    id: "CUS-AAAABBBB",
    store_id: 1,
    customer_type: "individual",
    full_name: "Petros Example",
    company_name: null,
    tax_id: null,
    tax_office: null,
    email: "petros@example.com",
    phone: "+306974000001",
    address: "Example Street 13",
    city: "Vathy",
    postal_code: "83100",
    country: "GRC",
    customer_since: "2025-01-12T00:00:00.000Z",
    last_purchase_date: "2026-03-11T00:00:00.000Z",
    total_purchases: 728.5,
    total_visits: 2,
    average_purchase_value: 364.25,
    customer_segment: "new",
    preferred_contact_method: "email",
    marketing_consent: true,
    notes: null,
    is_active: true,
    created_at: "2025-01-12T00:00:00.000Z",
    updated_at: "2026-03-11T00:00:00.000Z",
    created_by: 1,
  },
  {
    id: "CUS-AAAABBBC",
    store_id: 1,
    customer_type: "business",
    full_name: "Manager One",
    company_name: "Example Travel Office",
    tax_id: null,
    tax_office: null,
    email: "office@example.com",
    phone: "+306974000002",
    address: "Example Harbour 5",
    city: "Agios Kirykos",
    postal_code: "83300",
    country: "GRC",
    customer_since: "2024-06-10T00:00:00.000Z",
    last_purchase_date: "2026-02-20T00:00:00.000Z",
    total_purchases: 1312,
    total_visits: 4,
    average_purchase_value: 328,
    customer_segment: "regular",
    preferred_contact_method: "phone",
    marketing_consent: true,
    notes: null,
    is_active: true,
    created_at: "2024-06-10T00:00:00.000Z",
    updated_at: "2026-02-20T00:00:00.000Z",
    created_by: 1,
  },
];

const renderCustomersTable = () =>
  render(
    <TooltipProvider delayDuration={0}>
      <MemoryRouter>
        <CustomersTable
          customers={customers}
          onEdit={vi.fn()}
        />
      </MemoryRouter>
    </TooltipProvider>,
  );

describe("CustomersTable", () => {
  it("opens as a table and filters customer type from its toolbar, with the type column hidden", async () => {
    const user = userEvent.setup();

    renderCustomersTable();

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Type" })).not.toBeInTheDocument();

    const toolbar = screen.getByRole("toolbar");
    await user.click(within(toolbar).getByRole("button", { name: "Type" }));
    const typeFilter = await screen.findByRole("dialog");

    await user.click(within(typeFilter).getByText("Individual"));
    expect(screen.getByText("Petros Example")).toBeInTheDocument();
    expect(screen.queryByText("Manager One")).not.toBeInTheDocument();

    await user.click(within(typeFilter).getByText("Individual"));
    await user.click(within(typeFilter).getByText("Business"));
    expect(screen.queryByText("Petros Example")).not.toBeInTheDocument();
    expect(screen.getByText("Manager One")).toBeInTheDocument();

    await user.click(within(typeFilter).getByText("Business"));
    expect(screen.getByText("Petros Example")).toBeInTheDocument();
    expect(screen.getByText("Manager One")).toBeInTheDocument();
  });

  it("leads a business with its company and a private customer with their name", () => {
    renderCustomersTable();
    const business = screen.getByText("Example Travel Office").closest("tr")!;
    // The company is the row's name; the person behind it follows.
    expect(within(business).getAllByText(/Example Travel Office|Manager One/).map((node) => node.textContent)).toEqual([
      "Example Travel Office",
      "Manager One",
    ]);
    expect(screen.getByText("Petros Example")).toBeInTheDocument();
  });
});
