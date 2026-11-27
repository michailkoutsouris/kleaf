import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CustomersTable from "@/components/customers/CustomersTable";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Customer } from "@/lib/storage";

vi.mock("@/components/DeleteConfirmDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/customers/PurchaseHistory", () => ({
  default: () => null,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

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
          onUpdate={vi.fn()}
        />
      </MemoryRouter>
    </TooltipProvider>,
  );

describe("CustomersTable card display", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.removeItem("korvin_customers_card_display");
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: query === "(hover: hover)",
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: originalMatchMedia,
    });
    window.localStorage.removeItem("korvin_customers_card_display");
  });

  it("keeps cards compact until show-more is clicked and can persist full-card mode", async () => {
    const user = userEvent.setup();

    renderCustomersTable();
    await user.click(screen.getByRole("button", { name: /show as cards/i }));

    const customerCard = screen
      .getByText("Petros Example")
      .closest('[data-card-display-mode]');

    expect(customerCard).toHaveAttribute("data-card-display-mode", "compact");
    expect(customerCard).toHaveAttribute("data-card-expanded", "false");
    expect(
      within(customerCard as HTMLElement).queryByText("Independent account"),
    ).not.toBeInTheDocument();
    expect(within(customerCard as HTMLElement).getByText("individual")).toBeInTheDocument();

    fireEvent.mouseEnter(customerCard as HTMLElement);
    expect(customerCard).toHaveAttribute("data-card-expanded", "false");

    await user.click(
      within(customerCard as HTMLElement).getByRole("button", { name: /show more info/i }),
    );
    expect(customerCard).toHaveAttribute("data-card-expanded", "true");

    await user.click(
      within(customerCard as HTMLElement).getByRole("button", { name: /hide more info/i }),
    );
    expect(customerCard).toHaveAttribute("data-card-expanded", "false");

    // Card-only display controls now live in the toolbar's "Display" menu.
    await user.click(screen.getByRole("button", { name: /display/i }));
    await user.click(screen.getByRole("switch", { name: /always show full cards/i }));

    expect(customerCard).toHaveAttribute("data-card-display-mode", "expanded");
    expect(customerCard).toHaveAttribute("data-card-expanded", "true");
    expect(window.localStorage.getItem("korvin_customers_card_display")).toBe(
      "expanded",
    );
  });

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
});
