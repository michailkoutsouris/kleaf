import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { PageActionsProvider, usePageActions, usePageHeading } from "@/context/PageActionsContext";
import type { CustomerSaleRecord } from "@/features/sales/sales-storage";
import { recordRoute } from "@/lib/modules";
import { renderInApp } from "@/test/render";
import { saleFixture } from "@/test/sale-fixture";
import { refusal, serveRpc } from "@/test/service";
import CustomerDetailPage from "./CustomerDetailPage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const CUSTOMER_FIXTURE = {
  id: "CUS-AAAABBBB",
  publicId: "CUS-AAAABBBB",
  customerType: "business" as const,
  fullName: "Alice Doe",
  companyName: "Acme SA",
  taxId: "123456789",
  taxOffice: "Athens",
  email: "alice@acme.test",
  phone: "+302100000000",
  address: "42 Ermou Street",
  city: "Athens",
  postalCode: "10563",
  country: "GRC",
  customerSince: "2025-01-01",
  lastPurchaseDate: "2026-03-03",
  totalPurchases: 1200,
  totalVisits: 6,
  averagePurchaseValue: 200,
  customerSegment: "vip" as const,
  preferredContactMethod: "email" as const,
  marketingConsent: true,
  notes: "Prefers invoice follow-up by email.",
  isActive: true,
  createdAt: Date.parse("2025-01-01T00:00:00.000Z"),
  updatedAt: Date.parse("2026-03-04T00:00:00.000Z"),
};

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
    items: [{ catalogItemId: "PSV-AAAABBBB", quantity: 2, unitPrice: 350, discountAmount: 0, lineTotal: 700 }],
  }),
  saleFixture({
    id: "SAL-AAAABBBC",
    customerId: "CUS-AAAABBBB",
    customerName: "Acme SA",
    customerOtherName: "Alice Doe",
    date: "2026-02-14",
    amount: 500,
    paymentMethod: "transfer",
    notes: "Quarterly replenishment",
    items: [{ catalogItemId: "PSV-AAAABBBC", quantity: 1, unitPrice: 500, discountAmount: 0, lineTotal: 500 }],
  }),
];

/** The local service: the one customer it holds (null: none), its sales, and what the page sent. */
const getCustomer = (customer: Record<string, unknown> | null) => (args: { id?: string | null }) =>
  (customer && args.id === customer.id ? customer : null) as never;

function serve(customer: Record<string, unknown> | null, sales: CustomerSaleRecord[] = SALES_FIXTURES) {
  return serveRpc({
    "customers.getCustomer": getCustomer(customer),
    // The service filters by the customer the page asks for.
    "customerSales.listCustomerSales": (args) => sales.filter((sale) => sale.customerId === args.customerId),
    "customers.upsertCustomer": (args) => ({ ...customer, ...args }) as never,
    "settings.getSettings": { currency: "EUR", country: "GR", taxCodes: [], taxGroups: [] },
  });
}

/** The page head: a detail page's trail and its actions, where the app shell shows them. */
function PageHead() {
  const heading = usePageHeading();
  return (
    <header aria-label="Page head">
      {heading?.breadcrumbs}
      {usePageActions()}
    </header>
  );
}

const renderPage = (id = "CUS-AAAABBBB") =>
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter initialEntries={[`/operations/customers/customer/${id}`]}>
        <PageHead />
        <Routes>
          <Route path="/operations/customers" element={<div>Customers List</div>} />
          <Route path={recordRoute("customers")} element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>
    </PageActionsProvider>,
  );

describe("CustomerDetailPage", () => {
  it("opens directly on a customer route and navigates back to customers", async () => {
    const user = userEvent.setup();
    const { fetch: fetchMock } = serve(CUSTOMER_FIXTURE);
    renderPage();

    // A business is titled by its company; the person behind it is a fact.
    expect(await screen.findByRole("heading", { name: /Acme SA/, level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Contact name")).toBeInTheDocument();
    expect(screen.getAllByText("Alice Doe").length).toBeGreaterThan(0);
    for (const card of ["Business details", "Contact details", "Customer sales", "Address details"]) {
      expect(screen.getByRole("heading", { name: card, level: 3 })).toBeInTheDocument();
    }

    // Notes get their own section, line breaks and all, not a one-line fact in the head.
    expect(screen.getByRole("heading", { name: "Notes" }).closest("section")).toHaveTextContent("Prefers invoice follow-up by email.");

    // The address card shows the address and the country as text: no map, no outside request.
    expect(screen.getByText("42 Ermou Street, 10563 Athens").closest("dl")).toHaveTextContent("Greece");
    expect(document.querySelector("iframe")).toBeNull();
    for (const [url] of fetchMock.mock.calls) expect(String(url)).toMatch(/^\/api\/rpc\//);

    await user.click(within(screen.getByRole("banner", { name: "Page head" })).getByRole("link", { name: "Customers" }));
    expect(await screen.findByText("Customers List")).toBeInTheDocument();
  });

  it("shows the invalid-customer state when the record is missing", async () => {
    serve(null, []);
    renderPage("CUS-MISSING1");

    expect(await screen.findByText("No customer found")).toBeInTheDocument();
    expect(screen.getByText("This customer record could not be located.")).toBeInTheDocument();
  });

  it("shows a failed read as an error with a retry, not as a missing customer", async () => {
    const user = userEvent.setup();
    const service = serve(CUSTOMER_FIXTURE);
    service.answer({ "customers.getCustomer": refusal("INTERNAL_ERROR", "Disk error", 500) });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(screen.queryByText("No customer found")).not.toBeInTheDocument();
    service.answer({ "customers.getCustomer": getCustomer(CUSTOMER_FIXTURE) });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: /Acme SA/, level: 1 })).toBeInTheDocument();
  });

  // Regression: the page mapped the customer with its own copy that dropped
  // these, so saving the edit dialog from here cleared them and skipped the
  // stale-save check.
  it("saves an edit with the price list, credit limit, tax group and version it opened with", async () => {
    const user = userEvent.setup();
    const { sent } = serve({ ...CUSTOMER_FIXTURE, priceListId: "PRL-AAAABBBB", creditLimit: 5000, taxGroupId: "TXG-AAAABBBB", version: 7 });
    renderPage();

    await screen.findByRole("heading", { name: /Acme SA/, level: 1 });
    await user.click(within(screen.getByRole("banner", { name: "Page head" })).getByRole("button", { name: "Edit customer" }));
    await user.click(await screen.findByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(sent("customers.upsertCustomer")).toHaveLength(1));
    expect(sent("customers.upsertCustomer")[0]).toMatchObject({
      id: "CUS-AAAABBBB",
      priceListId: "PRL-AAAABBBB",
      creditLimit: 5000,
      taxGroupId: "TXG-AAAABBBB",
      expectedVersion: 7,
    });
  });

  it("shows 'not recorded', not today, when the customer since date is missing", async () => {
    serve({ ...CUSTOMER_FIXTURE, customerSince: "" }, []);
    renderPage();

    await screen.findByRole("heading", { name: /Acme SA/, level: 1 });
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(0);
  });
});
