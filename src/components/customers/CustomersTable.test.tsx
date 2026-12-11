import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import CustomersTable from "@/components/customers/CustomersTable";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Customer } from "@/lib/customers-storage";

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
    customerType: "individual",
    fullName: "Petros Example",
    companyName: null,
    taxId: null,
    taxOffice: null,
    email: "petros@example.com",
    phone: "+306974000001",
    address: "Example Street 13",
    city: "Vathy",
    postalCode: "83100",
    country: "GRC",
    customerSince: "2025-01-12T00:00:00.000Z",
    lastPurchaseDate: "2026-03-11T00:00:00.000Z",
    totalPurchases: 728.5,
    totalVisits: 2,
    averagePurchaseValue: 364.25,
    customerSegment: "new",
    preferredContactMethod: "email",
    marketingConsent: true,
    notes: null,
    isActive: true,
    createdAt: Date.parse("2025-01-12T00:00:00.000Z"),
    updatedAt: Date.parse("2026-03-11T00:00:00.000Z"),
  },
  {
    id: "CUS-AAAABBBC",
    customerType: "business",
    fullName: "Manager One",
    companyName: "Example Travel Office",
    taxId: null,
    taxOffice: null,
    email: "office@example.com",
    phone: "+306974000002",
    address: "Example Harbour 5",
    city: "Agios Kirykos",
    postalCode: "83300",
    country: "GRC",
    customerSince: "2024-06-10T00:00:00.000Z",
    lastPurchaseDate: "2026-02-20T00:00:00.000Z",
    totalPurchases: 1312,
    totalVisits: 4,
    averagePurchaseValue: 328,
    customerSegment: "regular",
    preferredContactMethod: "phone",
    marketingConsent: true,
    notes: null,
    isActive: true,
    createdAt: Date.parse("2024-06-10T00:00:00.000Z"),
    updatedAt: Date.parse("2026-02-20T00:00:00.000Z"),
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
